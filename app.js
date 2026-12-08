const HUKAM_API = 'https://api.gurbanisoul.com/v1/hukamnama/today';
const HUKAM_AUDIO_URL = 'https://old.sgpc.net/hukumnama/jpeg%20hukamnama/hukamnama.mp3';
const HUKAM_AUDIO_PAGE = 'https://hs.sgpc.net/';
const STORE_KEY = 'hukamnama-study-v1';

const state = {
  view: 'today',
  hukam: null,
  lesson: null,
  loading: true,
  error: null,
  reviewReveal: false,
};

let hukamAudio = null;
const audioState = { playing: false, current: 0, duration: 0, error: null };

function ensureHukamAudio() {
  if (hukamAudio) return hukamAudio;
  hukamAudio = new Audio(HUKAM_AUDIO_URL);
  hukamAudio.preload = 'metadata';
  hukamAudio.addEventListener('play', () => { audioState.playing = true; audioState.error = null; updateAudioUi(); });
  hukamAudio.addEventListener('pause', () => { audioState.playing = false; updateAudioUi(); });
  hukamAudio.addEventListener('ended', () => { audioState.playing = false; audioState.current = 0; updateAudioUi(); });
  hukamAudio.addEventListener('loadedmetadata', () => { audioState.duration = Number.isFinite(hukamAudio.duration) ? hukamAudio.duration : 0; updateAudioUi(); });
  hukamAudio.addEventListener('durationchange', () => { audioState.duration = Number.isFinite(hukamAudio.duration) ? hukamAudio.duration : 0; updateAudioUi(); });
  hukamAudio.addEventListener('timeupdate', () => { audioState.current = hukamAudio.currentTime || 0; updateAudioUi(); });
  hukamAudio.addEventListener('error', () => { audioState.playing = false; audioState.error = 'The official SGPC audio could not be loaded in this browser.'; updateAudioUi(); });
  return hukamAudio;
}

function formatAudioTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

function updateAudioUi() {
  const play = document.getElementById('audioPlay');
  const seek = document.getElementById('audioSeek');
  const time = document.getElementById('audioTime');
  const error = document.getElementById('audioError');
  if (play) {
    play.textContent = audioState.playing ? 'Ⅱ' : '▶';
    play.setAttribute('aria-label', audioState.playing ? 'Pause Hukamnama audio' : 'Play Hukamnama audio');
  }
  if (seek) {
    seek.max = audioState.duration || 1;
    seek.value = Math.min(audioState.current, audioState.duration || 1);
  }
  if (time) time.textContent = `${formatAudioTime(audioState.current)} / ${audioState.duration ? formatAudioTime(audioState.duration) : '—:—'}`;
  if (error) error.hidden = !audioState.error;
}

function audioView() {
  return `<section class="section audio-section" aria-labelledby="listen-title">
    <div class="audio-card">
      <div class="audio-copy">
        <div class="focus-label">Listen & follow</div>
        <h2 id="listen-title">Today’s Hukamnama audio</h2>
        <p>Official SGPC Mukhwak recording. Follow the Gurmukhi below while listening.</p>
      </div>
      <div class="audio-controls">
        <button class="audio-skip" id="audioBack" type="button" aria-label="Go back 10 seconds">↶ <span>10</span></button>
        <button class="audio-play" id="audioPlay" type="button" aria-label="Play Hukamnama audio">${audioState.playing ? 'Ⅱ' : '▶'}</button>
        <div class="audio-timeline">
          <input id="audioSeek" class="audio-seek" type="range" min="0" max="${audioState.duration || 1}" step="0.1" value="${Math.min(audioState.current, audioState.duration || 1)}" aria-label="Hukamnama audio position" />
          <div class="audio-time" id="audioTime">${formatAudioTime(audioState.current)} / ${audioState.duration ? formatAudioTime(audioState.duration) : '—:—'}</div>
        </div>
      </div>
      <div class="audio-error" id="audioError" ${audioState.error ? '' : 'hidden'}>
        ${esc(audioState.error || '')} <a href="${HUKAM_AUDIO_PAGE}" target="_blank" rel="noreferrer">Open SGPC’s official Mukhwak page</a>.
      </div>
    </div>
  </section>`;
}


