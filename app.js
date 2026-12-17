/* BakkrTomatoes
   Public: everyone sees Bakkr's verdicts, read from ratings.json in the repo.
   Admin: Bakkr logs in; his password decrypts secret.json (a GitHub key + TMDB key),
   which lets him swipe and save verdicts back to ratings.json. */
(() => {
'use strict';

const $ = id => document.getElementById(id);
const C = window.BAKKR_CONFIG || {};
const IMG = 'https://image.tmdb.org/t/p/';
const SESSION = 'bakkr.session', PENDING = 'bakkr.pending', PREFS = 'bakkr.prefs';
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

/* ---------- storage ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

let D = {votes: {}, skipped: {}};          // what the world sees
let session = load(SESSION, null);         // {gh, tmdb} on Bakkr's device only
let pending = load(PENDING, {});           // unsaved changes: id -> {v, t, m}
let prefs = load(PREFS, {source: '', pages: {}});
const admin = () => !!session?.gh;
const tmdbKey = () => (session?.tmdb || '').trim();
const mode = () => tmdbKey() ? 'tmdb' : 'apple';

let queue = [], busy = false, loading = false, loadErr = '', starved = false, hist = [];

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 1800);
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
const slim = m => ({id: m.id, title: m.title, year: m.year, poster: m.poster, thumb: m.thumb,
  overview: (m.overview || '').slice(0, 400), rating: m.rating, genres: m.genres});

/* ---------- ratings data (public read, admin write) ---------- */
const clean = d => ({votes: (d && typeof d.votes === 'object' && d.votes) || {}, skipped: (d && typeof d.skipped === 'object' && d.skipped) || {}});
function applyPending(d) {
  for (const [id, p] of Object.entries(pending)) {
    delete d.votes[id]; delete d.skipped[id];
    if (p.v === 'skip') d.skipped[id] = 1;
    else if (p.v) d.votes[id] = {v: p.v, t: p.t, m: p.m};
  }
  return d;
}
async function loadPublic() {
  const urls = [`https://raw.githubusercontent.com/${C.owner}/${C.repo}/${C.branch}/ratings.json?t=${Date.now()}`, `ratings.json?t=${Date.now()}`];
  for (const u of urls) {
    try { const r = await fetch(u, {cache: 'no-store'}); if (r.ok) return clean(await r.json()); } catch (e) {}
  }
  throw new Error('Could not load ratings');
}
const gh = (path, opt = {}) => fetch(`https://api.github.com/repos/${C.owner}/${C.repo}${path}`, {
  ...opt, cache: 'no-store', headers: {Authorization: 'Bearer ' + session.gh, Accept: 'application/vnd.github+json', ...(opt.headers || {})}});
async function loadRemote() { // authoritative copy + sha, for Bakkr
  const path = '/contents/ratings.json?ref=' + encodeURIComponent(C.branch);
  const r = await gh(path);
  if (r.status === 404) return {data: clean(), sha: undefined};
  if (r.status === 401) throw Object.assign(new Error('GitHub key expired or revoked'), {auth: true});
  if (!r.ok) throw new Error('GitHub error ' + r.status);
  const j = await r.json();
  let text = j.content ? BakkrCrypto.dec.decode(BakkrCrypto.unb64(j.content)) : '';
  if (!text) text = await (await gh(path, {headers: {Accept: 'application/vnd.github.raw+json'}})).text();
  return {data: clean(JSON.parse(text || '{}')), sha: j.sha};
}

let syncing = false, syncTimer, syncState = 'saved', lastErr = '';
function setSync(s, err = '') {
  syncState = s; lastErr = err;
  const el = $('syncState');
  el.hidden = !admin();
  el.textContent = s === 'saving' ? 'Saving…' : s === 'waiting' ? 'Unsaved' : s === 'error' ? 'Not saved' : 'Saved';
  if ($('syncInfo')) $('syncInfo').textContent = s === 'error' ? 'Last save failed: ' + err + '. It will retry.'
    : Object.keys(pending).length ? Object.keys(pending).length + ' change(s) waiting to save.' : 'Everything is saved. The public page shows changes within a few minutes.';
}
function scheduleSync(ms = 6000) {
  setSync('waiting');
  clearTimeout(syncTimer); syncTimer = setTimeout(sync, ms);
}
async function sync() {
  if (!admin() || syncing) return;
  if (!Object.keys(pending).length) return setSync('saved');
  syncing = true; setSync('saving');
  const sent = {...pending};
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const {data, sha} = await loadRemote();
      applyPending(data);
      const n = Object.keys(sent).length;
      const body = JSON.stringify({updated: new Date().toISOString(), votes: data.votes, skipped: data.skipped}, null, 1) + '\n';
      const r = await gh('/contents/ratings.json', {method: 'PUT', body: JSON.stringify({
        message: `Bakkr judged ${n} movie${n === 1 ? '' : 's'}`, branch: C.branch, sha,
        content: BakkrCrypto.b64(BakkrCrypto.enc.encode(body))})});
      if (r.status === 409 || r.status === 422) continue; // someone else wrote; refetch and retry
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('GitHub refused the save (key expired or lacks write access)'), {auth: true});
      if (!r.ok) throw new Error('GitHub error ' + r.status);
      for (const [id, p] of Object.entries(sent)) if (pending[id] === p || (pending[id] && pending[id].t === p.t)) delete pending[id];
      store(PENDING, pending);
      D = applyPending(data);
      syncing = false;
      if (Object.keys(pending).length) return scheduleSync(2000);
      return setSync('saved');
    }
    throw new Error('the file kept changing');
  } catch (e) {
    syncing = false;
    setSync('error', e.message || 'network error');
    clearTimeout(syncTimer); syncTimer = setTimeout(sync, 30000);
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { clearTimeout(syncTimer); sync(); } });

