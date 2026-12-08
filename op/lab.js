const lab = (() => {
  const get = id => document.getElementById(id);
  const editor=get("pyEditor"), gutter=get("gutter"), picker=get("exercise");
  const storeKey="aircheck-code-workspace-v1";
  let saved={};
  try {saved=JSON.parse(localStorage.getItem(storeKey))||{};} catch {}
  const drafts=saved.drafts||{}, hints=saved.hints||{};
  let ex=specs.find(x=>x.id===saved.exercise)||specs[0];
  let reference=false, worker=null, timer=null, busy=false, needsBundle=false;
  const base = new URL("runtime/pyodide-314.0.8/", document.baseURI).href;
  const inlineWorker=document.getElementById("offline-worker");
  const persist=()=>{try{localStorage.setItem(storeKey,JSON.stringify({drafts,hints,exercise:ex.id}));return true;}catch{return false;}};
  function note(message){get("runState").textContent=message;}
  function fieldLines(){
    const lines=editor.value.split("\n"), jump=get("jumpDef");
    gutter.textContent=lines.map((_,i)=>String(i+1)).join("\n");gutter.scrollTop=editor.scrollTop;
    jump.replaceChildren(new Option("定位类或函数",""));
    lines.forEach((line,i)=>{const match=/^(\s*)(class|def)\s+([A-Za-z_]\w*)/.exec(line);if(match)jump.add(new Option((match[1]?"　":"")+match[2]+" "+match[3],String(i)));});
  }
  get("jumpDef").onchange=e=>{
    if(e.target.value==="")return;
    const n=Number(e.target.value),offset=editor.value.split("\n").slice(0,n).reduce((pos,line)=>pos+line.length+1,0);
    editor.focus({preventScroll:true});editor.setSelectionRange(offset,offset);
    editor.scrollTop=Math.max(0,(n-1)*parseFloat(getComputedStyle(editor).lineHeight));gutter.scrollTop=editor.scrollTop;
    e.target.value="";
  };
  function clearOutput(){get("results").replaceChildren();get("stdout").hidden=true;get("stdout").textContent="";}
  function stop(message){
    clearTimeout(timer);if(worker)worker.terminate();worker=null;setBusy(false);
    if(message)note(message);
  }
  function setBusy(on){busy=on;get("runCase").disabled=on;get("runSource").disabled=on;get("stopRun").hidden=!on;}
  function loadEditor(){
    editor.readOnly=reference;editor.value=reference?codeFiles[ex.ref].body:(drafts[ex.draft]??codeFiles[ex.starter].body);
    editor.scrollTop=0; editor.scrollLeft=0;editor.setSelectionRange(0,0);fieldLines();
    get("filename").textContent=ex.file;get("draftState").textContent=reference?"上次完整改法 · 只读":Object.hasOwn(drafts,ex.draft)?"已载入本机草稿":"起始代码 · 可编辑";
    get("myDraft").setAttribute("aria-pressed",String(!reference));get("seeRef").setAttribute("aria-pressed",String(reference));get("resetDraft").hidden=reference;
    clearOutput();note(reference?"当前运行的是复盘版本；切回「我的代码」可继续修改。":"修改右侧代码后，运行样例比较实际结果与预期。");
  }
  function showHints(){
    const n=Math.min(hints[ex.id]||0,ex.hints.length), host=get("hintList");host.replaceChildren();
    ex.hints.slice(0,n).forEach(([title,body,code],i)=>{
      const div=document.createElement("div");div.className="hint-item";const h=document.createElement("h4");h.textContent=(i+1)+". "+title;
      const p=document.createElement("p");p.textContent=body;const pre=document.createElement("pre");pre.textContent=code;
      div.append(h,p,pre);host.append(div);
    });
    get("hintNext").disabled=n>=ex.hints.length;get("hintNext").textContent=n>=ex.hints.length?"已展开全部提示":"看第 "+(n+1)+" 条提示（共 "+ex.hints.length+" 条）";get("hideHints").hidden=!n;
  }
  function renderExercise(){
    get("labStage").textContent=ex.round+" / "+ex.section;get("labTitle").textContent=ex.name;get("labQuestion").textContent=ex.q;
    const text=get("labBrief");text.replaceChildren();ex.brief.forEach(v=>{const p=document.createElement("p");p.textContent=v;text.append(p);});
    get("labExample").textContent=ex.example;get("labFirst").textContent=ex.first;picker.value=ex.id;showHints();loadEditor();document.querySelector(".brief-body").scrollTop=0;
  }
  function chooseReference(flag){if(flag===reference)return;if(busy)stop("");reference=flag;loadEditor();}
  function showMode(coding){
    document.body.classList.toggle("coding-view",coding);get("coding").hidden=!coding;get("openCode").setAttribute("aria-pressed",String(coding));get("openOral").setAttribute("aria-pressed",String(!coding));
    if(coding)stopSound();else if(busy)stop("已停止。");
  }
  function switchMode(hash){if(location.hash===hash){showMode(hash==="#code");return;}location.hash=hash;}
  get("openCode").onclick=()=>switchMode("#code");get("openOral").onclick=()=>switchMode("#oral");
  window.addEventListener("hashchange",()=>showMode(location.hash!=="#oral"));
  for(const s of specs)picker.add(new Option(s.round+" · "+s.name,s.id));
  picker.onchange=()=>{if(busy)stop("");ex=specs.find(s=>s.id===picker.value);reference=false;persist();renderExercise();};
  get("hintNext").onclick=()=>{hints[ex.id]=Math.min(ex.hints.length,(hints[ex.id]||0)+1);persist();showHints();get("hintList").lastElementChild?.scrollIntoView({block:"nearest"});};
  get("hideHints").onclick=()=>{hints[ex.id]=0;persist();showHints();get("hintNext").focus({preventScroll:true});};
  get("myDraft").onclick=()=>chooseReference(false);get("seeRef").onclick=()=>chooseReference(true);
  get("resetDraft").onclick=()=>{if(!confirm("用本题起始代码替换当前草稿？二面的三个航班处理阶段共用同一份草稿。"))return;if(busy)stop("");delete drafts[ex.draft];persist();loadEditor();};
  editor.addEventListener("scroll",()=>gutter.scrollTop=editor.scrollTop);
  editor.oninput=()=>{drafts[ex.draft]=editor.value;get("draftState").textContent=persist()?"草稿已存本机":"浏览器未允许保存草稿";fieldLines();};
  editor.onkeydown=e=>{
    if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();run(true);return;}
    if(editor.readOnly||e.altKey||e.metaKey||e.ctrlKey)return;
    const a=editor.selectionStart,b=editor.selectionEnd;
    if(e.key==="Tab"&&!e.shiftKey){e.preventDefault();editor.setRangeText("    ",a,b,"end");editor.oninput();}
    else if(e.key==="Enter"&&!e.shiftKey){const line=editor.value.slice(editor.value.lastIndexOf("\n",a-1)+1,a), indent=(line.match(/^\s*/)||[""])[0]+(line.trimEnd().endsWith(":")?"    ":"");e.preventDefault();editor.setRangeText("\n"+indent,a,b,"end");editor.oninput();}
  };
  function output(value){const el=get("stdout");el.hidden=!value;el.textContent=value||"";}
  function pyrepr(x){if(x===null)return "None";if(Array.isArray(x))return "["+x.map(pyrepr).join(", ")+"]";return String(x);}
  function run(test){
    if(busy)return;
    if(!editor.value.trim()){note("编辑器是空的。请先写代码，或恢复起始代码。");return;}
    clearOutput();setBusy(true);note(worker?"正在运行…":"正在载入本机 Python 运行环境…");
    try{
      if(!worker){
        if(inlineWorker){const url=URL.createObjectURL(new Blob([inlineWorker.textContent],{type:"text/javascript"}));worker=new Worker(url,{type:"module"});URL.revokeObjectURL(url);}
        else worker=new Worker("runner.mjs",{type:"module"});
        needsBundle=Boolean(inlineWorker);
      }
      const current=worker;
      worker.onmessage=({data:d})=>{
        if(current!==worker)return;
        if(d.kind==="started"){note("Python 正在执行…");clearTimeout(timer);timer=setTimeout(()=>stop("运行超时，已停止。请检查是否有不会退出的循环。"),10000);return;}
        clearTimeout(timer);setBusy(false);output(d.output);
        if(d.kind==="error"){output([d.output,d.error].filter(Boolean).join("\n"));note("运行出错：请从下方最后一行开始看。");return;}
        if(!test){note(d.output?"运行完成。":"运行完成。代码没有输出；可以调用方法并 print 结果。");return;}
        const count=d.rows.filter(r=>r.passed).length;
        note("通过 "+count+" / "+d.rows.length+" 个样例"+(count===d.rows.length?"。":"，先看第一个未通过项。"));
        d.rows.forEach((r,i)=>{const div=document.createElement("div");div.className="verdict"+(r.passed?"":" fail");const b=document.createElement("b");b.textContent=r.passed?"通过":"未通过";div.append(b,document.createTextNode(ex.cases[i].label));
          if(!r.passed){const code=document.createElement("code");code.textContent="预期："+pyrepr(ex.cases[i].exp)+"\n实际："+r.actual;div.append(code);}get("results").append(div);});
      };
      worker.onerror=e=>{if(current!==worker)return;stop("Python 未能启动："+(e.message||"请用桌面浏览器打开离线练习网页。"));};
      timer=setTimeout(()=>stop("Python 启动超时。可重新运行样例。"),60000);
      const bundled=needsBundle?JSON.parse(get("offline-runtime").textContent):null;
      worker.postMessage({base,bundled,source:editor.value,filename:ex.file,setup:ex.setup,cases:ex.cases,test});
      needsBundle=false;
    }catch(e){stop("无法运行 Python："+e.message);}
  }
  get("runCase").onclick=()=>run(true);get("runSource").onclick=()=>run(false);get("stopRun").onclick=()=>stop("已停止，本机草稿已保留。");
  renderExercise();showMode(location.hash!=="#oral");
})();