const store = loadStore();

function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || freshStore();
  } catch {
    return freshStore();
  }
}

function freshStore() {
  return { profileName: '', studied: {}, cards: {}, reviewCount: 0 };
}

function saveStore() {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

function esc(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-GB', { day:'numeric', month:'long', year:'numeric', timeZone:'UTC' }).format(d);
}

function todayISO() { return new Date().toISOString().slice(0,10); }

async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,'0')).join('');
}

async function fetchHukam() {
  const res = await fetch(HUKAM_API, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Daily Hukamnama source returned ${res.status}.`);
  const data = await res.json();
  if (data.status !== 'published') {
    const when = data.expected_by ? new Date(data.expected_by).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : 'later';
    throw new Error(`Today's Hukamnama has not been published yet. Expected around ${when}.`);
  }
  const joined = data.lines.map(line => line.gurmukhi).join('\n');
  const actual = await sha256(joined);
  if (actual !== data.range_sha256) throw new Error('Integrity check failed. Gurbani has not been displayed.');
  return data;
}

async function fetchLesson(date) {
  try {
    const res = await fetch(`./data/${date}.json`, { cache: 'no-store' });
    if (!res.ok) return null;
    const lesson = await res.json();
    if (lesson?.source?.range_sha256 && lesson.source.range_sha256 !== state.hukam.range_sha256) return null;
    return lesson;
  } catch { return null; }
}

async function init() {
  render();
  try {
    state.hukam = await fetchHukam();
    state.lesson = await fetchLesson(state.hukam.amritsar_date);
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.loading = false;
    render();
  }
}

function topbar() {
  const date = state.hukam?.amritsar_date || todayISO();
  return `<header class="topbar">
    <div class="brand"><span class="brand-mark">ੴ</span><span class="brand-title">Hukamnama</span></div>
    <div class="date-chip">${esc(formatDate(date))}</div>
  </header>`;
}

function nav() {
  return `<nav class="bottom-nav" aria-label="Primary">
    ${navButton('today','⌂','Today')}
    ${navButton('review','◌','Review')}
    ${navButton('journey','◇','Journey')}
  </nav>`;
}

function navButton(view, icon, label) {
  return `<button class="nav-button ${state.view===view?'active':''}" data-view="${view}"><span>${icon}</span>${label}</button>`;
}

function loadingView() {
  return `${topbar()}<main class="loading"><div><div class="loading-mark">ੴ</div><p>Receiving today’s Hukamnama…</p></div></main>${nav()}`;
}

function errorView() {
  return `${topbar()}<main><section class="hero"><div class="hero-kicker">Hukamnama · Sri Harmandir Sahib</div><h1>Daily Gurbani Study</h1></section>
  <div class="notice error"><strong>Nothing unverified will be shown.</strong><br>${esc(state.error)}</div>
  <button class="primary-button" id="retry">Try again</button></main>${nav()}`;
}

function scriptureView() {
  const h = state.hukam;
  const attr = h.attribution || {};
  return `<section class="section scripture" id="gurbani">
    <div class="section-head"><h2 class="section-title">Gurbani</h2><span class="section-note">Original first · always</span></div>
    ${h.lines.map((line,i) => `<article class="verse ${line.is_heading?'heading':''}">
      <p class="gurmukhi" lang="pa">${esc(line.gurmukhi)}</p>
      ${line.translit ? `<p class="translit">${esc(line.translit)}</p>` : ''}
      ${line.en && !line.is_heading ? `<p class="reference-translation"><strong>Reference translation · ${esc(h.translation?.translator || 'English')}</strong><br>${esc(line.en)}</p>` : ''}
      ${line.is_rahao ? '<span class="rahao-badge">Rahao · central pause</span>' : ''}
    </article>`).join('')}
    <p class="provenance">${esc(h.citation)} · ${attr.url ? `<a href="${esc(attr.url)}" target="_blank" rel="noreferrer">${esc(attr.text || 'Source')}</a>` : esc(attr.text || '')}</p>
  </section>`;
}