function change(m, v) {
  const sm = slim(m);
  pending[m.id] = {v, t: Date.now(), m: sm};
  store(PENDING, pending);
  delete D.votes[m.id]; delete D.skipped[m.id];
  if (v === 'skip') D.skipped[m.id] = 1; else if (v) D.votes[m.id] = {v, t: Date.now(), m: sm};
  counts(); scheduleSync();
}

/* ---------- movie sources ---------- */
async function tmdb(path, params = {}) {
  const k = tmdbKey(), u = new URL('https://api.themoviedb.org/3' + path), h = {accept: 'application/json'};
  if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k; else u.searchParams.set('api_key', k);
  u.searchParams.set('language', 'en-US');
  for (const [a, b] of Object.entries(params)) u.searchParams.set(a, b);
  const r = await fetch(u, {headers: h});
  if (r.status === 401) throw new Error('TMDB rejected the key.');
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
function currentSource() {
  const list = mode() === 'tmdb' ? TMDB_SOURCES : APPLE_SOURCES;
  if (!list.some(x => x[0] === prefs.source)) prefs.source = list[0][0];
  return prefs.source;
}
async function fetchBatch() {
  const src = currentSource(), pk = mode() + ':' + src;
  const pg = (prefs.pages[pk] || 0) + 1;
  prefs.pages[pk] = pg; store(PREFS, prefs);
  if (mode() === 'tmdb') {
    const s = TMDB_SOURCES.find(x => x[0] === src) || TMDB_SOURCES[0];
    const params = {page: pg};
    if (s[3]) Object.assign(params, {with_genres: s[3], sort_by: 'popularity.desc', 'vote_count.gte': 150});
    const d = await tmdb(s[2], params);
    if (pg >= Math.min(d.total_pages || 1, 500)) prefs.pages[pk] = 0;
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
      const fresh = (await fetchBatch()).filter(m => !D.votes[m.id] && !D.skipped[m.id] && !have.has(m.id));
      const wasEmpty = !queue.length;
      queue.push(...fresh); added += fresh.length;
      if (wasEmpty && queue.length) renderDeck();
    }
  } catch (e) { loadErr = e.message || 'Could not reach the movie database.'; }
  if (!added) starved = true;
  if (!queue.length && !loadErr) loadErr = 'No new movies in this list right now. Try another list.';
  loading = false;
  renderDeck();
}

