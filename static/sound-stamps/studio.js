import { layout, icon } from "./ui.js";
import { bytes, cost, player, buildPlayer, limit } from "./player.js";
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
  const ecx=host.hasAttribute("ecx"), uploadOnly=native||ecx;
  const unit=ecx?" szats":" sats", minRate=ecx?1:.1;
  host.textContent="";
  const arcade=ecx&&!native&&host.hasAttribute("arcade");
  root.innerHTML=layout(native,ecx,arcade);
  const $=selector=>root.querySelector(selector);
  const all=selector=>Array.from(root.querySelectorAll(selector));
  const frame=$("iframe"), wave=$("#wave"), seek=$("#seek"), file=$("#file");
  const checkoutControls=arcade?["#arcMint","#tryShared"]:[];
  let source=null, pcm, result, coded, ctx, active, started=0, offset=0, raf=0;
  let cut=0, count=0, mix=[1,1,1], mode="score", target=8192, repeat=true, vinyl=false;
  const takes=new Map();
  let originalGain=1, stampGain=1;
  // Monitor only. Match RMS to a conservative reference with peak headroom.
  function monitorGain(buffer,start=0,end=buffer.length){
    let sum=0, peak=0;
    const length=Math.min(end,buffer.length);
    for(let c=0;c<buffer.numberOfChannels;c++){
      const samples=buffer.getChannelData(c);
      for(let i=start;i<length;i++){
        const x=samples[i];
        sum+=x*x;
        peak=Math.max(peak,Math.abs(x));
      }
    }
    const rms=Math.sqrt(sum/(buffer.numberOfChannels*(length-start)));
    return rms>0?Math.min(.1/rms,.95/peak,4):1;
  }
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
    const gain=ctx.createGain();
    gain.gain.value=$("#match").checked?(useStamp?stampGain:originalGain):1;
    node.connect(gain);gain.connect(ctx.destination);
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
  $("#match").onchange=()=>switchPlayback(()=>{});
  function compare(i){
    if(!source||loading)return;
    const next=i===1?"score":"spectral";
    if(!i||next===mode){
      switchPlayback(()=>{useStamp=!!i;$("#play").disabled=useStamp&&!coded;});
      return;
    }
    const resume=!!active;
    pause();
    const at=offset;
    mode=next;useStamp=true;
    choose("#modes",i-1);$("#tempo").hidden=i!==1;
    encode(false,null,{resume,at});
  }
  options("#listen",compare);
  options("#style",i=>{vinyl=!!i;refresh();});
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
  let sharedSizes=null, comparisonId=0, service=0;
  if(ecx && !native && host.hasAttribute("arcade")){
    fetch("/api/ecx/music-fee",{credentials:"omit",redirect:"error",cache:"no-store"})
      .then(r=>r.ok?r.json():null)
      .then(config=>{
        if(!host.isConnected||!root.contains(frame)||config?.chain!=="ecx"||
           !Number.isSafeInteger(config.fee)||config.fee<=0||config.fee>100000000)return;
        service=config.fee;
        $("#operator").hidden=false;
        $("#service").textContent=fmt(service)+unit;
        $("#feeNote").textContent="Includes the published Stampchain fee. Confirm in ECX Classic.";
        estimate();
      }).catch(()=>{ /* Keep network and output costs available offline. */ });
  }
  function estimate(){
    const n=result?bytes(result.html):0;
    const rate=clamp(Number($("#rate").value)||1,minRate,1000);
    const x=cost(n,rate);
    $("#format").textContent=(mode==="score"?"Score":"Spectral")+" stamp";
    $("#outputs").textContent=n?fmt(x.outputs)+" data outputs":"Data outputs";
    $("#chunk").textContent="Each additional 32 bytes costs about "+fmt(Math.round(333+43*rate))+unit+".";
    $(".breakdown").style.visibility=n?"visible":"hidden";
    ["music","synth","player"].forEach((key,index)=>{
      const size=result?.[key]||0;
      $("#"+key).textContent=n?fmt(size)+" B":"—";
      $(".breakdown").children[index].style.flex=size;
    });
    const diff=n?cost(result.large,rate).subtotal-cost(result.small,rate).subtotal:0;
    $("#artCost").textContent=n
      ? "Vinyl adds "+fmt(result.large-result.small)+" B (≈ "+fmt(diff)+unit+"). "+
        (result.large>Math.min(limit,target)?"Raise the size limit to use it.":"Same audio.")
      :"";
    $("#bytes").textContent=n?fmt(n)+" B":"—";
    $("#costLabel").textContent=service?"Estimated total":"Dust + network";
    $("#estimate").textContent=n?"≈ "+fmt(x.subtotal+service)+unit:"—";
    $("#dust").textContent=n?fmt(x.dust)+unit:"—";
    $("#network").textContent=n?fmt(x.miner)+unit:"—";
    if(!ecx)return;
    $("#shared").hidden=!n||!sharedSizes;
    if(!n||!sharedSizes)return;
    const child=cost(sharedSizes.child,rate), parent=cost(sharedSizes.parent,rate);
    const compact=cost(result.small,rate);
    const saved=compact.subtotal-child.subtotal;
    $("#saving").textContent=saved>0?"Save "+fmt(saved)+unit:"No saving";
    $("#comparison").textContent="Compact "+fmt(result.small)+" B → "+fmt(sharedSizes.child)+" B per track. "+fmt(compact.outputs)+" → "+fmt(child.outputs)+" outputs.";
    $("#amortize").textContent="The shared player adds "+fmt(sharedSizes.parent)+" B once."+(saved>0?" Break-even at "+fmt(Math.ceil((parent.subtotal+service)/saved))+" similar tracks"+(service?", assuming the same service fee per mint.":" before service fees."):"");
  }
  function compareShared(cfg){
    sharedSizes=null;
    if(!ecx)return;
    const snapshot=result, ticket=++comparisonId;
    import("./recursive.js").then(({measure})=>{
      if(result!==snapshot||comparisonId!==ticket)return;
      sharedSizes=measure(cfg);
      estimate();
    }).catch(()=>{ /* Optional comparison never blocks the standalone export. */ });
  }
  $("#rate").oninput=estimate;
  $("#rate").onchange=()=>{
    $("#rate").value=clamp(+$("#rate").value||1,minRate,1000);estimate();
  };
  function spec(){
    return {title:label(),mode,mix,target,ink,repeat,bpm:+$("#bpm").value||0};
  }
  function refresh(){
    if(!result)return;
    showError();
    const cfg={...spec(),data:result.data};
    const compact=buildPlayer(cfg), art=buildPlayer({...cfg,vinyl:true});
    const cap=Math.min(target,limit);
    $("#style button:last-child").disabled=art.total>cap;
    if(vinyl && art.total>cap){
      vinyl=false;
      showError("Vinyl exceeded the limit. Switched to Compact with the same audio.");
    }
    choose("#style",vinyl?1:0);
    const selected=vinyl?art:compact;
    Object.assign(result,selected,{small:compact.total,large:art.total});
    compareShared(cfg);
    const valid=selected.total<=cap;
    if(!valid){showError("Shorten the title or increase the size limit.");
      $("#status").textContent="Over the size limit";}
    frame.hidden=!valid;
    if(valid)frame.srcdoc=result.html;
    $("#status").hidden=valid;
    for(const id of [...checkoutControls,"#view","#proceed","#download"])$(id).disabled=!valid;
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
    for(const id of [...checkoutControls,"#view","#proceed","#download","#style button:last-child"])$(id).disabled=true;
    all("#listen button").forEach(el=>el.disabled=true);
    estimate();
  }
  function encode(reuse=false,edit=null,transport=null){
    if(!pcm||loading)return;
    const prev=takes.get(mode);
    if(reuse||edit)takes.delete(mode);
    const cached=edit || (reuse?(result?.data||prev?.data):null);
    showError();invalidate("Encoding…");
    const ticket=revision;
    $("#detected").textContent="";
    $("#play").disabled=true;
    $("#advice").textContent=mode==="score"
      ?"A 4/4 synth arrangement. Raising the limit only helps if there are more notes to store."
      : (target===4096?1680:target-4870)/duration()<360
      ?"Some detail will be lost. Try a shorter loop or raise the limit."
      :"Spectral keeps more of the original texture. Try a lower limit and listen for changes.";
    const fail=message=>{
      if(ticket!==revision)return;
      useStamp=false;choose("#listen",0);$("#play").disabled=false;invalidate("Change settings to try again.");
      $("#listen button:first-child").disabled=false;
      showError(message);
    };
    const done=take=>{
      coded=take.coded;stampGain=take.gain;
      result={data:take.data};
      if(mode==="score")$("#detected").textContent=JSON.parse(take.data).bpm+" BPM";
      all("#listen button").forEach(el=>el.disabled=false);
      $("#play").disabled=false;
      refresh();
      if(transport){
        offset=transport.at;tick();
        if(transport.resume)play();
      }
    };
    if(!reuse&&!edit&&prev){done(prev);return;}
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
            const take={data:data.data,coded,gain:monitorGain(coded)};
            takes.set(mode,take);
            done(take);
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
    const ratio=source.sampleRate/16000;
    originalGain=monitorGain(source,Math.round(cut*ratio),Math.round((cut+count)*ratio));
    takes.clear();draw();encode();
  }
  $("#start").onchange=()=>range(+$("#start").value,duration());
  $("#length").onchange=()=>range(cut/16000,+$("#length").value);
  $("#all").onclick=()=>range(0,360);
  options("#modes",i=>{
    if(!pcm||loading)return;
    choose("#listen",i+1);
    if(!result&&mode===(i?"spectral":"score")){useStamp=true;encode();return;}
    compare(i+1);
  });
  options("#sizes",i=>{
    const next=4096*2**i;
    if(target===next)return;
    target=next;takes.clear();encode();
  });
  $("#bpm").onchange=()=>{
    if($("#bpm").value)$("#bpm").value=clamp(+$("#bpm").value,40,240);
    takes.delete("score");encode();
  };
  $("#mixButton").onclick=()=>{
    const shown=$("#mix").hidden;$("#mix").hidden=!shown;
    $("#mixButton").setAttribute("aria-expanded",shown);
  };
  all("#mix input").forEach((el,i)=>{
    el.oninput=()=>{mix[i]=+el.value;el.nextElementSibling.value=Math.round(mix[i]*100)+"%";takes.delete(mode==="score"?"spectral":"score");encode(true);};
  });
  options(".swatches",i=>{ink=i;refresh();});
  $("#title").oninput=refresh;
  function controls(disabled){
    for(const sel of ["#play","#start","#length","#all","#seek","#loop"])$(sel).disabled=disabled;
    all("#modes button").forEach(el=>el.disabled=disabled);
  }
  async function read(input){
    const id=++loadId;
    for(const dialog of all("dialog[open]"))dialog.close();
    const demo=!input;
    if(uploadOnly&&demo)return;
    $(".drop").hidden=true; $(".workspace").hidden=false;
    loading=true;controls(true);showError();
    invalidate(demo?"Loading demo…":"Reading audio…");
    source=null;pcm=null;takes.clear();useStamp=false;choose("#listen",0);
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
      mode="score";choose("#modes",0);$("#tempo").hidden=false;
      range(0,360);
    }catch(e){
      if(id!==loadId)return;
      loading=false;source=null;pcm=null;
      $("#fileName").textContent="Choose a track";$("#meta").textContent="WAV, MP3, FLAC or M4A";
      $("#status").textContent="Upload a song to start";
      $("canvas").width=0;$("#ticks").replaceChildren();$("#duration").textContent="0:00";
      if(uploadOnly){$(".drop").hidden=false;$(".workspace").hidden=true;}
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
  if(!uploadOnly)$("#demo").onclick=()=>{$("#info").close();read();};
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
      if(bytes(player({...spec(),data}))>Math.min(target,limit))throw Error("Edit is too large. Shorten patterns or raise the size limit first.");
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
  if(arcade){
    const checkout=recursive=>{
      if(!result||$("#proceed").disabled)return;
      pause();frame.srcdoc=result.html;
      const detail={html:result.html,rate:clamp(+$("#rate").value||1,1,1000),
        spec:{...spec(),data:result.data,mix:[...mix]},style:vinyl?"Vinyl":"Compact",
        recursive,seconds:duration(),compactBytes:result.small};
      const handled=!host.dispatchEvent(new CustomEvent("ecxreview",{detail,cancelable:true}));
      if(!handled)showError("Mint review is unavailable. Export the file for ECX Classic instead.");
    };
    $("#arcMint").onclick=()=>checkout(false);
    $("#tryShared").onclick=()=>checkout(true);
  }
  const download=()=>save(result.html,"sound-stamp.html","text/html");
  $("#download").onclick=download;
  $("#proceed").onclick=()=>{
    if(!result)return;
    pause();frame.srcdoc=result.html;
    $("#rights").checked=false;$("#confirm").disabled=true;
    if(!native)$("#classic").hidden=true;
    $("#summary").textContent=label()+" · "+(mode==="score"?"Score":"Spectral")+" · "+(vinyl?"Vinyl":"Compact")+" · "+time(duration())+" · "+fmt(bytes(result.html))+" bytes";
    $("#release").showModal();
  };
  $("#rights").onchange=()=>{$("#confirm").disabled=!$("#rights").checked;};
  $("#confirm").onclick=()=>{
    if(!$("#rights").checked||!result)return;
    if(!native){download();$("#classic").hidden=false;return;}
    $("#release").close();
    host.dispatchEvent(new CustomEvent("soundstampquote",{detail:result.html}));
  };
  if(uploadOnly){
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
