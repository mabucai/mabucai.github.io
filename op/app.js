const $ = id => document.getElementById(id);
const icon = id => '<svg aria-hidden="true" class="ic"><use href="#'+id+'"/></svg>';
const escapeHTML = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const key = "aircheck-dialogue-v1";
let cached = {};
try { cached = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
// The role check and Zoom name check were inserted before two existing turns.
if (cached.positions && !cached.dialogueRevision) {
  const moved = {"0.7.1":"0.7.2", "1.0.0":"1.0.1"};
  if (Array.isArray(cached.done)) cached.done = cached.done.map(id => moved[id] ?? id);
  cached.positions.forEach((p, r) => {
    const id = moved[[r, ...p].join(".")];
    if (id) cached.positions[r] = id.split(".").slice(1).map(Number);
  });
}
let round = Number(cached.round) === 1 ? 1 : 0;
const positions = rounds.map((r,i) => {
  const p = cached.positions?.[i];
  const s = Number.isInteger(p?.[0]) && r.scenes[p[0]] ? p[0] : 0;
  return [s, Number.isInteger(p?.[1]) && r.scenes[s].turns[p[1]] ? p[1] : 0];
});
const ids = rounds.flatMap((r,i)=>r.scenes.flatMap((s,j)=>s.turns.map((_,k)=>[i,j,k].join("."))));
const done = new Set((Array.isArray(cached.done)?cached.done:[]).filter(id=>ids.includes(id)));
let mode = cached.mode === "recall" ? "recall" : "read";
let translation = cached.translation === true, revealed = false, finish = false;
let speaking = null, utterance = null;
const hasSpeech = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const pad = n => String(n).padStart(2,"0");
const current = () => {const [s,k]=positions[round];return {r:rounds[round],s,k,sc:rounds[round].scenes[s],turn:rounds[round].scenes[s].turns[k]};};
function save(){try{localStorage.setItem(key,JSON.stringify({dialogueRevision:2,round,positions,done:[...done],mode,translation}));}catch{}}
function soundState(){
  document.querySelectorAll("[data-listen]").forEach(b=>{
    const active=b.dataset.listen===speaking;
    b.classList.toggle("playing",active);
    b.setAttribute("aria-pressed",String(active));
    if(b.dataset.listen.startsWith("sentence")) return;
    b.innerHTML=icon(active?"stop":"volume")+(active?"停止":"听英文");
    b.setAttribute("aria-label",(active?"停止朗读":"朗读")+(b.dataset.listen==="q"?"面试官提问":"参考回答"));
  });
}
function stopSound(){
  speaking=null;utterance=null;
  if(hasSpeech) window.speechSynthesis.cancel();
  soundState();
}
function speak(id,words){
  const was=speaking===id;
  stopSound();
  if(was) return;
  if(!hasSpeech){$("srStatus").textContent="当前浏览器不支持朗读。可以直接跟读文字，或换用支持英文朗读的浏览器。";return;}
  const u=new SpeechSynthesisUtterance(words);
  u.lang="en-US";u.rate=.92;
  const voices=speechSynthesis.getVoices().filter(v=>/^en([_-]|$)/i.test(v.lang));
  const v=voices.find(v=>v.localService&&v.lang==="en-US")||voices.find(v=>v.localService)||voices[0];
  if(v)u.voice=v;
  speaking=id;utterance=u;
  u.onend=()=>{if(utterance===u){speaking=null;utterance=null;soundState();}};
  u.onerror=e=>{if(utterance!==u)return;speaking=null;utterance=null;soundState();if(e.error!=="interrupted"&&e.error!=="canceled")$("srStatus").textContent="英文朗读未能播放。请检查浏览器的英文语音或直接跟读文字。";};
  $("srStatus").textContent="";soundState();speechSynthesis.speak(u);
}
function move(r,s,k,focus=false){
  stopSound();round=r;positions[r]=[s,k];finish=false;revealed=false;
  $("srStatus").textContent="";closeMenu();save();render();
  if(focus)$("sceneTitle").focus({preventScroll:true});
}
function closeMenu(){document.querySelector("aside").classList.remove("open");$("menuBtn").textContent="展开目录";$("menuBtn").setAttribute("aria-expanded","false");}
function setMode(value){stopSound();mode=value;revealed=false;$("srStatus").textContent="";save();render();}
function prev(){
  const {s,k,r}=current();
  if(k>0)move(round,s,k-1,true);
  else if(s>0)move(round,s-1,r.scenes[s-1].turns.length-1,true);
}
function next(){
  const {s,k,r,sc}=current();done.add([round,s,k].join("."));save();
  if(k+1<sc.turns.length)move(round,s,k+1,true);
  else if(s+1<r.scenes.length)move(round,s+1,0,true);
  else {stopSound();finish=true;render();$("sceneTitle").focus({preventScroll:true});}
}
function renderSide(){
  const {r,s}=current();
  for(let i=0;i<2;i++)$("round"+i).setAttribute("aria-pressed",String(round===i));
  $("subject").textContent=r.subject;
  $("scenes").innerHTML=r.scenes.map((sc,j)=>{
    const complete=sc.turns.every((_,k)=>done.has([round,j,k].join(".")));
    return '<button data-scene="'+j+'"'+(j===s&&!finish?' aria-current="step"':'')+'><span class="nav-num">'+(complete?icon("check"):pad(j+1))+'</span>'+escapeHTML(sc.title)+(complete?'<span class="sr-only">（已练完）</span>':'')+'</button>';
  }).join("");
  const count=r.scenes.reduce((n,sc)=>n+sc.turns.length,0),completed=[...done].filter(id=>id.startsWith(round+".")).length;
  $("roundProgress").textContent=completed+" / "+count+" 组";
  $("progress").max=count;$("progress").value=completed;
  $("totalDone").innerHTML=icon("check")+"已练 "+done.size+" / "+ids.length+" 组";
}
function roleRow(answer,hidden){
  return '<div class="speaker-row"><span class="speaker"><span class="roleIcon">'+icon(answer?"mic":"headset")+'</span>'+(answer?"你的回答":"面试官")+'</span>'+(hidden?'':'<button class="listen" data-listen="'+(answer?'a':'q')+'"></button>')+'</div>';
}
function render(){
  const {r,s,k,sc,turn}=current();
  renderSide();
  $("readMode").setAttribute("aria-pressed",String(mode==="read"));$("recallMode").setAttribute("aria-pressed",String(mode==="recall"));
  $("location").textContent=r.name+" · "+r.subject+"　/　"+(finish?"本轮小结":"对话 "+(k+1)+" / "+sc.turns.length);
  $("sceneTitle").textContent=finish?"本轮小结":sc.title;
  document.querySelector(".modes").hidden=finish;
  if(finish){
    const missing=ids.filter(id=>id.startsWith(round+".")&&!done.has(id));
    $("conversation").innerHTML='<div class="finish"><h2>'+(missing.length?"已到本轮末尾":"这一轮练完了")+'</h2><p>'+(missing.length?'本轮还有 '+missing.length+' 组对话未标记为已练。':'可以切到脱稿模式重练，或开始另一轮。')+'</p><button class="control primary" id="resume">'+(missing.length?'继续未练对话':'脱稿再练本轮')+'</button><button class="control secondary" id="other">'+rounds[1-round].name+'</button></div>';
    $("controls").innerHTML="";$("codeBox").innerHTML="";
    $("resume").onclick=()=>{if(missing.length){const [i,j,n]=missing[0].split(".").map(Number);move(i,j,n,true);}else{mode="recall";move(round,0,0,true);}};
    $("other").onclick=()=>move(1-round,...positions[1-round],true);
    return;
  }
  const hide=mode==="recall"&&!revealed;
  const sentences=turn.a.match(/[^.!?]+(?:[.!?]+(?:[”’"](?=\s|$))?|$)/g)||[turn.a];
  const answer=sentences.map((v,i)=>'<span class="sentence" '+(hasSpeech?'role="button" tabindex="0" title="听这一句" data-listen="sentence'+i+'"':'')+'>'+escapeHTML(v.trim())+'</span>').join(" ");
  const cues=turn.cues.map(x=>'<span class="cue">'+escapeHTML(x)+'</span>').join("");
  $("conversation").innerHTML='<div class="turn question">'+roleRow(false,false)+'<p lang="en" class="en">'+escapeHTML(turn.q)+'</p>'+(translation?'<p class="cn">'+escapeHTML(turn.zhQ)+'</p>':'')+'</div><div class="turn answer">'+roleRow(true,hide)+(hide?'<div class="recall-box"><p>用这几个词，组织你的英文回答。</p>'+cues+'</div>':'<p lang="en" class="en">'+answer+'</p>'+(translation?'<p class="cn">'+escapeHTML(turn.zhA)+'</p>':''))+(mode==="recall"?'<button class="reveal" id="reveal">'+icon("eye")+(hide?"对照英文回答":"再次遮住回答")+'</button>':'')+'</div>';
  $("controls").innerHTML='<button class="small" id="translate" aria-pressed="'+translation+'">'+icon("text")+(translation?'收起中文':'显示中文')+'</button><div class="nav-actions"><button class="control secondary" id="prev" '+(!s&&!k?'disabled':'')+'>上一组</button><button class="control primary" id="next">'+icon("check")+(s===r.scenes.length-1&&k===sc.turns.length-1?'完成本轮':'练完，下一组')+'</button></div>';
  $("translate").onclick=()=>{stopSound();translation=!translation;save();render();$("translate").focus({preventScroll:true});};
  $("prev").onclick=prev;$("next").onclick=next;
  if($("reveal"))$("reveal").onclick=()=>{stopSound();revealed=!revealed;render();$("reveal").focus({preventScroll:true});};
  document.querySelectorAll("[data-listen]").forEach(b=>{
    const id=b.dataset.listen;
    const run=()=>speak(id,id==="a"?turn.a:id==="q"?turn.q:sentences[Number(id.slice(8))].trim());
    b.onclick=run;if(id.startsWith("sentence"))b.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();run();}};
  });
  soundState();
  const file=codeFiles[sc.code];
  $("codeBox").innerHTML=file?'<details><summary>'+icon("code")+(sc.code.endsWith("start")?'练习起始代码':'上次修改后的代码')+' · '+escapeHTML(file.name)+'</summary><pre tabindex="0"><code>'+escapeHTML(file.body)+'</code></pre></details>':'';
}
$("round0").onclick=()=>move(0,...positions[0]);$("round1").onclick=()=>move(1,...positions[1]);
$("scenes").onclick=e=>{const b=e.target.closest("[data-scene]");if(b)move(round,Number(b.dataset.scene),0,true);};
$("readMode").onclick=()=>setMode("read");$("recallMode").onclick=()=>setMode("recall");
$("menuBtn").onclick=()=>{const show=document.querySelector("aside").classList.toggle("open");$("menuBtn").setAttribute("aria-expanded",String(show));$("menuBtn").textContent=show?"收起目录":"展开目录";};
window.addEventListener("pagehide",stopSound);
render();