function noLessonView() {
  return `<section class="section"><div class="notice"><strong>The Gurbani above is live and integrity-checked.</strong><br>The deeper study layer for this date has not been generated yet. Once the scheduled study pipeline is enabled, this section will fill automatically each day without an app update.</div></section>`;
}

function lessonView() {
  const s = state.lesson?.study;
  if (!s) return noLessonView();
  const lineStudies = Array.isArray(s.line_by_line) ? s.line_by_line : [];
  const words = Array.isArray(s.key_words) ? s.key_words : [];
  const connections = Array.isArray(s.gurmat_connections) ? s.gurmat_connections : [];
  const related = Array.isArray(state.lesson.related_gurbani) ? state.lesson.related_gurbani : [];
  return `
    <section class="section">
      <div class="focus-card"><div class="focus-label">Central thread</div><h2>${esc(s.title || 'Today’s teaching')}</h2><p>${esc(s.central_teaching || '')}</p></div>
    </section>
    <section class="section">
      <div class="section-head"><h2 class="section-title">Understand the shabad</h2><span class="section-note">Close reading</span></div>
      ${s.context ? `<div class="study-block"><h3>Context & structure</h3><p>${esc(s.context)}</p></div>` : ''}
      ${s.rahao_focus ? `<div class="study-block"><h3>Why the Rahao matters</h3><p>${esc(s.rahao_focus)}</p></div>` : ''}
      ${lineStudies.map((x,i)=>`<div class="line-study"><div class="line-ref">${esc(x.reference || `Passage ${i+1}`)}</div><p class="close-translation">${esc(x.close_translation || '')}</p><p class="vichaar">${esc(x.vichaar || '')}</p></div>`).join('')}
    </section>
    ${words.length ? `<section class="section"><div class="section-head"><h2 class="section-title">Words worth keeping</h2><span class="section-note">Meaning in this context</span></div><div class="word-grid">${words.map(w=>`<div class="word-card"><div class="word-term" lang="pa">${esc(w.term || '')}</div><div class="word-roman">${esc(w.transliteration || '')}</div><div class="word-meaning">${esc(w.meaning_in_context || '')}${w.nuance?`<br><br>${esc(w.nuance)}`:''}</div></div>`).join('')}</div></section>` : ''}
    ${connections.length ? `<section class="section"><div class="section-head"><h2 class="section-title">Deeper Gurmat connections</h2><span class="section-note">Across Guru Granth Sahib Ji</span></div>${connections.map(c=>`<div class="connection"><div class="connection-name">${esc(c.concept || '')}</div><p>${esc(c.explanation || '')}</p></div>`).join('')}</section>` : ''}
    ${s.listener_transformation ? `<section class="section"><div class="study-block"><h3>What Guru Sahib is trying to change in the listener</h3><p>${esc(s.listener_transformation)}</p></div>${s.deeper_vichaar?`<div class="study-block"><h3>Deeper vichaar</h3><p>${esc(s.deeper_vichaar)}</p></div>`:''}</section>` : ''}
    ${related.length ? `<section class="section"><div class="section-head"><h2 class="section-title">Related Gurbani</h2><span class="section-note">Corpus-verified</span></div>${related.map(r=>`<article class="related-item"><div class="related-ang">Sri Guru Granth Sahib Ji · Ang ${esc(r.ang)}</div><p class="gurmukhi" lang="pa">${esc(r.gurmukhi || '')}</p><p class="translit">${esc(r.translit || '')}</p>${r.en?`<p class="reference-translation">${esc(r.en)}</p>`:''}</article>`).join('')}</section>` : ''}
    ${s.reflection ? `<section class="section"><div class="reflection"><div class="focus-label">Carry this today</div><p>${esc(s.reflection)}</p></div></section>` : ''}
    <section class="section"><button class="primary-button" id="markStudied" ${store.studied[state.hukam.amritsar_date]?'disabled':''}>${store.studied[state.hukam.amritsar_date]?'Studied today ✓':'Mark today as studied'}</button></section>`;
}

