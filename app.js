/* BakkrTomatoes — swipe to judge movies.
   Data: TMDB (with a key) or Apple's free iTunes movie catalogue (no key).
   Scores are kept in this browser's localStorage. */
(() => {
'use strict';

const $ = id => document.getElementById(id);
const CONFIG = window.BAKKR_CONFIG || {};
const STORE = 'bakkr.v1';
const IMG = 'https://image.tmdb.org/t/p/';
const GENRES = {28:'Action',12:'Adventure',16:'Animation',35:'Comedy',80:'Crime',99:'Documentary',18:'Drama',10751:'Family',14:'Fantasy',36:'History',27:'Horror',10402:'Music',9648:'Mystery',10749:'Romance',878:'Sci-Fi',10770:'TV Movie',53:'Thriller',10752:'War',37:'Western'};
const TMDB_SOURCES = [
  ['popular','Popular right now','/movie/popular'],
  ['trending','Trending this week','/trending/movie/week'],
  ['top_rated','All-time top rated','/movie/top_rated'],
  ['now_playing','In cinemas now','/movie/now_playing'],
  ['upcoming','Coming soon','/movie/upcoming'],
  ['g28','Action','/discover/movie',28],
  ['g35','Comedy','/discover/movie',35],
  ['g27','Horror','/discover/movie',27],
  ['g878','Sci-Fi','/discover/movie',878],
  ['g10749','Romance','/discover/movie',10749],
  ['g16','Animation','/discover/movie',16],
  ['g53','Thriller','/discover/movie',53],
  ['g18','Drama','/discover/movie',18],
];
const APPLE_SOURCES = [['mix','Random mix'],['action','Action'],['comedy','Comedy'],['horror','Horror'],['sci-fi','Sci-Fi'],['romance','Romance'],['christmas','Christmas'],['animated','Animated']];
const APPLE_TERMS = ['love','night','dead','war','star','king','dark','last','home','life','city','fire','blood','dream','space','time','world','house','secret','lost','wild','ghost','summer','heist','robot','shark','zombie','revenge','island','hero','monster','road','queen','mission','killer','storm','escape','family','school','detective'];

/* ---------- state ---------- */
const blank = () => ({pinHash:null, loggedIn:false, key:'', votes:{}, skipped:{}, hist:[], source:'', pages:{}});
let S = blank();
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {} };

const key = () => (S.key || CONFIG.tmdbKey || '').trim();
const mode = () => key() ? 'tmdb' : 'apple';
let queue = [], busy = false, loading = false, loadErr = '', starved = false;

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 1800);
}
async function hash(s) {
  s = 'bakkr-tomatoes:' + s;
  if (window.crypto?.subtle) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  let h = 5381; for (const c of s) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; return 'd' + h;
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (_) {}
    ta.remove(); return ok;
  }
}
function jsonp(url) {
  return new Promise((res, rej) => {
    const cb = 'bt' + Math.random().toString(36).slice(2), s = document.createElement('script');
    const done = () => { delete window[cb]; s.remove(); clearTimeout(t); };
    const t = setTimeout(() => { done(); rej(new Error('timeout')); }, 12000);
    window[cb] = d => { done(); res(d); };
    s.onerror = () => { done(); rej(new Error('network')); };
    s.src = url + '&callback=' + cb;
    document.head.appendChild(s);
  });
}