/* ---------- deck ---------- */
const metaHTML = m => `${m.year ? `<span>${esc(m.year)}</span>` : ''}${m.rating ? `<span class="star">★ ${esc(m.rating)}</span>` : ''}${m.genres ? `<span>${esc(m.genres)}</span>` : ''}`;
function cardHTML(m, i) {
  return `<article class="card${i ? ' back' + i : ''}" data-id="${esc(m.id)}">
    ${m.poster ? `<img class="poster" src="${esc(m.poster)}" alt="" draggable="false">` : `<div class="noposter">${esc(m.title)}</div>`}
    <div class="stamp ok">Certified<small>Bakkr approved</small></div>
    <div class="stamp bad">Certified<small>Trash</small></div>
    <div class="stamp skip">Not seen</div>
    <div class="info">
      <h2>${esc(m.title)}</h2>
      <div class="meta">${metaHTML(m)}</div>
      ${m.overview ? `<p class="ov">${esc(m.overview)}</p><button class="more" type="button">More info</button>` : ''}
    </div>
  </article>`;
}
function renderDeck() {
  if (!admin()) return;
  const deck = $('deck');
  deck.innerHTML = queue.slice(0, 3).map(cardHTML).reverse().join('');
  const top = deck.lastElementChild;
  if (top) bindDrag(top, queue[0]);
  renderEmpty();
  if (queue.length < 4 && !starved && !loadErr) fill();
}
function renderEmpty() {
  $('deckEmpty').hidden = !!queue.length;
  $('retryBtn').hidden = !loadErr;
  $('deckEmptyMsg').textContent = loadErr || (loading ? 'Loading movies…' : 'No more movies here. Pick another list.');
}
const topCard = () => $('deck').lastElementChild;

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
  busy = true; closeSheet();
  const w = window.innerWidth;
  el.classList.add('anim');
  const s = el.querySelector(v === 'approved' ? '.stamp.ok' : v === 'trash' ? '.stamp.bad' : '.stamp.skip');
  if (s) s.style.opacity = 1;
  el.style.transform = v === 'approved' ? `translate(${w * 1.3}px,-40px) rotate(28deg)`
    : v === 'trash' ? `translate(${-w * 1.3}px,-40px) rotate(-28deg)` : 'translate(0,-130%)';
  const next = el.previousElementSibling;
  if (next) { next.classList.add('anim'); next.classList.remove('back1'); }
  setTimeout(() => {
    const prev = D.votes[m.id]?.v || (D.skipped[m.id] ? 'skip' : null);
    hist.push({m, prev}); if (hist.length > 40) hist.shift();
    change(m, v);
    toast(v === 'approved' ? 'Certified Bakkr Approved' : v === 'trash' ? 'Certified Trash' : 'Skipped');
    queue.shift(); busy = false; renderDeck();
  }, 300);
}
function undo() {
  if (busy) return;
  const h = hist.pop();
  if (!h) return toast('Nothing to undo');
  change(h.m, h.prev);
  queue = queue.filter(x => x.id !== h.m.id); queue.unshift(h.m);
  renderDeck(); show('swipe');
  toast('Undone: ' + h.m.title);
}
function setVerdict(m, v) {
  change(m, v); renderLists();
  queue = queue.filter(x => x.id !== m.id);
  toast(!v ? 'Verdict removed' : v === 'approved' ? 'Certified Bakkr Approved' : 'Certified Trash');
}

