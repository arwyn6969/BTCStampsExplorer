import { inks } from "./player.js";

const paths = {
  upload: "M12 16V3m-6 6 6-6 6 6M3 14v6h18v-6",
  file: "M9 18V5l12-2v13M9 18a3 3 0 1 1-3-3h3M21 16a3 3 0 1 1-3-3h3",
  wave: "M2 10v4m4-9v14m4-17v20m4-15v10m4-12v14m4-9v4",
  score: "M3 4h6m4 0h2m3 0h3M3 9h2m4 0h9M6 14h5m4 0h6M3 19h4m4 0h3",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 0 1 6 0c0 3-3 2-3 5m0 3h.1",
  repeat: "M17 2l4 4-4 4M21 6H6Q3 6 3 10M7 22l-4-4 4-4m-4 4h15q3 0 3-4",
  download:"M12 3v13m-6-6 6 6 6-6M3 16v5h18v-5",
  play: "M7 4v16l13-8z",
  pause: "M6 4h3v16H6zM15 4h3v16h-3z",
  code: "M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  close:"M5 5l14 14M5 19 19 5",
  sliders:"M3 7h5m4 0h9M3 17h9m4 0h5M8 4h4v6H8zm4 10h4v6h-4z",
  edit:"M4 20l1-5L17 3l4 4L9 19zM14 6l4 4",
};
export const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${["play","pause"].includes(key)?"currentColor":"none"}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;