/* ---------- data sources ---------- */
async function tmdb(path, params = {}, k = key()) {
  const u = new URL('https://api.themoviedb.org/3' + path);
  const h = {accept: 'application/json'};
  if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k; else u.searchParams.set('api_key', k);
  u.searchParams.set('language', 'en-US');
  for (const [a, b] of Object.entries(params)) u.searchParams.set(a, b);
  const r = await fetch(u, {headers: h});
  if (r.status === 401) throw new Error('TMDB rejected the key. Check it in the More tab.');
  if (!r.ok) throw new Error('TMDB error ' + r.status);
  return r.json();
}
const fromTmdb = m => ({
  id: 't' + m.id, title: m.title || m.name || 'Untitled', year: (m.release_date || '').slice(0, 4),
  poster: m.poster_path ? IMG + 'w500' + m.poster_path : '', thumb: m.poster_path ? IMG + 'w185' + m.poster_path : '',
  overview: m.overview || '', rating: m.vote_average ? m.vote_average.toFixed(1) : '',
  genres: (m.genre_ids || []).map(g => GENRES[g]).filter(Boolean).slice(0, 3).join(' · ')
});
const fromApple = r => ({
  id: 'a' + r.trackId, title: r.trackName || 'Untitled', year: (r.releaseDate || '').slice(0, 4),
  poster: (r.artworkUrl100 || '').replace('100x100bb', '600x900bb'), thumb: (r.artworkUrl100 || '').replace('100x100bb', '200x300bb'),
  overview: r.longDescription || r.shortDescription || '', rating: '', genres: [r.primaryGenreName, r.contentAdvisoryRating].filter(Boolean).join(' · ')
});
async function apple(term, limit = 50) {
  const d = await jsonp('https://itunes.apple.com/search?media=movie&entity=movie&country=US&limit=' + limit + '&term=' + encodeURIComponent(term));
  return (d.results || []).filter(r => r.trackId && r.kind === 'feature-movie').map(fromApple);
}

async function fetchBatch() {
  const src = currentSource();
  const pg = (S.pages[mode() + ':' + src] || 0) + 1;
  S.pages[mode() + ':' + src] = pg;
  if (mode() === 'tmdb') {
    const s = TMDB_SOURCES.find(x => x[0] === src) || TMDB_SOURCES[0];
    const params = {page: pg};
    if (s[3]) Object.assign(params, {with_genres: s[3], sort_by: 'popularity.desc', 'vote_count.gte': 150});
    const d = await tmdb(s[2], params);
    if (pg >= Math.min(d.total_pages || 1, 500)) S.pages[mode() + ':' + src] = 0; // wrap around
    return (d.results || []).map(fromTmdb);
  }
  const term = src === 'mix' ? APPLE_TERMS[(Math.random() * APPLE_TERMS.length) | 0]
    : src + ' ' + ['', 'movie', 'night', 'love', 'dead', 'man'][pg % 6];
  return shuffle(await apple(term.trim()));
}

async function fill() {
  if (loading || queue.length >= 6) return;
  loading = true; loadErr = '';
  renderEmpty();
  let added = 0;
  try {
    for (let tries = 0; tries < 6 && queue.length < 6; tries++) {
      const have = new Set(queue.map(m => m.id));
      const fresh = (await fetchBatch()).filter(m => !S.votes[m.id] && !S.skipped[m.id] && !have.has(m.id));
      const wasEmpty = !queue.length;
      queue.push(...fresh); added += fresh.length;
      if (wasEmpty && queue.length) renderDeck();
    }
    save();
  } catch (e) { loadErr = e.message || 'Could not reach the movie database.'; }
  if (!added) starved = true;
  if (!queue.length && !loadErr) loadErr = 'No new movies in this list right now. Try another list.';
  loading = false;
  renderDeck();
}
function currentSource() {
  const list = mode() === 'tmdb' ? TMDB_SOURCES : APPLE_SOURCES;
  if (!list.some(x => x[0] === S.source)) S.source = list[0][0];
  return S.source;
}