function todayView() {
  const h = state.hukam;
  return `${topbar()}<main>
    <section class="hero"><div class="hero-kicker">Hukamnama · Sri Harmandir Sahib</div><h1>${esc(h.raag || 'Today’s Hukamnama')}</h1><p class="hero-meta">${esc(h.author || 'Sri Guru Granth Sahib Ji')}<br>${esc(h.citation)}${h.ang_end && h.ang_end!==h.ang?`–${esc(h.ang_end)}`:''}</p></section>
    ${audioView()}
    ${scriptureView()}
    ${lessonView()}
  </main>${nav()}`;
}

function dueCards() {
  const now = Date.now();
  return Object.values(store.cards).filter(c => !c.dueAt || c.dueAt <= now).sort((a,b)=>(a.dueAt||0)-(b.dueAt||0));
}

function reviewView() {
  const due = dueCards();
  const card = due[0];
  let body;
  if (!card) {
    body = `<section class="hero"><div class="hero-kicker">Spaced remembrance</div><h1>Review</h1><p class="hero-meta">Nothing is due right now. Previous teachings will return when retrieval is useful.</p></section><div class="notice">Reviews are scheduled from the Hukamnamas you mark as studied. No streak pressure, scores or leaderboards.</div>`;
  } else {
    body = `<section class="hero"><div class="hero-kicker">${due.length} due</div><h1>Review</h1></section><article class="review-card"><div class="review-meta">${esc(card.date)} · ${esc(card.tag || 'Gurbani')}</div><div class="review-question">${esc(card.prompt)}</div>${state.reviewReveal?`<div class="review-answer">${esc(card.answer)}</div>`:`<button class="primary-button" id="reveal" style="margin-top:26px">Reveal</button>`}</article>${state.reviewReveal?`<div class="rating-row"><button class="rating-button" data-rating="again">Again</button><button class="rating-button" data-rating="hard">Hard</button><button class="rating-button good" data-rating="good">Good</button></div>`:''}`;
  }
  return `${topbar()}<main>${body}</main>${nav()}`;
}

function journeyView() {
  const studiedDates = Object.keys(store.studied);
  const themes = {};
  studiedDates.forEach(date => {
    for (const concept of store.studied[date]?.concepts || []) themes[concept] = (themes[concept]||0)+1;
  });
  const themeRows = Object.entries(themes).sort((a,b)=>b[1]-a[1]).slice(0,12);
  return `${topbar()}<main><section class="hero"><div class="hero-kicker">Your study trail</div><h1>${store.profileName ? `${esc(store.profileName)}’s journey` : 'Journey'}</h1><p class="hero-meta">A record of what you have encountered—not a measure of spirituality.</p></section>
    <section class="section"><div class="stat-grid"><div class="stat"><div class="stat-number">${studiedDates.length}</div><div class="stat-label">Hukamnamas</div></div><div class="stat"><div class="stat-number">${store.reviewCount||0}</div><div class="stat-label">Reviews</div></div><div class="stat"><div class="stat-number">${Object.keys(themes).length}</div><div class="stat-label">Themes</div></div></div></section>
    <section class="section"><div class="section-head"><h2 class="section-title">Themes encountered</h2><span class="section-note">From studied days</span></div>${themeRows.length?themeRows.map(([name,count])=>`<div class="theme-row"><div class="theme-name">${esc(name)}</div><div class="theme-count">${count}×</div></div>`).join(''):'<div class="notice">Mark daily lessons as studied and your recurring Gurmat themes will build here.</div>'}</section>
    <section class="section settings"><div class="section-head"><h2 class="section-title">This device</h2><span class="section-note">Private, local progress</span></div><label for="profileName">Name shown on this phone</label><input id="profileName" maxlength="30" value="${esc(store.profileName)}" placeholder="e.g. Reuben" /><div class="notice">Progress is currently stored only on this device. Dad and your brother will have independent histories on their own phones.</div></section>
  </main>${nav()}`;
}