/* ---------- lists ---------- */
function counts() {
  const all = Object.values(D.votes);
  const ok = all.filter(x => x.v === 'approved').length, bad = all.filter(x => x.v === 'trash').length;
  $('cOk').textContent = ok; $('cBad').textContent = bad;
  $('cPct').textContent = ok + bad ? Math.round(100 * ok / (ok + bad)) + '%' : '–';
  $('barOk').style.width = ok + bad ? (100 * ok / (ok + bad)) + '%' : '50%';
  $('heroTitle').textContent = ok + bad ? 'Bakkr has spoken.' : 'Bakkr is warming up.';
}
const tile = x => {
  const m = x.m || {};
  return `<button class="tile" data-id="${esc(m.id)}">${m.thumb ? `<img src="${esc(m.thumb)}" alt="" loading="lazy">` : `<div class="ph">${esc(m.title)}</div>`}<span>${esc(m.title)}${m.year ? ' (' + esc(m.year) + ')' : ''}</span></button>`;
};
function renderLists() {
  const f = id => (document.querySelector(`.filter[data-for=${id}]`)?.value || '').trim().toLowerCase();
  const all = Object.values(D.votes).filter(x => x && x.m).sort((a, b) => b.t - a.t);
  const pick = (v, id) => all.filter(x => x.v === v && (!f(id) || (x.m.title || '').toLowerCase().includes(f(id))));
  const ok = pick('approved', 'listOk'), bad = pick('trash', 'listBad');
  $('listOk').innerHTML = ok.map(tile).join('') || `<p class="empty">${f('listOk') ? 'No match.' : 'Nothing approved yet.'}</p>`;
  $('listBad').innerHTML = bad.map(tile).join('') || `<p class="empty">${f('listBad') ? 'No match.' : 'No trash yet.'}</p>`;
}
for (const i of document.querySelectorAll('.filter')) i.addEventListener('input', renderLists);
for (const id of ['listOk', 'listBad']) $(id).addEventListener('click', e => {
  const b = e.target.closest('.tile'); if (!b) return;
  const x = D.votes[b.dataset.id]; if (x) openSheet(x.m, 'list');
});

/* ---------- search ---------- */
let results = [];
function itemHTML(m) {
  const v = D.votes[m.id]?.v;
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
  setVerdict(m, b.dataset.a); renderResults();
});

/* ---------- detail sheet ---------- */
let sheetM = null, sheetCtx = '';
function openSheet(m, ctx) {
  sheetM = m; sheetCtx = ctx;
  const v = D.votes[m.id]?.v;
  $('sheetBody').innerHTML = `<div class="sheet-top">
      ${m.thumb ? `<img src="${esc(m.thumb)}" alt="">` : '<div class="ph"></div>'}
      <div><h2 id="sheetTitle">${esc(m.title)}</h2>
      <div class="meta">${metaHTML(m)}</div>
      ${v ? `<p><span class="badge ${v === 'approved' ? 'ok' : 'bad'}">${v === 'approved' ? 'Certified Bakkr approved' : 'Certified trash'}</span></p>` : ''}</div>
    </div>
    ${m.overview ? `<p>${esc(m.overview)}</p>` : ''}
    ${admin() ? `<div class="row"><button class="btn badb" data-a="trash">Certified trash</button><button class="btn okb" data-a="approved">Bakkr approved</button>
    ${ctx === 'list' && v ? '<button class="btn" data-a="remove">Remove verdict</button>' : ''}</div>` : ''}`;
  $('sheet').hidden = false;
  $('sheetClose').focus();
}
function closeSheet() { $('sheet').hidden = true; sheetM = null; }
$('sheetClose').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });
$('sheetBody').addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'); if (!b || !sheetM || !admin()) return;
  const a = b.dataset.a;
  if (sheetCtx === 'deck') return decide(a);
  setVerdict(sheetM, a === 'remove' ? null : a);
  if (results.length) renderResults();
  closeSheet();
});

/* ---------- navigation ---------- */
function show(v) {
  if (!admin() && !['approved', 'trash'].includes(v)) v = 'approved';
  document.body.dataset.view = v;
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
  if (e.key === 'Escape') { closeSheet(); $('login').hidden = true; return; }
  if (!admin() || $('v-swipe').hidden || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowRight') decide('approved');
  else if (e.key === 'ArrowLeft') decide('trash');
  else if (e.key === 'ArrowUp') { e.preventDefault(); decide('skip'); }
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
});
function renderSources() {
  const list = mode() === 'tmdb' ? TMDB_SOURCES : APPLE_SOURCES, cur = currentSource();
  $('source').innerHTML = list.map(s => `<option value="${s[0]}"${s[0] === cur ? ' selected' : ''}>${esc(s[1])}</option>`).join('');
}
$('source').addEventListener('change', e => { prefs.source = e.target.value; store(PREFS, prefs); queue = []; starved = false; loadErr = ''; renderDeck(); });