/* ---------- deck ---------- */
function cardHTML(m, i) {
  const cls = i === 0 ? '' : ' back' + i;
  return `<article class="card${cls}" data-id="${esc(m.id)}">
    ${m.poster ? `<img class="poster" src="${esc(m.poster)}" alt="" draggable="false">` : `<div class="noposter">${esc(m.title)}</div>`}
    <div class="stamp ok">Certified<small>Bakkr approved</small></div>
    <div class="stamp bad">Certified<small>Trash</small></div>
    <div class="stamp skip">Not seen</div>
    <div class="info">
      <h2>${esc(m.title)}</h2>
      <div class="meta">${m.year ? `<span>${esc(m.year)}</span>` : ''}${m.rating ? `<span class="star">★ ${esc(m.rating)}</span>` : ''}${m.genres ? `<span>${esc(m.genres)}</span>` : ''}</div>
      ${m.overview ? `<p class="ov">${esc(m.overview)}</p><button class="more" type="button">More info</button>` : ''}
    </div>
  </article>`;
}
function renderDeck() {
  const deck = $('deck');
  deck.innerHTML = queue.slice(0, 3).map(cardHTML).reverse().join('');
  const top = deck.lastElementChild;
  if (top) bindDrag(top, queue[0]);
  renderEmpty();
  if (queue.length < 4 && !starved && !loadErr) fill();
}
function renderEmpty() {
  const none = !queue.length;
  $('deckEmpty').hidden = !none;
  $('retryBtn').hidden = !loadErr;
  $('deckEmptyMsg').textContent = loadErr || (loading ? 'Loading movies…' : 'No more movies here. Pick another list.');
}
function topCard() { return $('deck').lastElementChild; }