export function layout(native,ecx=false,arcade=false) {
  const chain=ecx?"eCash (ECX)":"Bitcoin";
  const classic=ecx?"https://ecx.stampchain.io/create/classic":"https://stampchain.io/create/classic";
  return `<link rel="stylesheet" href="${new URL("./studio.css",import.meta.url)}">
  <div class="top split"><div><h1>${ecx?"Sound eSTAMPS":"Sound Stamps"}</h1>
    <p>${ecx?"Turn a track into a playable eSTAMP on eCash (ECX).":"Turn your track into a playable Bitcoin Stamp."}</p></div>
    <button id="help" aria-label="How it works" class="bare">${icon("help")}<span>How it works</span></button>
  </div>
  <div id="error" role="alert" hidden></div>
  <section class="drop" hidden>
    <div class="vinyl" aria-hidden="true"></div>
    <h2>Drop a song here</h2>
    <p>WAV, MP3, FLAC or M4A · Up to 6 minutes and 80 MB</p>
    <button id="choose" class="accent">${icon("upload")}Upload song</button>
    <small>${icon("lock")} The recording stays on your device.</small>
  </section>
  <div class="workspace">
    <div class="left">
      <section class="source">
        <div class="split">
          <div class="line flex"><div class="tile">${icon("file")}</div><div class="flex">
            <h2 id="fileName">Choose a track</h2><small id="meta">WAV, MP3, FLAC or M4A</small>
          </div></div>
          <button id="upload" class="accent">${icon("upload")}Upload song</button>
          <input type="file" id="file" hidden accept="audio/*,.wav,.mp3,.flac,.m4a,.ogg,.aac">
        </div>
        <div id="wave" class="wave"><canvas aria-hidden="true"></canvas>
          <div id="range"><span></span><span></span></div><div id="cursor"></div>
          <input id="seek" type="range" min="0" max="100" step="any" aria-label="Playback position" value="0">
          <div id="ticks"></div>
        </div>
        <div class="split transport">
          <div class="line"><button class="round" id="play" aria-label="Play" disabled>${icon("play")}</button>
            <button id="loop" class="bare" aria-label="Loop playback and stamp" title="Loop playback and stamp" aria-pressed="true">${icon("repeat")}</button>
            <span class="time"><b id="elapsed">0:00</b> / <span id="duration">0:00</span></span>
          </div>
          <div class="switch" id="listen" role="group" aria-label="Compare audio">
            <button aria-pressed="true">Original</button><button aria-pressed="false" disabled>Score</button><button aria-pressed="false" disabled>Spectral</button>
          </div>
        </div>
        <label class="match"><input id="match" type="checkbox" checked>Match levels for listening</label>
        <div class="cut line">
          <label>Start <input type="number" id="start" min="0" step=".01" value="0"> s</label>
          <label>Length <input type="number" id="length" min=".25" step=".01" value="8"> s</label>
          <button id="all" class="bare">Full song</button>
        </div>
      </section>
      <section>
        <div class="split"><h2>Encoding</h2><button class="bare" id="mixButton" aria-expanded="false">${icon("sliders")}Mix</button></div>
        <div id="modes">
          <button aria-pressed="true">${icon("score")}<span>Score<small>Smaller · Notes and drums</small></span></button>
          <button aria-pressed="false">${icon("wave")}<span>Spectral<small>Closer to the recording</small></span></button>
        </div>
        <div id="mix" hidden>
        ${["Bass","Mid","High"].map(b=>`<label>${b}<input type="range" min="0" max="1.5" value="1" step=".05"><output>100%</output></label>`).join("")}
        </div>
        <div id="tempo" class="line" hidden><label>Tempo <input type="number" id="bpm" min="40" max="240" placeholder="Auto"></label><small id="detected"></small></div>
        <div class="split sizes"><label>Size limit</label><div class="switch" id="sizes" role="group" aria-label="Maximum stamp size">${[4,8,16,32,64].map(x=>`<button aria-pressed="${x===8}">${x} KB</button>`).join("")}</div></div>
        <small class="note" id="advice">Smaller stamps cost less. Larger stamps can keep more detail.</small>
      </section>
      <div class="privacy line">${icon("lock")}<span>Your recording stays on this device. The title, synth data and player go on ${chain}.</span></div>
    </div>
    <section class="result">
      <div class="split"><h2>Stamp preview</h2><button class="bare" id="view" disabled>${icon("code")}Code</button></div>
      <div id="style" role="group" aria-label="Player style" class="switch">
        <button aria-pressed="true">Compact</button><button aria-pressed="false">Vinyl</button>
      </div>
      <div class="paper">
        <iframe title="Exact playable Sound Stamp" sandbox="allow-scripts" hidden></iframe>
        <div id="status" role="status">Choose a track</div>
      </div>
      <div class="split titleline"><label class="line flex">${icon("edit")}<input id="title" aria-label="Stamp title" value="Midnight Dub" placeholder="Stamp title" maxlength="48"></label>
        <div class="swatches" role="group" aria-label="Ink colour">${inks.map((c,i)=>`<button aria-pressed="${i===0}" aria-label="${["Pink","Lime","Tangerine","Blue","Ivory"][i]}" style="--ink:${c}"></button>`).join("")}</div>
      </div>
      <div class="stats">
        <div class="split"><span id="format">Total stamp size</span><b id="bytes">—</b></div>
        <div class="breakdown" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="pieces"><span>Music <b id="music">—</b></span><span>Synth <b id="synth">—</b></span><span>Player <b id="player">—</b></span></div>
        <small id="artCost"></small>
        <details><summary class="split"><span id="costLabel">Estimated cost</span><b id="estimate">—</b></summary>
          <div class="split"><span id="outputs">Data outputs</span><span id="dust"></span></div>
          <div class="split"><label>Rate <input type="number" min="${ecx?"1":".1"}" step=".1" max="1000" id="rate" value="1"> ${ecx?"szat":"sat"}/vB</label><span id="network"></span></div>
          <div class="split" id="operator" hidden><span>Stampchain fee</span><span id="service"></span></div>
          <small id="chunk"></small><small>Estimate for one SegWit input and change. Your wallet quote can vary.</small>
        </details>
        <small id="feeNote">Excludes the Stampchain service fee.</small>
        ${ecx?`<details id="shared" hidden>
          <summary class="split"><span>Recursive preview</span><b id="saving"></b></summary>
          <small id="comparison"></small><small id="amortize"></small>
          <small>Sharing the player preserves the Compact sound. A recursive eSTAMP depends on a verified copy of that player on ECX.</small>
          ${arcade?'<button type="button" id="tryShared">Try recursive playback</button>':""}
        </details>`:""}
      </div>
      <div class="actions line">
        ${arcade?'<button id="arcMint" class="accent" disabled>Mint on ECX</button>':""}
        <button id="proceed" class="${arcade?"":"accent"}" disabled>${native?"Review mint":"Export stamp"}</button>
        <button aria-label="Download HTML player" title="Download HTML player" id="download" ${native?"":"hidden"} disabled>${icon("download")}</button>
      </div>
      ${native?"":arcade?'<small class="center">Review the cost before signing in Wonder Wallet.</small>':'<small class="center">Download HTML for Stampchain Classic</small>'}
    </section>
  </div>
  <dialog id="info"><div class="split"><h2>How it works</h2><button class="bare close" aria-label="Close">${icon("close")}</button></div>
    <p>Upload audio you have permission to publish, or drop it onto the editor. Choose up to six minutes. For a clear first test, try a short instrumental loop.</p>
    <p><b>Spectral</b> tracks frequencies and noise. <b>Score</b> finds a tempo, notes and percussion. Both create a synthetic interpretation. Vocals and dense arrangements can change substantially.</p>
    <p>Switch between Original, Score and Spectral as you listen. Selecting an encoder changes the export too. Level matching reduces loudness differences in the comparison only. Tap the preview to hear the actual file.</p>
    <p>Compact and Vinyl play the same music. Vinyl adds CSS artwork and a timeline. Each extra 32 bytes takes another ${chain} data output. The player, music and synth all fit inside one HTML file. It runs offline in browsers with JavaScript and Web Audio. You can download the player and inspect its source.</p>
    <p>${native?`Review the permanent player, service charge and ${chain} fees before signing in your wallet.`:"You can export the HTML for Classic. Review the final amount in your wallet before signing."}</p>
    <button id="demo" ${native||ecx?"hidden":""}>Load demo loop</button>
  </dialog>
  <dialog id="code"><div class="split"><h2>Source code</h2><button class="bare close" aria-label="Close">${icon("close")}</button></div>
    <div class="switch" id="codeType"><button aria-pressed="true">HTML</button><button aria-pressed="false">Score</button><button aria-pressed="false">Strudel</button></div>
    <p id="codeNote"></p><textarea maxlength="300000" readonly spellcheck="false" aria-label="Generated code"></textarea>
    <small id="editError" role="alert"></small><div class="line"><button id="apply" hidden class="accent">Apply</button><button id="copy">Copy code</button><button id="saveCode">${icon("download")}Save file</button></div>
  </dialog>
  <dialog id="release"><div class="split"><h2>${native?"Review mint":"Export stamp"}</h2><button class="bare close" aria-label="Close">${icon("close")}</button></div>
    <p id="summary"></p><p>This HTML file contains the title and a playable approximation. Publication on ${chain} is public and permanent.</p>
    <label class="consent"><input type="checkbox" id="rights">I have the rights to publish this music and have checked the result.</label>
    <p>${native?"Continue to send the player to Stampchain for a quote. You will review the final amount before signing.":"Save sound-stamp.html, then choose that file on Stampchain Classic. Check the service charge and network fees before signing in your wallet."}</p>
    <button class="accent" id="confirm" disabled>${native?"Get wallet quote":"Download HTML"}</button>
    ${native?"":`<a href="${classic}" target="_blank" rel="noopener noreferrer" id="classic" hidden>Open ${ecx?"ECX":"Stampchain"} Classic ↗</a>`}
  </dialog>`;
}