function renderSettings() {
  $('srcStatus').textContent = mode() === 'tmdb' ? 'Connected to TMDB.' : 'No TMDB key in the login, so movies come from Apple\'s free catalogue. Re-run setup.html with a TMDB key to switch.';
  setSync(syncState, lastErr);
}
$('syncNow').addEventListener('click', () => { clearTimeout(syncTimer); sync(); });
for (const b of document.querySelectorAll('.copyList')) b.addEventListener('click', async () => {
  const all = Object.values(D.votes).filter(x => x.m).sort((a, b) => b.t - a.t);
  const line = x => '• ' + x.m.title + (x.m.year ? ` (${x.m.year})` : '');
  const ok = all.filter(x => x.v === 'approved'), bad = all.filter(x => x.v === 'trash');
  const text = `BakkrTomatoes verdicts\n\nCERTIFIED BAKKR APPROVED (${ok.length})\n${ok.map(line).join('\n') || '—'}\n\nCERTIFIED TRASH (${bad.length})\n${bad.map(line).join('\n') || '—'}\n\n${location.href.split('#')[0]}`;
  toast(await copy(text) ? 'Verdict list copied' : 'Copy failed');
});

/* ---------- login ---------- */
$('loginOpen').addEventListener('click', () => {
  $('login').hidden = false; $('loginMsg').textContent = ''; $('pass').value = '';
  setTimeout(() => $('user').focus(), 50);
});
$('loginClose').addEventListener('click', () => $('login').hidden = true);
$('login').addEventListener('click', e => { if (e.target === $('login')) $('login').hidden = true; });
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const user = $('user').value.trim(), pass = $('pass').value;
  const msg = $('loginMsg'), btn = $('loginBtn');
  msg.textContent = ''; btn.disabled = true; btn.textContent = 'Checking…';
  try {
    if (!window.crypto?.subtle) throw new Error('This browser can\'t log in here (needs https).');
    const r = await fetch('secret.json?t=' + Date.now(), {cache: 'no-store'});
    if (!r.ok) throw new Error('Login isn\'t set up yet. Run setup.html first.');
    const box = await r.json();
    let keys;
    try { keys = await BakkrCrypto.open(box, user, pass); }
    catch (_) { throw new Error('Wrong username or password. Bakkr only.'); }
    session = {gh: keys.gh, tmdb: keys.tmdb || ''};
    store(SESSION, session);
    $('login').hidden = true; $('pass').value = '';
    await enterAdmin();
    toast('Welcome back, Bakkr');
  } catch (err) { msg.textContent = err.message; }
  btn.disabled = false; btn.textContent = 'Log in';
});
$('logout').addEventListener('click', async () => {
  clearTimeout(syncTimer); await sync();
  if (Object.keys(pending).length) return toast('Some changes aren\'t saved yet. Try "Save now" first.');
  session = null; store(SESSION, null); hist = []; queue = [];
  setMode(); show('approved'); toast('Logged out');
});

function setMode() {
  document.body.classList.toggle('admin', admin());
  document.body.classList.toggle('public', !admin());
  $('loginOpen').hidden = admin();
  $('syncState').hidden = !admin();
}
async function enterAdmin() {
  setMode();
  try { const {data} = await loadRemote(); D = applyPending(data); }
  catch (e) { if (e.auth) toast('GitHub key no longer works. Re-run setup.'); }
  counts(); renderSources(); queue = []; starved = false; loadErr = '';
  show('swipe'); renderDeck();
  if (Object.keys(pending).length) scheduleSync(1000); else setSync('saved');
}

async function boot() {
  setMode(); show('approved');
  try { D = applyPending(await loadPublic()); } catch (e) { $('listOk').innerHTML = '<p class="empty">Couldn\'t load the ratings. Try again in a moment.</p>'; }
  counts(); renderLists();
  if (admin()) await enterAdmin();
}
boot();
})();