function bindDrag(el, m) {
  let sx = 0, sy = 0, dx = 0, dy = 0, t0 = 0, down = false;
  const st = {ok: el.querySelector('.stamp.ok'), bad: el.querySelector('.stamp.bad'), skip: el.querySelector('.stamp.skip')};
  const stamps = () => {
    st.ok.style.opacity = Math.min(1, Math.max(0, dx) / 110);
    st.bad.style.opacity = Math.min(1, Math.max(0, -dx) / 110);
    st.skip.style.opacity = dy < 0 && -dy > Math.abs(dx) ? Math.min(1, -dy / 130) : 0;
  };
  el.querySelector('.more')?.addEventListener('click', () => openSheet(m, 'deck'));
  el.addEventListener('pointerdown', e => {
    if (busy || e.target.closest('.more') || e.button > 0) return;
    down = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; t0 = performance.now();
    el.setPointerCapture(e.pointerId); el.classList.remove('anim');
  });
  el.addEventListener('pointermove', e => {
    if (!down) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    el.style.transform = `translate(${dx}px,${dy}px) rotate(${dx / 14}deg)`;
    stamps();
  });
  const up = () => {
    if (!down) return; down = false;
    const v = Math.abs(dx) / Math.max(1, performance.now() - t0);
    if (dx > 110 || (dx > 40 && v > .6)) return decide('approved');
    if (dx < -110 || (dx < -40 && v > .6)) return decide('trash');
    if (dy < -130 && -dy > Math.abs(dx)) return decide('skip');
    el.classList.add('anim'); el.style.transform = ''; dx = dy = 0; stamps();
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

function decide(v) {
  const el = topCard(), m = queue[0];
  if (busy || !el || !m) return;
  busy = true;
  closeSheet();
  const w = window.innerWidth;
  el.classList.add('anim');
  const s = el.querySelector(v === 'approved' ? '.stamp.ok' : v === 'trash' ? '.stamp.bad' : '.stamp.skip');
  if (s) s.style.opacity = 1;
  el.style.transform = v === 'approved' ? `translate(${w * 1.3}px,-40px) rotate(28deg)`
    : v === 'trash' ? `translate(${-w * 1.3}px,-40px) rotate(-28deg)` : 'translate(0,-130%)';
  const next = el.previousElementSibling;
  if (next) { next.classList.add('anim'); next.classList.remove('back1'); }
  setTimeout(() => {
    record(m, v);
    queue.shift();
    busy = false;
    renderDeck();
  }, 300);
}

function record(m, v) {
  const prev = S.votes[m.id]?.v || (S.skipped[m.id] ? 'skip' : null);
  if (v === 'skip') { S.skipped[m.id] = 1; delete S.votes[m.id]; }
  else { S.votes[m.id] = {v, t: Date.now(), m}; delete S.skipped[m.id]; }
  S.hist.push({m, prev}); if (S.hist.length > 40) S.hist.shift();
  save(); counts();
  toast(v === 'approved' ? 'Certified Bakkr Approved' : v === 'trash' ? 'Certified Trash' : 'Skipped');
}
function setVerdict(m, v) { // from search / lists, no undo history
  if (!v) delete S.votes[m.id]; else { S.votes[m.id] = {v, t: Date.now(), m}; delete S.skipped[m.id]; }
  save(); counts(); renderLists();
  toast(!v ? 'Verdict removed' : v === 'approved' ? 'Certified Bakkr Approved' : 'Certified Trash');
}
function undo() {
  if (busy) return;
  const h = S.hist.pop();
  if (!h) return toast('Nothing to undo');
  delete S.votes[h.m.id]; delete S.skipped[h.m.id];
  if (h.prev === 'skip') S.skipped[h.m.id] = 1;
  else if (h.prev) S.votes[h.m.id] = {v: h.prev, t: Date.now(), m: h.m};
  queue = queue.filter(x => x.id !== h.m.id); queue.unshift(h.m);
  save(); counts(); renderDeck(); show('swipe');
  toast('Undone: ' + h.m.title);
}

/* ---------- lists, search, sheet ---------- */
function counts() {
  const all = Object.values(S.votes);
  $('cOk').textContent = all.filter(x => x.v === 'approved').length;
  $('cBad').textContent = all.filter(x => x.v === 'trash').length;
}
function tile(x) {
  const m = x.m;
  return `<button class="tile" data-id="${esc(m.id)}">${m.thumb ? `<img src="${esc(m.thumb)}" alt="" loading="lazy">` : `<div class="ph">${esc(m.title)}</div>`}<span>${esc(m.title)}${m.year ? ' (' + esc(m.year) + ')' : ''}</span></button>`;
}
function renderLists() {
  const all = Object.values(S.votes).sort((a, b) => b.t - a.t);
  const ok = all.filter(x => x.v === 'approved'), bad = all.filter(x => x.v === 'trash');
  $('listOk').innerHTML = ok.map(tile).join('') || '<p class="empty">Nothing approved yet. Swipe right on a movie Bakkr loves.</p>';
  $('listBad').innerHTML = bad.map(tile).join('') || '<p class="empty">No trash yet. Swipe left on the stinkers.</p>';
}
for (const id of ['listOk', 'listBad']) $(id).addEventListener('click', e => {
  const b = e.target.closest('.tile'); if (!b) return;
  const x = S.votes[b.dataset.id]; if (x) openSheet(x.m, 'list');
});

let results = [];
function itemHTML(m) {
  const v = S.votes[m.id]?.v;
  return `<div class="item" data-id="${esc(m.id)}">
    ${m.thumb ? `<img src="${esc(m.thumb)}" alt="" loading="lazy">` : '<div class="ph"></div>'}
    <div><h3>${esc(m.title)}</h3>
      <div class="meta">${m.year ? `<span>${esc(m.year)}</span>` : ''}${m.rating ? `<span class="star">★ ${esc(m.rating)}</span>` : ''}${v ? `<span class="badge ${v === 'approved' ? 'ok' : 'bad'}">${v === 'approved' ? 'Bakkr approved' : 'Trash'}</span>` : ''}</div>
      <div class="row"><button class="btn badb" data-a="trash">Trash</button><button class="btn okb" data-a="approved">Approve</button><button class="btn" data-a="info">Info</button></div>
    </div></div>`;
}
const renderResults = () => $('results').innerHTML = results.map(itemHTML).join('');
$('searchForm').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('q').value.trim(); if (!q) return;
  $('results').innerHTML = '<p class="empty">Searching…</p>';
  try {
    results = mode() === 'tmdb' ? ((await tmdb('/search/movie', {query: q, include_adult: false})).results || []).map(fromTmdb) : await apple(q, 25);
    if (results.length) renderResults(); else $('results').innerHTML = '<p class="empty">No movies found.</p>';
  } catch (err) { $('results').innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
});
$('results').addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const m = results.find(x => x.id === b.closest('.item').dataset.id); if (!m) return;
  if (b.dataset.a === 'info') return openSheet(m, 'list');
  setVerdict(m, b.dataset.a); queue = queue.filter(x => x.id !== m.id); renderResults();
});