function render() {
  const app = document.getElementById('app');
  if (state.loading) app.innerHTML = loadingView();
  else if (state.error && !state.hukam) app.innerHTML = errorView();
  else if (state.view === 'review') app.innerHTML = reviewView();
  else if (state.view === 'journey') app.innerHTML = journeyView();
  else app.innerHTML = todayView();
  bindEvents();
}

function bindEvents() {
  document.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => {
    state.view = btn.dataset.view;
    state.reviewReveal = false;
    window.scrollTo({top:0, behavior:'smooth'});
    render();
  }));
  document.getElementById('retry')?.addEventListener('click', () => { state.loading=true; state.error=null; init(); });
  document.getElementById('audioPlay')?.addEventListener('click', async () => {
    const audio = ensureHukamAudio();
    try {
      if (audio.paused) await audio.play();
      else audio.pause();
    } catch {
      audioState.error = 'Your browser blocked or could not reach the official SGPC audio.';
      updateAudioUi();
    }
  });
  document.getElementById('audioBack')?.addEventListener('click', () => {
    const audio = ensureHukamAudio();
    audio.currentTime = Math.max(0, (audio.currentTime || 0) - 10);
  });
  document.getElementById('audioSeek')?.addEventListener('input', e => {
    const audio = ensureHukamAudio();
    const next = Number(e.target.value);
    if (Number.isFinite(next)) audio.currentTime = next;
  });
  if (document.getElementById('audioPlay')) {
    ensureHukamAudio();
    updateAudioUi();
  }
  document.getElementById('reveal')?.addEventListener('click', () => { state.reviewReveal=true; render(); });
  document.getElementById('markStudied')?.addEventListener('click', markStudied);
  document.querySelectorAll('[data-rating]').forEach(btn => btn.addEventListener('click', () => rateCard(btn.dataset.rating)));
  document.getElementById('profileName')?.addEventListener('change', (e) => { store.profileName=e.target.value.trim(); saveStore(); render(); });
}

function markStudied() {
  if (!state.lesson?.study || !state.hukam) return;
  const date = state.hukam.amritsar_date;
  const concepts = (state.lesson.study.gurmat_connections || []).map(x=>x.concept).filter(Boolean);
  store.studied[date] = { at: Date.now(), concepts };
  const cards = state.lesson.study.review_cards || [];
  cards.forEach((c,i) => {
    const id = `${date}:${c.id || i}`;
    if (!store.cards[id]) store.cards[id] = { id, date, prompt:c.prompt, answer:c.answer, tag:c.tag||'Gurbani', stage:0, dueAt:Date.now() + 20*60*60*1000 };
  });
  saveStore();
  render();
}

function rateCard(rating) {
  const card = dueCards()[0];
  if (!card) return;
  const intervals = [1,3,7,14,30,60,120];
  if (rating === 'again') card.stage = 0;
  else if (rating === 'hard') card.stage = Math.max(0, (card.stage||0));
  else card.stage = Math.min(intervals.length-1, (card.stage||0)+1);
  const days = rating === 'again' ? 0.15 : rating === 'hard' ? Math.max(1, Math.floor(intervals[card.stage]/2)) : intervals[card.stage];
  card.dueAt = Date.now() + days*24*60*60*1000;
  store.reviewCount = (store.reviewCount||0)+1;
  saveStore();
  state.reviewReveal = false;
  render();
}

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(()=>{}));
init();
