import { layout, icon } from "./ui.js";
import { bytes, cost, player } from "./player.js";
import { editScore } from "./edit.js";
import { strudel } from "./score.js";

const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
const time = x => Math.floor(x/60) + ":" + String(Math.floor(x%60)).padStart(2,"0");
const fmt = n => n.toLocaleString("en-US");
const save = (text, name, mime="text/plain") => {
  const url=URL.createObjectURL(new Blob([text],{type:mime+";charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url; a.download=name; document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
};

function checkDuration(file) {
  return new Promise((resolve,reject)=>{
    const probe=new Audio();
    const url=URL.createObjectURL(file);
    const finish=()=>{
      clearTimeout(timer);
      const t=probe.duration;
      probe.onloadedmetadata=probe.onerror=null;
      URL.revokeObjectURL(url);
      probe.removeAttribute("src");
      if (t>361 || t<.25) reject(Error("Choose a track between 0.25 seconds and six minutes."));
      else if(!Number.isFinite(t)) reject(Error("Could not check duration. Try a WAV or MP3 file."));
      else resolve();
    };
    const timer=setTimeout(finish,15000);
    probe.onloadedmetadata=probe.onerror=finish;
    probe.preload="metadata";
    probe.src=url;
  });
}

function mount(host) {
  const root=host.shadowRoot||host.attachShadow({mode:"open"});
  const native=host.hasAttribute("native");
  host.textContent="";
  root.innerHTML=layout(native);
  const $=selector=>root.querySelector(selector);
  const all=selector=>Array.from(root.querySelectorAll(selector));
  const frame=$("iframe"), wave=$("#wave"), seek=$("#seek"), file=$("#file");
  let source=null, pcm, result, coded, ctx, active, started=0, offset=0, raf=0;
  let cut=0, count=0, mix=[1,1,1], mode="spectral", target=16384, repeat=true;
  let ink=0, useStamp=false, worker, timeout, revision=0, loadId=0, loading=false;
  const duration=()=>count/16000;
  const label=()=>$("#title").value.trim()||"Untitled";
  function choose(id,index){
    all(id+" button").forEach((button,i)=>button.setAttribute("aria-pressed",i===index));
  }
  function options(id,callback){
    all(id+" button").forEach((button,i)=>button.onclick=()=>{
      choose(id,i);callback(i);
    });
  }
  function showError(message=""){
    $("#error").textContent=message;
    $("#error").hidden=!message;
  }
  function position(){
    return active ? Math.max(0,(ctx.currentTime-started))%duration() : offset;
  }
  function tick(){
    const t=position();
    $("#elapsed").textContent=time(t);
    seek.value=t;
    $("#cursor").style.left=pcm?100*(cut+t*16000)/pcm.length+"%":"0";
    if(active) raf=requestAnimationFrame(tick);
  }
  function pause(reset=false){
    offset=reset?0:position();
    if(active){
      active.onended=null;active.stop();active.disconnect();active=null;
    }
    cancelAnimationFrame(raf);
    $("#play").innerHTML=icon("play");
    $("#play").setAttribute("aria-label","Play");
    tick();
  }
  function play(){
    if(!source || loading || (useStamp&&!coded)) return;
    if(frame.dataset.active==="true" && result) {
      frame.srcdoc=result.html;
      frame.dataset.active="false";
    }
    ctx??=new AudioContext();
    ctx.resume().catch(()=>{pause();showError("Allow audio playback in this browser.");});
    const start=useStamp?0:cut/16000;
    if(offset>=duration()-.0001)offset=0;
    const node=ctx.createBufferSource();
    node.buffer=useStamp?coded:source;
    node.loop=repeat;node.loopStart=start;node.loopEnd=start+duration();
    node.connect(ctx.destination);
    node.onended=()=>{if(active===node)pause(true);};
    active=node;
    started=ctx.currentTime-offset;
    if(repeat) node.start(0,start+offset);
    else node.start(0,start+offset,duration()-offset);
    $("#play").innerHTML=icon("pause");
    $("#play").setAttribute("aria-label","Pause");
    tick();
  }
  function switchPlayback(update){
    const running=!!active;
    pause(); update(); if(running)play();else tick();
  }
  $("#play").onclick=()=>active?pause():play();
  options("#listen",i=>switchPlayback(()=>{useStamp=!!i;$("#play").disabled=loading||!source;}));
  $("#loop").onclick=()=>switchPlayback(()=>{
    repeat=!repeat;$("#loop").setAttribute("aria-pressed",repeat);refresh();
  });
  function onBlur(){
    if(root.activeElement===frame){frame.dataset.active="true";pause();}
  }
  window.addEventListener("blur",onBlur);
  seek.oninput=()=>{
    const t=+seek.value;
    switchPlayback(()=>{offset=clamp(t,0,duration());});
  };
  function draw(){
    const canvas=$("canvas");
    if(!pcm || !canvas.clientWidth)return;
    const w=canvas.width=canvas.clientWidth*2,h=canvas.height=canvas.clientHeight*2;
    const c=canvas.getContext("2d");
    c.fillStyle="#ffffff10";
    for(let i=1;i<32;i++)c.fillRect(w*i/32,0,1,h);
    for(let i=1;i<6;i++)c.fillRect(0,h*i/6,w,1);
    let max=0;
    const peaks=[];
    for(let x=0;x<w;x+=6){
      const lo=Math.floor(x/w*pcm.length),hi=Math.min(pcm.length,Math.floor((x+6)/w*pcm.length));
      let peak=0;
      for(let i=lo;i<hi;i++)peak=Math.max(peak,Math.abs(pcm[i]));
      max=Math.max(peak,max); peaks.push(peak);
    }
    peaks.forEach((peak,i)=>{
      const x=i*6, t=x/w*pcm.length;
      c.fillStyle=t>=cut&&t<cut+count?"#ee92fc":"#5c5460";
      const a=Math.max(2,.44*h*(peak/(max||1))**.65);
      c.fillRect(x,h/2-a,3.7,2*a);
    });
    $("#range").style.left=100*cut/pcm.length+"%";
    $("#range").style.width=100*count/pcm.length+"%";
    seek.style.left=$("#range").style.left;
    seek.style.width=$("#range").style.width;
    $("#ticks").replaceChildren();
    for(let i=0;i<=4;i++){
      const el=document.createElement("span");
      const t=i*pcm.length/64000;
      el.textContent=pcm.length<64000?t.toFixed(2):time(t);
      $("#ticks").append(el);
    }
  }
  const observer=new ResizeObserver(draw);
  observer.observe(wave);
  function estimate(){
    const n=result?bytes(result.html):0;
    const x=cost(n,clamp(Number($("#rate").value)||1,.1,1000));
    $("#bytes").textContent=n?fmt(n)+" B":"—";
    $("#estimate").textContent=n?"≈ "+fmt(x.subtotal)+" sats":"—";
    $("#dust").textContent=n?fmt(x.dust)+" sats":"—";
    $("#network").textContent=n?fmt(x.miner)+" sats":"—";
  }
  $("#rate").oninput=estimate;
  $("#rate").onchange=()=>{
    $("#rate").value=clamp(+$("#rate").value||1,.1,1000);estimate();
  };
  function spec(){
    return {title:label(),mode,mix,target,ink,repeat,bpm:+$("#bpm").value||0};
  }
  function refresh(){
    if(!result)return;
    showError();
    result.html=player({...spec(),data:result.data});
    const valid=bytes(result.html)<=target;
    if(!valid){showError("Shorten the title or increase the size limit.");}
    frame.hidden=!valid;
    if(valid)frame.srcdoc=result.html;
    $("#status").hidden=valid;
    for(const id of ["#view","#proceed","#download"])$(id).disabled=!valid;
    estimate();
  }
  function invalidate(message){
    clearTimeout(timeout);
    worker?.terminate();worker=null;
    revision++;
    pause(true);
    result=null;coded=null;
    frame.hidden=true;frame.removeAttribute("srcdoc");
    $("#status").textContent=message;$("#status").hidden=false;
    for(const id of ["#view","#proceed","#download","#listen button:last-child"])$(id).disabled=true;
    estimate();
  }
  function encode(reuse=false,edit=null){
    if(!pcm||loading)return;
    const cached=edit || (reuse?result?.data:null);
    showError();invalidate("Encoding…");
    const ticket=revision;
    $("#detected").textContent="";
    $("#play").disabled=useStamp;
    $("#advice").textContent=mode==="score"
      ?"A 4/4 synth arrangement. Open Code to export editable Strudel patterns."
      : target/duration()<360
      ?"At this length the sound will be sparse. Try Score or a shorter loop."
      :"Smaller stamps cost less. Larger stamps can keep more detail.";
    const fail=message=>{
      if(ticket!==revision)return;
      useStamp=false;choose("#listen",0);$("#play").disabled=false;invalidate("Change settings to try again.");
      showError(message);
    };
    timeout=setTimeout(()=>{
      try {
        worker=new Worker(new URL("./worker.js",import.meta.url),{type:"module"});
        worker.onmessage=({data})=>{
          if(ticket!==revision)return;
          if(data.error)return fail(data.error);
          if(data.progress!=null){
            $("#status").textContent="Encoding "+Math.round(100*data.progress)+"%";return;
          }
          try{
            worker.terminate();worker=null;
            coded=new AudioBuffer({length:data.audio.length,numberOfChannels:1,sampleRate:16000});
            coded.copyToChannel(data.audio,0);
            result={data:data.data,html:data.html};
            if(mode==="score")$("#detected").textContent=JSON.parse(data.data).bpm+" BPM";
            $("#listen button:last-child").disabled=false;$("#play").disabled=false;
            refresh();
          }catch(e){fail(e.message);}
        };
        worker.onerror=()=>fail("The encoder could not start. Use a current browser with module workers.");
        const samples=pcm.slice(cut,cut+count);
        worker.postMessage({...spec(),cached,pcm:samples},[samples.buffer]);
      }catch(e){fail(e.message);}
    },120);
  }
  function range(start,length){
    if(!pcm||loading)return;
    cut=clamp(Math.round(16000*start)||0,0,pcm.length-4000);
    count=clamp(Math.round(16000*length)||4000,4000,Math.min(5760000,pcm.length-cut));
    $("#start").value=+(cut/16000).toFixed(3);
    $("#length").value=+duration().toFixed(3);
    $("#duration").textContent=time(duration()+.0001);
    seek.max=duration();
    draw();encode();
  }
  $("#start").onchange=()=>range(+$("#start").value,duration());
  $("#length").onchange=()=>range(cut/16000,+$("#length").value);
  $("#all").onclick=()=>range(0,360);
  options("#modes",i=>{
    mode=i?"score":"spectral";
    $("#tempo").hidden=!i;
    encode();
  });
  options("#sizes",i=>{target=8192*2**i;encode();});
  $("#bpm").onchange=()=>{
    if($("#bpm").value)$("#bpm").value=clamp(+$("#bpm").value,40,240);
    encode();
  };
  $("#mixButton").onclick=()=>{
    const shown=$("#mix").hidden;$("#mix").hidden=!shown;
    $("#mixButton").setAttribute("aria-expanded",shown);
  };
  all("#mix input").forEach((el,i)=>{
    el.oninput=()=>{mix[i]=+el.value;el.nextElementSibling.value=Math.round(mix[i]*100)+"%";encode(true);};
  });
  options(".swatches",i=>{ink=i;refresh();});
  $("#title").oninput=refresh;
  function controls(disabled){
    for(const sel of ["#play","#start","#length","#all","#seek","#loop"])$(sel).disabled=disabled;
  }
  async function read(input){
    const id=++loadId;
    for(const dialog of all("dialog[open]"))dialog.close();
    const demo=!input;
    if(native&&demo)return;
    $(".drop").hidden=true; $(".workspace").hidden=false;
    loading=true;controls(true);showError();
    invalidate(demo?"Loading demo…":"Reading audio…");
    source=null;pcm=null;useStamp=false;choose("#listen",0);
    $("#fileName").textContent=demo?"Midnight Dub":input.name;
    $("#meta").textContent="Reading audio…";
    try{
      if(demo){
        const r=await fetch(new URL("./dub.mp3",import.meta.url));
        if(!r.ok)throw Error("Upload a song to start.");
        input=await r.blob();
      }
      if(id!==loadId)return;
      if(!input.size||input.size>80*1024**2)throw Error("Choose a non-empty audio file under 80 MB.");
      // Inspect duration first to avoid expanding a long compressed file in RAM.
      if (!demo) await checkDuration(input);
      if (id!==loadId)return;
      const buffer=await input.arrayBuffer();
      if(id!==loadId)return;
      const original=await new OfflineAudioContext(1,1,44100).decodeAudioData(buffer);
      if(id!==loadId)return;
      if(original.duration<.25||original.duration>360.1)throw Error("Use a track between 0.25 seconds and six minutes.");
      const mono=new OfflineAudioContext(1,Math.min(5760000,Math.round(16000*original.duration)),16000);
      const node=mono.createBufferSource();
      node.buffer=original;node.connect(mono.destination);node.start();
      const audio=await mono.startRendering();
      if(id!==loadId)return;
      pcm=audio.getChannelData(0);source=original;
      $("#meta").textContent=(demo?"Demo loop · ":"")+time(original.duration+.001)+" · "+fmt(Math.round(input.size/1024))+" KB";
      $("#title").value=demo?"Midnight Dub":input.name.replace(/\.[^.]+$/,"").slice(0,48);
      $("#bpm").value="";
      mix=[1,1,1];all("#mix input").forEach(el=>{el.value=1;el.nextElementSibling.value="100%";});
      loading=false;controls(false);
      mode=original.duration>40?"score":"spectral";
      choose("#modes",mode==="score"?1:0);$("#tempo").hidden=mode!=="score";
      range(0,360);
    }catch(e){
      if(id!==loadId)return;
      loading=false;source=null;pcm=null;
      $("#fileName").textContent="Choose a track";$("#meta").textContent="WAV, MP3, FLAC or M4A";
      $("#status").textContent="Upload a song to start";
      $("canvas").width=0;$("#ticks").replaceChildren();$("#duration").textContent="0:00";
      if(native){$(".drop").hidden=false;$(".workspace").hidden=true;}
      showError(e instanceof DOMException?"Could not decode this track. Try a WAV or MP3 file.":e.message);
    }
  }
  $("#upload").onclick=()=>file.click();
  file.onchange=()=>{if(file.files[0])read(file.files[0]);file.value="";};
  host.ondragover=e=>{e.preventDefault();host.classList.add("drag");};
  host.ondragleave=()=>host.classList.remove("drag");
  host.ondrop=e=>{
    e.preventDefault();host.classList.remove("drag");
    if(e.dataTransfer.files[0])read(e.dataTransfer.files[0]);
  };
  $("#help").onclick=()=>$("#info").showModal();
  if(!native)$("#demo").onclick=()=>{$("#info").close();read();};
  all(".close").forEach(b=>b.onclick=()=>b.closest("dialog").close());
  function code(i){
    const data=result.data;
    $("#editError").textContent="";
    $("#apply").hidden=i!==1;
    $("textarea").readOnly=i!==1;
    $("#copy").textContent="Copy code";
    $("textarea").value=i===0?result.html:i===1?JSON.stringify(JSON.parse(data),null,2):strudel(data);
    $("#codeNote").textContent=[
      "Complete offline HTML, including the player and mix.",
      "Edit gain, MIDI root or patterns. Each bar has 16 steps. Use . for a rest, 1–9 for drums, a base-36 pitch and velocity for notes, and - to hold. Apply to hear edits. Re-encoding replaces them.",
      "Paste into Strudel to edit. Rhythm and notes use Strudel sounds, so playback and timing will differ."
    ][i];
    $("#saveCode").onclick=()=>save($("textarea").value,["sound-stamp.html","score.json","patterns.strudel"][i],i?"text/plain":"text/html");
  }
  $("#apply").onclick=()=>{
    try{
      const data=editScore(result.data,$("textarea").value);
      if(bytes(player({...spec(),data}))>target-340)throw Error("Edit is too large. Shorten patterns or raise the size limit first.");
      $("#code").close();
      useStamp=true;choose("#listen",1);encode(true,data);
    }catch(e){$("#editError").textContent=e.message;}
  };
  options("#codeType",code);
  $("#view").onclick=()=>{
    $("#codeType").hidden=mode!=="score";choose("#codeType",0);code(0);
    $("#code").showModal();
  };
  $("#copy").onclick=async()=>{
    try{await navigator.clipboard.writeText($("textarea").value);$("#copy").textContent="Copied";}
    catch{$("textarea").select();$("#copy").textContent="Select and copy";}
  };
  const download=()=>save(result.html,"sound-stamp.html","text/html");
  $("#download").onclick=download;
  $("#proceed").onclick=()=>{
    if(!result)return;
    pause();frame.srcdoc=result.html;
    $("#rights").checked=false;$("#confirm").disabled=true;
    if(!native)$("#classic").hidden=true;
    $("#summary").textContent=label()+" · "+time(duration())+" · "+fmt(bytes(result.html))+" bytes";
    $("#release").showModal();
  };
  $("#rights").onchange=()=>{$("#confirm").disabled=!$("#rights").checked;};
  $("#confirm").onclick=()=>{
    if(!$("#rights").checked||!result)return;
    if(!native){download();$("#classic").hidden=false;return;}
    $("#release").close();
    host.dispatchEvent(new CustomEvent("soundstampquote",{detail:result.html}));
  };
  if(native){
    controls(true); $(".drop").hidden=false; $(".workspace").hidden=true;
    $("#choose").onclick=()=>file.click();
  }else read();
  return ()=>{loadId++;observer.disconnect();window.removeEventListener("blur",onBlur);
    invalidate("");ctx?.close();root.replaceChildren();};
}

class SoundStudio extends HTMLElement {
  connectedCallback(){ this.cleanup=mount(this); }
  disconnectedCallback(){ this.cleanup?.(); }
}
if(!customElements.get("sound-studio"))customElements.define("sound-studio",SoundStudio);