let sheetM = null, sheetCtx = '';
function openSheet(m, ctx) {
  sheetM = m; sheetCtx = ctx;
  const v = S.votes[m.id]?.v;
  $('sheetBody').innerHTML = `<div class="sheet-top">
      ${m.thumb ? `<img src="${esc(m.thumb)}" alt="">` : '<div class="ph"></div>'}
      <div><h2 id="sheetTitle">${esc(m.title)}</h2>
      <div class="meta">${m.year ? `<span>${esc(m.year)}</span>` : ''}${m.rating ? `<span class="star">★ ${esc(m.rating)}</span>` : ''}${m.genres ? `<span>${esc(m.genres)}</span>` : ''}</div>
      ${v ? `<p><span class="badge ${v === 'approved' ? 'ok' : 'bad'}">${v === 'approved' ? 'Certified Bakkr approved' : 'Certified trash'}</span></p>` : ''}</div>
    </div>
    ${m.overview ? `<p>${esc(m.overview)}</p>` : ''}
    <div class="row"><button class="btn badb" data-a="trash">Certified trash</button><button class="btn okb" data-a="approved">Bakkr approved</button>
    ${ctx === 'list' && v ? '<button class="btn" data-a="remove">Remove verdict</button>' : ''}</div>`;
  $('sheet').hidden = false;
  $('sheetClose').focus();
}
function closeSheet() { $('sheet').hidden = true; sheetM = null; }
$('sheetClose').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });
$('sheetBody').addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'); if (!b || !sheetM) return;
  const a = b.dataset.a, m = sheetM;
  if (sheetCtx === 'deck') return decide(a);
  setVerdict(m, a === 'remove' ? null : a);
  if (results.length) renderResults();
  closeSheet();
});

/* ---------- navigation ---------- */
function show(v) {
  for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== 'v-' + v;
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.v === v);
  if (v === 'approved' || v === 'trash') renderLists();
  if (v === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(b.dataset.v); });

