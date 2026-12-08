/* This worker runs the candidate's actual Python in a fresh module per run. */
let engine;
async function loadEngine(base, bundled) {
  if (!bundled) {
    const {loadPyodide} = await import(base + "pyodide.mjs");
    return loadPyodide({indexURL:base, stdin:()=>null});
  }
  // The single-file edition supplies the very same runtime without a network request.
  const file = (name, type) => new Blob([Uint8Array.from(atob(bundled[name]), c=>c.charCodeAt(0))], {type});
  const moduleURL = name => URL.createObjectURL(file(name, "text/javascript"));
  const wasm = file("pyodide.asm.wasm","application/wasm");
  const fetchOriginal = self.fetch.bind(self);
  self.fetch = (request, init) => (request instanceof Request ? request.url : String(request)) === base+"pyodide.asm.wasm"
    ? Promise.resolve(new Response(wasm,{headers:{"Content-Type":"application/wasm"}})) : fetchOriginal(request,init);
  const {loadPyodide} = await import(moduleURL("pyodide.mjs"));
  const {default:createPyodideModule} = await import(moduleURL("pyodide.asm.mjs"));
  return loadPyodide({indexURL:base, createPyodideModule, lockFileContents:JSON.parse(atob(bundled["pyodide-lock.json"])),
    stdLibURL:URL.createObjectURL(file("python_stdlib.zip","application/zip")),stdin:()=>null});
}
const harness = `
import sys, types, json, math, traceback
module = types.ModuleType("candidate" if _test else "__main__")
scope = module.__dict__
module.__file__ = _filename
prev = sys.modules.get(module.__name__)
sys.modules[module.__name__] = module
def matches(x, y):
    if isinstance(y, list):
        return isinstance(x, (tuple, list)) and len(x) == len(y) and all(matches(a,b) for a,b in zip(x,y))
    if isinstance(y, (float,int)) and not isinstance(y,bool):
        return isinstance(x, (float,int)) and not isinstance(x,bool) and math.isclose(x,y,rel_tol=1e-9,abs_tol=1e-12)
    return type(x) is type(y) and x == y
rows = []
try:
    exec(compile(_source, _filename, "exec"), scope)
    if _test:
        exec(_setup, scope)
        for case in json.loads(_cases):
            try:
                value = eval(case["expr"],scope)
                rows.append({"passed":matches(value,case["exp"]),"actual":repr(value)[:500]})
            except Exception as e:
                rows.append({"passed":False,"actual":type(e).__name__ + ": " + str(e)[:500]})
finally:
    if prev is None: sys.modules.pop(module.__name__,None)
    else: sys.modules[module.__name__] = prev
json.dumps(rows)
`;
self.onmessage = async ({data:d}) => {
  let output = "", globals;
  try {
    engine ??= loadEngine(d.base, d.bundled);
    const py = await engine;
    self.postMessage({kind:"started"});
    const write = s=>{ if(output.length<8192)output+=(s+"\n").slice(0,8192-output.length); };
    py.setStdout({batched:write}); py.setStderr({batched:write});
    const dict = py.globals.get("dict"); globals=dict(); dict.destroy();
    for (const [k,v] of Object.entries({_source:d.source,_filename:d.filename,_test:d.test,_setup:d.setup,_cases:JSON.stringify(d.cases)})) globals.set(k,v);
    const rows=JSON.parse(py.runPython(harness,{globals}));
    self.postMessage({kind:"done",rows,output});
  } catch(e) {
    self.postMessage({kind:"error",error:String(e.message||e).slice(-4500),output});
  } finally {globals?.destroy();}
};
