async function purgeLegacyAppCache(){
  try{
    if('serviceWorker' in navigator){
      const regs=await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r=>r.unregister()));
    }
    if('caches' in window){
      const keys=await caches.keys();
      await Promise.all(keys.map(k=>caches.delete(k)));
    }
  }catch{}
}

const HUKAM_API = 'https://api.gurbanisoul.com/v1/hukamnama/today';
const HUKAM_AUDIO = 'https://github.com/ReubenSidhu123/hukamnama-study/releases/download/daily-audio/hukamnama.mp3';
const SIMRAN_AUDIO = 'https://github.com/ReubenSidhu123/hukamnama-study/releases/download/daily-audio/simran.mp3';
const STORE_KEY = 'hukamnama-study-v1';

const state = { hukam:null, lesson:null, error:null, audioPlaying:false, audioCurrent:0, audioDuration:0, audioError:null };
let hukamAudio = null;
let simranAudio = null;
let simranSuspended = false;

const store = loadStore();

function loadStore(){
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || {profileName:'',studied:{},cards:{},reviewCount:0,simranEnabled:false};
  } catch {
    return {profileName:'',studied:{},cards:{},reviewCount:0,simranEnabled:false};
  }
}
function saveStore(){ localStorage.setItem(STORE_KEY, JSON.stringify(store)); }
function esc(v=''){
  return String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
}
function fmtDate(iso){
  const d=new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(d);
}
function fmtTime(s){
  if(!Number.isFinite(s)||s<0) return '0:00';
  return `${Math.floor(s/60)}:${Math.floor(s%60).toString().padStart(2,'0')}`;
}
async function sha256(text){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function fetchHukam(){
  const r=await fetch(HUKAM_API,{cache:'no-store'});
  if(!r.ok) throw new Error(`Daily Hukamnama source returned ${r.status}.`);
  const h=await r.json();
  if(h.status!=='published') throw new Error("Today's Hukamnama has not been published yet.");
  const actual=await sha256((h.lines||[]).map(x=>x.gurmukhi).join('\n'));
  if(actual!==h.range_sha256) throw new Error('Integrity check failed. Gurbani has not been displayed.');
  return h;
}
async function fetchLesson(date){
  try{
    const r=await fetch(`./data/${date}.json?v=20261209f`,{cache:'no-store'});
    if(!r.ok) return null;
    const doc=await r.json();
    if(doc?.source?.range_sha256 && doc.source.range_sha256!==state.hukam.range_sha256) return null;
    return doc;
  }catch{return null}
}

function ensureSimran(){
  if(simranAudio) return simranAudio;
  simranAudio=new Audio(SIMRAN_AUDIO);
  simranAudio.loop=true;
  simranAudio.preload='metadata';
  simranAudio.volume=Number.isFinite(Number(store.simranVolume)) ? Math.min(.45, Math.max(.05, Number(store.simranVolume))) : .22;
  simranAudio.addEventListener('play',()=>{ store.simranEnabled=true; saveStore(); updateSimranUi(); });
  simranAudio.addEventListener('pause',()=>{ updateSimranUi(); });
  simranAudio.addEventListener('waiting',()=>{ updateSimranUi('Loading…'); });
  simranAudio.addEventListener('canplay',()=>{ updateSimranUi(); });
  simranAudio.addEventListener('error',()=>{ store.simranEnabled=false; saveStore(); updateSimranUi('Audio unavailable'); });
  return simranAudio;
}
async function toggleSimran(){
  const audio=ensureSimran();
  if(!audio.paused){
    store.simranEnabled=false;
    simranSuspended=false;
    audio.pause();
    saveStore();
    updateSimranUi();
    return;
  }
  if(state.audioPlaying){
    store.simranEnabled=true;
    simranSuspended=true;
    saveStore();
    updateSimranUi('Paused while Hukamnama plays');
    return;
  }
  store.simranEnabled=true;
  saveStore();
  try{
    await audio.play();
  }catch{
    store.simranEnabled=false;
    saveStore();
    updateSimranUi('Could not start audio');
  }
}
function setSimranVolume(value){
  const v=Math.min(.45,Math.max(.05,Number(value)||.22));
  store.simranVolume=v;
  saveStore();
  ensureSimran().volume=v;
  updateSimranUi();
}
function updateSimranUi(note=''){
  const play=document.getElementById('simranPlay');
  const status=document.getElementById('simranStatus');
  const volume=document.getElementById('simranVolume');
  const audio=simranAudio;
  const actuallyPlaying=!!audio && !audio.paused && !audio.ended;
  if(play){
    play.textContent=actuallyPlaying?'Ⅱ':'▶';
    play.setAttribute('aria-label',actuallyPlaying?'Pause background Simran':'Play background Simran');
  }
  if(status){
    if(note) status.textContent=note;
    else if(simranSuspended && store.simranEnabled) status.textContent='Paused while Hukamnama plays';
    else if(actuallyPlaying) status.textContent='Playing quietly in the background';
    else status.textContent='Off';
  }
  if(volume) volume.value=String(store.simranVolume ?? .22);
}
function pauseSimran(){
  if(store.simranEnabled && simranAudio && !simranAudio.paused){
    simranSuspended=true;
    simranAudio.pause();
    updateSimranUi('Paused while Hukamnama plays');
  }
}
function resumeSimran(){
  if(store.simranEnabled && simranSuspended){
    simranSuspended=false;
    ensureSimran().play().catch(()=>{ store.simranEnabled=false; saveStore(); updateSimranUi('Could not resume'); });
  }
}

function ensureHukamAudio(){
  if(hukamAudio) return hukamAudio;
  hukamAudio=new Audio(`${HUKAM_AUDIO}?d=${encodeURIComponent(state.hukam?.amritsar_date||'today')}`);
  hukamAudio.preload='metadata';
  hukamAudio.addEventListener('play',()=>{state.audioPlaying=true;state.audioError=null;pauseSimran();updateAudio()});
  hukamAudio.addEventListener('pause',()=>{state.audioPlaying=false;updateAudio();resumeSimran()});
  hukamAudio.addEventListener('ended',()=>{state.audioPlaying=false;state.audioCurrent=0;updateAudio();resumeSimran()});
  hukamAudio.addEventListener('timeupdate',()=>{state.audioCurrent=hukamAudio.currentTime||0;updateAudio()});
  hukamAudio.addEventListener('loadedmetadata',()=>{state.audioDuration=Number.isFinite(hukamAudio.duration)?hukamAudio.duration:0;updateAudio()});
  hukamAudio.addEventListener('durationchange',()=>{state.audioDuration=Number.isFinite(hukamAudio.duration)?hukamAudio.duration:0;updateAudio()});
  hukamAudio.addEventListener('error',()=>{state.audioPlaying=false;state.audioError='Audio could not load from the GitHub mirror.';updateAudio()});
  return hukamAudio;
}
function updateAudio(){
  const play=document.getElementById('play');
  const range=document.getElementById('seek');
  const time=document.getElementById('time');
  const status=document.getElementById('audioStatus');
  if(play){play.textContent=state.audioPlaying?'Ⅱ':'▶';play.setAttribute('aria-label',state.audioPlaying?'Pause Hukamnama':'Play Hukamnama')}
  if(range){range.max=state.audioDuration||1;range.value=Math.min(state.audioCurrent,state.audioDuration||1)}
  if(time) time.textContent=`${fmtTime(state.audioCurrent)} / ${state.audioDuration?fmtTime(state.audioDuration):'—:—'}`;
  if(status){status.textContent=state.audioError||'Official Sri Harmandir Sahib Mukhwak';status.classList.toggle('bad',!!state.audioError)}
}

function header(){
  const h=state.hukam;
  return `<header class="top">
    <a class="back" href="./?v=20261209f" aria-label="Back to Today">← <span>Today</span></a>
    <div class="title"><strong>${esc(h.raag||'Hukamnama')}</strong><small>${esc(h.citation||'Sri Guru Granth Sahib Ji')}</small></div>
    <span></span>
  </header>`;
}
function audioBar(){
  return `<div class="listen"><div class="listen-inner">
    <button class="play" id="play" type="button" aria-label="Play Hukamnama">▶</button>
    <button class="rewind" id="rewind" type="button" aria-label="Rewind ten seconds">↶10</button>
    <div class="track">
      <input id="seek" type="range" min="0" max="1" value="0" step=".1" aria-label="Audio position">
      <div class="track-meta"><span id="audioStatus">Official Sri Harmandir Sahib Mukhwak</span><span id="time">0:00 / —:—</span></div>
    </div>
  </div>
  <div class="ambient">
    <div class="ambient-copy"><strong>Background Simran</strong><small id="simranStatus">Off</small></div>
    <button class="ambient-play" id="simranPlay" type="button" aria-label="Play background Simran">▶</button>
    <input id="simranVolume" class="ambient-volume" type="range" min="0.05" max="0.45" step="0.01" value="${store.simranVolume ?? .22}" aria-label="Background Simran volume">
  </div>
  </div>`;
}

function findStudy(studies,index){
  return studies.find(x=>Number(x.source_line)===index+1) || studies[index] || {};
}
function lineWords(x){
  const arr=Array.isArray(x.words)?x.words:[];
  if(!arr.length) return '';
  return `<div class="analysis"><span class="label">Words & sense</span><div class="word-list">${arr.map(w=>`<div class="word">
    <div class="word-term"><span lang="pa">${esc(w.term||'')}</span><small>${esc(w.transliteration||'')}</small></div>
    <p>${esc(w.meaning||w.meaning_in_context||'')}</p>
  </div>`).join('')}</div></div>`;
}
function passage(line,index,x){
  return `<article class="passage ${line.is_rahao?'rahao':''}">
    <div class="number">${line.is_rahao?'Rahao · central teaching':`Passage ${String(index+1).padStart(2,'0')}`}</div>
    <p class="gurbani" lang="pa">${esc(line.gurmukhi)}</p>
    ${line.translit?`<p class="roman">${esc(line.translit)}</p>`:''}
    <div class="english"><span class="label">Close English</span><p>${esc(x.close_translation||line.en||'')}</p></div>
    ${lineWords(x)}
    ${x.vichaar?`<div class="vichaar"><span class="label">Vichaar</span><p>${esc(x.vichaar)}</p></div>`:''}
    ${line.en?`<details class="reference"><summary>Reference English translation</summary><p>${esc(line.en)}</p></details>`:''}
  </article>`;
}
function deepSection(s){
  if(!s) return '';
  const connections=Array.isArray(s.gurmat_connections)?s.gurmat_connections:[];
  return `<section class="deep">
    <span class="kicker">Go deeper</span><h2>What the shabad is doing</h2>
    ${connections.map(c=>`<div class="connection"><strong>${esc(c.concept||'')}</strong><p>${esc(c.explanation||'')}</p></div>`).join('')}
    ${s.listener_transformation?`<div class="long"><h3>What Guru Sahib is trying to change in the listener</h3><p>${esc(s.listener_transformation)}</p></div>`:''}
    ${s.deeper_vichaar?`<div class="long"><h3>Integrated vichaar</h3><p>${esc(s.deeper_vichaar)}</p></div>`:''}
    ${s.reflection?`<div class="reflection"><span>Carry this today</span><p>${esc(s.reflection)}</p></div>`:''}
    <button class="studied" id="markStudied" ${store.studied?.[state.hukam.amritsar_date]?'disabled':''}>${store.studied?.[state.hukam.amritsar_date]?'Studied today ✓':'Mark today as studied'}</button>
  </section>`;
}
function render(){
  const root=document.getElementById('readerApp');
  if(state.error){
    root.innerHTML=`<main><div class="error-box"><strong>Unable to open the verified Hukamnama.</strong><br>${esc(state.error)}<br><br><a href="./?v=20261209f">Back to Today</a></div></main>`;
    return;
  }
  if(!state.hukam){
    root.innerHTML=`<div class="loading"><div><div class="loading-mark">ੴ</div><p>Opening today’s Hukamnama…</p></div></div>`;
    return;
  }
  const h=state.hukam;
  const s=state.lesson?.study||null;
  const lines=h.lines||[];
  const invocation=lines.filter(l=>l.is_heading || /^ੴ/.test((l.gurmukhi||'').trim()));
  const body=lines.filter(l=>!l.is_heading && !/^ੴ/.test((l.gurmukhi||'').trim()));
  const studies=Array.isArray(s?.line_by_line)?s.line_by_line:[];
  root.innerHTML=`${header()}${audioBar()}<main>
    <section class="intro">
      <div class="kicker">${esc(fmtDate(h.amritsar_date))} · Sri Harmandir Sahib</div>
      <h1>${esc(h.raag||'Hukamnama')}</h1>
      <p class="meta">${esc(h.author||'Sri Guru Granth Sahib Ji')}<br>${esc(h.citation||'')}</p>
    </section>
    ${s?`<section class="guide">
      <div class="guide-block"><span class="label">Structure</span><p>${esc(s.context||'')}</p></div>
      ${s.rahao_focus?`<div class="guide-block"><span class="label">Why the Rahao matters</span><p>${esc(s.rahao_focus)}</p></div>`:''}
    </section>`:`<div class="fallback">The verified Gurbani is available now. Today’s deeper commentary has not been generated yet.</div>`}
    ${invocation.length?`<section class="invocation">${invocation.map(l=>`<p class="gurbani" lang="pa">${esc(l.gurmukhi)}</p>${l.translit?`<p class="roman">${esc(l.translit)}</p>`:''}`).join('')}</section>`:''}
    <section>${body.map((line,i)=>passage(line,i,findStudy(studies,i))).join('')}</section>
    ${deepSection(s)}
    <p class="source">Gurbani is fetched live and SHA-256 integrity checked. Romanisation, English and vichaar are separate study layers.</p>
  </main>`;
  bind();
}
function markStudied(){
  const s=state.lesson?.study;
  if(!s) return;
  if(!store.studied) store.studied={};
  if(!store.cards) store.cards={};
  const date=state.hukam.amritsar_date;
  const concepts=(s.gurmat_connections||[]).map(x=>x.concept).filter(Boolean);
  store.studied[date]={at:Date.now(),concepts};
  (s.review_cards||[]).forEach((c,i)=>{
    const id=`${date}:${c.id||i}`;
    if(!store.cards[id]) store.cards[id]={id,date,prompt:c.prompt,answer:c.answer,tag:c.tag||'Gurbani',stage:0,dueAt:Date.now()+20*60*60*1000};
  });
  saveStore();
  render();
}
function bind(){
  document.getElementById('simranPlay')?.addEventListener('click',toggleSimran);
  document.getElementById('simranVolume')?.addEventListener('input',e=>setSimranVolume(e.target.value));
  document.getElementById('play')?.addEventListener('click',async()=>{
    const a=ensureHukamAudio();
    try{a.paused?await a.play():a.pause()}catch{state.audioError='Tap again or check your connection.';updateAudio()}
  });
  document.getElementById('rewind')?.addEventListener('click',()=>{const a=ensureHukamAudio();a.currentTime=Math.max(0,(a.currentTime||0)-10)});
  document.getElementById('seek')?.addEventListener('input',e=>{const n=Number(e.target.value);if(Number.isFinite(n)) ensureHukamAudio().currentTime=n});
  document.getElementById('markStudied')?.addEventListener('click',markStudied);
  updateAudio();
  updateSimranUi();
}
async function init(){
  render();
  try{
    state.hukam=await fetchHukam();
    state.lesson=await fetchLesson(state.hukam.amritsar_date);
  }catch(e){state.error=e instanceof Error?e.message:String(e)}
  render();
  if(store.simranEnabled){
    document.addEventListener('pointerdown',()=>{
      if(!state.audioPlaying && store.simranEnabled) ensureSimran().play().catch(()=>{ store.simranEnabled=false; saveStore(); updateSimranUi('Could not start audio'); });
    },{once:true});
  }
}
purgeLegacyAppCache();
init();