$('btnOk').addEventListener('click', () => decide('approved'));
$('btnTrash').addEventListener('click', () => decide('trash'));
$('btnSkip').addEventListener('click', () => decide('skip'));
$('btnUndo').addEventListener('click', undo);
$('retryBtn').addEventListener('click', () => { loadErr = ''; starved = false; fill(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') return closeSheet();
  if ($('app').hidden || $('v-swipe').hidden || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowRight') decide('approved');
  else if (e.key === 'ArrowLeft') decide('trash');
  else if (e.key === 'ArrowUp') { e.preventDefault(); decide('skip'); }
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
});

function renderSources() {
  const list = mode() === 'tmdb' ? TMDB_SOURCES : APPLE_SOURCES;
  const cur = currentSource();
  $('source').innerHTML = list.map(s => `<option value="${s[0]}"${s[0] === cur ? ' selected' : ''}>${esc(s[1])}</option>`).join('');
}
$('source').addEventListener('change', e => { S.source = e.target.value; save(); queue = []; starved = false; loadErr = ''; renderDeck(); });

/* ---------- settings ---------- */
function renderSettings() {
  $('srcStatus').textContent = mode() === 'tmdb'
    ? (S.key ? 'Using TMDB with the key saved on this device.' : 'Using TMDB with the site\'s built-in key.')
    : 'No TMDB key yet: using Apple\'s free movie catalogue.';
  $('tmdbKey').value = '';
}
function resetDeck() { queue = []; starved = false; loadErr = ''; S.pages = {}; save(); renderSources(); renderDeck(); }
$('saveKey').addEventListener('click', async () => {
  const k = $('tmdbKey').value.trim(); if (!k) return toast('Paste a key first');
  try { await tmdb('/movie/popular', {page: 1}, k); }
  catch (e) { return toast(e.message.includes('rejected') ? 'TMDB rejected that key' : 'Could not reach TMDB'); }
  S.key = k; resetDeck(); renderSettings(); toast('TMDB connected');
});
$('clearKey').addEventListener('click', () => { S.key = ''; resetDeck(); renderSettings(); toast('Key removed'); });
$('copyList').addEventListener('click', async () => {
  const all = Object.values(S.votes).sort((a, b) => b.t - a.t);
  const line = x => '• ' + x.m.title + (x.m.year ? ` (${x.m.year})` : '');
  const ok = all.filter(x => x.v === 'approved'), bad = all.filter(x => x.v === 'trash');
  const text = `BakkrTomatoes verdicts\n\nCERTIFIED BAKKR APPROVED (${ok.length})\n${ok.map(line).join('\n') || '—'}\n\nCERTIFIED TRASH (${bad.length})\n${bad.map(line).join('\n') || '—'}\n`;
  toast(await copy(text) ? 'Verdict list copied' : 'Copy failed');
});
$('copyBackup').addEventListener('click', async () => {
  toast(await copy(JSON.stringify({bakkr: 1, votes: S.votes, skipped: S.skipped})) ? 'Backup copied' : 'Copy failed');
});
$('showRestore').addEventListener('click', () => { $('restoreBox').hidden = !$('restoreBox').hidden; });
$('doRestore').addEventListener('click', () => {
  try {
    const d = JSON.parse($('restoreText').value);
    if (!d || typeof d.votes !== 'object') throw 0;
    Object.assign(S.votes, d.votes); Object.assign(S.skipped, d.skipped || {});
    save(); counts(); $('restoreText').value = ''; $('restoreBox').hidden = true;
    queue = queue.filter(m => !S.votes[m.id]); renderDeck();
    toast('Backup restored');
  } catch (e) { toast('That backup could not be read'); }
});
$('logout').addEventListener('click', () => { S.loggedIn = false; save(); showLogin(); });
$('changePin').addEventListener('click', () => { S.pinHash = null; S.loggedIn = false; save(); showLogin(); });

/* ---------- login ---------- */
function showLogin() {
  const create = !S.pinHash;
  $('app').hidden = true; $('login').hidden = false;
  $('pinLabel').textContent = create ? 'Create a PIN (4–8 digits)' : 'PIN';
  $('pin2').hidden = !create; $('pin2').required = create;
  $('loginBtn').textContent = create ? 'Create PIN & enter' : 'Log in';
  $('loginHint').textContent = create ? 'Only Bakkr gets to judge. Pick a PIN to lock the scorecard on this phone.' : 'Welcome back, critic.';
  $('pin').value = $('pin2').value = ''; $('loginMsg').textContent = '';
  setTimeout(() => $('pin').focus(), 50);
}
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const p = $('pin').value.trim();
  if (!/^\d{4,8}$/.test(p)) return $('loginMsg').textContent = 'Use 4 to 8 digits.';
  if (!S.pinHash) {
    if (p !== $('pin2').value.trim()) return $('loginMsg').textContent = 'The PINs don\'t match.';
    S.pinHash = await hash(p);
  } else if (await hash(p) !== S.pinHash) {
    $('pin').value = ''; return $('loginMsg').textContent = 'Wrong PIN. Bakkr only.';
  }
  S.loggedIn = true; save(); enter();
});

function enter() {
  $('login').hidden = true; $('app').hidden = false;
  counts(); renderSources(); show('swipe'); renderDeck();
}

if (S.loggedIn && S.pinHash) enter(); else showLogin();
})();
