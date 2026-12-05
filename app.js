/* Lost & Found Board - vanilla ES6, localStorage persistence, no build step. */
(() => {
  'use strict';

  /* ---------- Configuration ---------- */
  const STORE_KEY = 'lostfound.board.v1';
  const CATEGORIES = [
    'Bottles & Lunchboxes', 'ID Cards & Wallets', 'Electronics & Calculators',
    'Keys', 'Books & Stationery', 'Clothing & Accessories', 'Other'
  ];
  const STOP_WORDS = new Set(('a an the and or of to in on at is it my i with for was this that has have had from by be ' +
    'are as near small big old new one some very left right inside outside').split(' '));

  /* Simple outline icons used when no photo is uploaded (24x24 viewBox) */
  const ICON_PATHS = {
    'Bottles & Lunchboxes': '<path d="M10 2h4v3l1.5 2.5V20a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V7.5L10 5z"/><path d="M8.5 11h7"/>',
    'ID Cards & Wallets': '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M14 10h4M14 14h4M6 16c.5-1.5 5.5-1.5 6 0"/>',
    'Electronics & Calculators': '<rect x="5" y="2" width="14" height="20" rx="2"/><rect x="8" y="5" width="8" height="4"/><path d="M8 13h2M14 13h2M8 17h2M14 17h2"/>',
    'Keys': '<circle cx="7.5" cy="15.5" r="4"/><path d="M10.5 12.5L20 3M16 7l3 3M13.5 9.5l2 2"/>',
    'Books & Stationery': '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5M8 7h7"/>',
    'Clothing & Accessories': '<path d="M8 3L3 6.5l2.5 3L8 8.5V21h8V8.5l2.5 1 2.5-3L16 3a4 4 0 0 1-8 0z"/>',
    'Other': '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/>'
  };
  const icon = cat => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[cat] || ICON_PATHS.Other}</svg>`;

  /* ---------- Helpers ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fmt = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); };
  const localInput = (hoursAgo = 0) => {
    const d = new Date(Date.now() - hoursAgo * 36e5);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  };

  const DAY = 864e5;
  const NO_REPLY_HOURS = 24;
  const stale = i => !i.returned && i.status === 'lost' && Date.now() - new Date(i.datetime) > 60 * DAY;
  const hasContact = t => /[\w.+-]+@[\w-]+\.\w+|\+?\d[\d\s-]{8,}\d/.test(t);

  function cleanMap(v) {
    v = (v || '').trim(); if (!v) return '';
    try {
      const u = new URL(v), h = u.hostname.replace(/^www\./, '');
      const ok = u.protocol === 'https:' && (h === 'maps.app.goo.gl' || (h === 'goo.gl' && u.pathname.startsWith('/maps')) ||
        (/^google\.[a-z.]+$/.test(h) && u.pathname.startsWith('/maps')) || /^maps\.google\.[a-z.]+$/.test(h));
      return ok ? u.href : null;
    } catch (e) { return null; }
  }
  const MAP_FIELD = (id, val) => `<div class="field"><label for="${id}">Google Maps location (optional)</label>
        <input id="${id}" name="mapUrl" type="url" maxlength="300" placeholder="Paste a Google Maps link" value="${esc(val || '')}">
        <button class="btn small" data-act="geo" type="button">Use my current location</button>
        <small>In Google Maps, choose Share, then Copy link. Only google.com/maps links are accepted.</small></div>`;
  function useMyLocation() {
    const input = $('input[name=mapUrl]'); if (!input) return;
    if (!navigator.geolocation) { toast('This browser cannot share your location.', true); return; }
    navigator.geolocation.getCurrentPosition(
      p => { input.value = `https://www.google.com/maps/search/?api=1&query=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}`; toast('Current location added.'); },
      () => toast('Location permission was denied or unavailable.', true), { timeout: 10000 });
  }
  async function sha(p) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('lfb:' + p));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  async function checkPin(it, pin) { return it.pinHash ? (await sha(pin)) === it.pinHash : pin === it.pin; }

  /* ---------- Sample items (semi-realistic) ---------- */
  // Each item has a location string of the form "Place, City, State, Country"
  // so users can search at any level of specificity.
  function makeSampleItems() {
    const ago = h => new Date(Date.now() - h * 36e5).toISOString().slice(0, 16);
    const agoMs = h => Date.now() - h * 36e5;
    return [
      {
        id: uid(), status: 'lost', name: 'Black Casio scientific calculator',
        category: 'Electronics & Calculators',
        location: 'Maths classroom, Block B, Delhi Public School, New Delhi, Delhi, India',
        datetime: ago(26), desc: 'Black fx-991ES Plus. Has a small scratch on the back cover and a blue sticker on the case.',
        alias: 'R.S.', pinHash: null, pin: '1234', map: '', question: 'What sticker is on the case?',
        photo: '', returned: false, claims: [], created: agoMs(26)
      },
      {
        id: uid(), status: 'found', name: 'Blue Nalgene water bottle',
        category: 'Bottles & Lunchboxes',
        location: 'Cafeteria, Woodstock School, Mussoorie, Uttarakhand, India',
        datetime: ago(10), desc: 'Wide-mouth 32 oz Nalgene, sky blue. National Parks sticker on the side, lid is orange.',
        alias: 'Priya T.', pinHash: null, pin: '5678', map: '', question: '',
        photo: '', returned: false, claims: [], created: agoMs(10)
      },
      {
        id: uid(), status: 'lost', name: 'Brown leather wallet',
        category: 'ID Cards & Wallets',
        location: 'Near Bus Stop 7, Sector 15, Noida, Uttar Pradesh, India',
        datetime: ago(48), desc: 'Slim dark-brown bifold, no brand markings. Had a library card and a metro card inside.',
        alias: 'Arjun M.', pinHash: null, pin: '2345', map: '', question: 'What cards were in it?',
        photo: '', returned: false, claims: [], created: agoMs(48)
      },
      {
        id: uid(), status: 'found', name: 'Set of keys — 3 keys on a red lanyard',
        category: 'Keys',
        location: 'Main gate, Presidency University, Kolkata, West Bengal, India',
        datetime: ago(5), desc: 'Three keys on a red nylon lanyard with a small metal tag. Handed in at the security desk.',
        alias: 'Guard-NK', pinHash: null, pin: '3456', map: '', question: '',
        photo: '', returned: false, office: true, claims: [], created: agoMs(5)
      },
      {
        id: uid(), status: 'lost', name: 'Grey hoodie — Uniqlo, size M',
        category: 'Clothing & Accessories',
        location: 'Playground, St. Columba\'s School, New Delhi, Delhi, India',
        datetime: ago(72), desc: 'Plain grey Uniqlo zip-up hoodie, size M. Name "Kabir" written on the inner collar tag in black marker.',
        alias: 'K.V.', pinHash: null, pin: '4567', map: '', question: 'What name is on the collar tag?',
        photo: '', returned: false, claims: [], created: agoMs(72)
      },
      {
        id: uid(), status: 'found', name: 'Prescription glasses — black frame',
        category: 'Other',
        location: 'Library reading room, IIT Bombay, Powai, Mumbai, Maharashtra, India',
        datetime: ago(8), desc: 'Black rectangular frame, round lenses. Left at a table in the quiet section. No case with them.',
        alias: 'Lib-staff', pinHash: null, pin: '6789', map: '', question: '',
        photo: '', returned: false, office: true, claims: [], created: agoMs(8)
      },
      {
        id: uid(), status: 'lost', name: 'JBL earbuds in white case',
        category: 'Electronics & Calculators',
        location: 'Auditorium, Bishop Cotton School, Shimla, Himachal Pradesh, India',
        datetime: ago(14), desc: 'JBL Tune 230NC. White charging case with a small dent on the lid. The right earbud has a blue dot drawn on it.',
        alias: 'Dev P.', pinHash: null, pin: '7890', map: '', question: 'What mark is on the right earbud?',
        photo: '', returned: false, claims: [], created: agoMs(14)
      },
      {
        id: uid(), status: 'found', name: 'Green tiffin box with blue clip',
        category: 'Bottles & Lunchboxes',
        location: 'Class 9A, Delhi Public School, R.K. Puram, New Delhi, Delhi, India',
        datetime: ago(3), desc: 'Two-tier steel tiffin with a green outer cover and blue side clips. No name label.',
        alias: 'Class monitor', pinHash: null, pin: '8901', map: '', question: '',
        photo: '', returned: false, claims: [], created: agoMs(3)
      },
      {
        id: uid(), status: 'lost', name: 'Physics textbook — NCERT Class 12',
        category: 'Books & Stationery',
        location: 'Bus route 14, boarding near Lajpat Nagar, New Delhi, Delhi, India',
        datetime: ago(20), desc: 'NCERT Physics Part I, Class 12. Name "Meera Nair" on the first page. Has sticky-note tabs throughout.',
        alias: 'Meera N.', pinHash: null, pin: '9012', map: '', question: 'What name is on the first page?',
        photo: '', returned: false, claims: [], created: agoMs(20)
      },
      {
        id: uid(), status: 'lost', name: 'Student ID card',
        category: 'ID Cards & Wallets',
        location: 'Canteen queue, Fergusson College, Pune, Maharashtra, India',
        datetime: ago(36), desc: 'Fergusson College ID card. Photo visible on front, roll number on the back. Laminated with a small tear on the corner.',
        alias: 'S.K.', pinHash: null, pin: '0123', map: '', question: 'What is the roll number?',
        photo: '', returned: false, claims: [], created: agoMs(36)
      },
      /* A couple of returned items with thank-you notes to populate the home page wall */
      {
        id: uid(), status: 'found', name: 'Red water bottle',
        category: 'Bottles & Lunchboxes',
        location: 'Sports field, Modern School, Barakhamba Road, New Delhi, Delhi, India',
        datetime: ago(200), desc: 'Red Milton steel bottle with a dent near the base.',
        alias: 'Ananya R.', pinHash: null, pin: '1111', map: '', question: '',
        photo: '', returned: true, returnedAt: agoMs(170),
        thankNote: 'Got it back the same day. Honestly did not expect that. Thank you so much!',
        claims: [], created: agoMs(200)
      },
      {
        id: uid(), status: 'lost', name: 'Calculator — Casio fx-100MS',
        category: 'Electronics & Calculators',
        location: 'Exam hall, St. Xavier\'s College, Mumbai, Maharashtra, India',
        datetime: ago(300), desc: 'White Casio fx-100MS. Name scratched on the back.',
        alias: 'Tanvir H.', pinHash: null, pin: '2222', map: '', question: '',
        photo: '', returned: true, returnedAt: agoMs(290),
        thankNote: 'Someone handed it in at the office the next morning. This board actually works.',
        claims: [], created: agoMs(300)
      },
      {
        id: uid(), status: 'lost', name: 'Black backpack — Wildcraft',
        category: 'Clothing & Accessories',
        location: 'Parking area, Manipal Institute of Technology, Manipal, Karnataka, India',
        datetime: ago(400), desc: 'Black Wildcraft 30L bag. Laptop sleeve inside. Yellow keychain on the main zipper.',
        alias: 'R.P.', pinHash: null, pin: '3333', map: '', question: '',
        photo: '', returned: true, returnedAt: agoMs(380),
        thankNote: 'Laptop and everything still inside. Whoever handed this in — you saved my semester.',
        claims: [], created: agoMs(400)
      }
    ];
  }

  /* ---------- Data layer ---------- */
  function seed() { return []; }

  let items = load();
  function load() {
    try { const d = JSON.parse(localStorage.getItem(STORE_KEY)); if (Array.isArray(d)) return d; } catch (e) { /* fall through */ }
    const s = seed(); persist(s); return s;
  }
  function persist(list = items) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); return true; }
    catch (e) { toast('Browser storage is full. Remove the photo and try again.', true); return false; }
  }
  const byId = id => items.find(i => i.id === id);

  function loadExamples() {
    const samples = makeSampleItems();
    const have = new Set(items.map(i => i.name + i.location));
    const fresh = samples.filter(s => !have.has(s.name + s.location));
    if (!fresh.length) { toast('Example items are already on the board.'); return; }
    items = [...fresh, ...items];
    if (persist()) { state.tab = 'all'; render(); toast(`Loaded ${fresh.length} example items.`); }
  }

  /* ---------- Location index ---------- */
  // Builds a deduplicated sorted list of unique location tokens for the dropdown.
  function locationTokens() {
    const all = new Set();
    items.filter(i => !stale(i)).forEach(i => {
      (i.location || '').split(',').forEach(part => {
        const p = part.trim();
        if (p.length > 1) all.add(p);
      });
    });
    return [...all].sort((a, b) => a.localeCompare(b));
  }

  function buildLocationFilter() {
    const sel = $('#locationFilter'); if (!sel) return;
    const tokens = locationTokens();
    sel.innerHTML = '<option value="">All locations</option>' +
      tokens.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    sel.value = state.loc || '';
  }

  /* ---------- Smart match ---------- */
  const SYN = { flask: 'bottle', tumbler: 'bottle', thermos: 'bottle', calc: 'calculator', calculater: 'calculator', cellphone: 'phone',
    mobile: 'phone', earphone: 'earbud', earpod: 'earbud', airpod: 'earbud', jacket: 'hoodie', sweatshirt: 'hoodie', sweater: 'hoodie',
    tiffin: 'lunchbox', notebook: 'book', copy: 'book', keychain: 'keys', key: 'keys' };
  const norm = w => { w = SYN[w] || w; if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1); return SYN[w] || w; };
  const near = (a, b) => {
    if (a === b) return true;
    if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    const x = a.slice(i), y = b.slice(i);
    return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1);
  };
  function tokens(it) {
    return new Set(`${it.name} ${it.desc}`.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter(w => w.length > 2 && !STOP_WORDS.has(w)).map(norm));
  }
  function scored(it) {
    const t = tokens(it);
    return items
      .filter(o => !o.returned && o.status !== it.status && o.id !== it.id)
      .map(o => {
        let shared = 0;
        tokens(o).forEach(w => { for (const x of t) if (near(x, w)) { shared++; break; } });
        return { item: o, shared, score: shared * 2 + (o.category === it.category ? 2 : 0) };
      })
      .filter(m => m.shared >= 1 && m.score >= 3)
      .sort((a, b) => b.score - a.score);
  }
  const matches = it => scored(it).map(m => m.item);
  const label = (a, b) => { const m = scored(a).find(x => x.item.id === b.id); return !m ? '' : m.score >= 8 ? 'Strong match' : m.score >= 5 ? 'Likely match' : 'Possible match'; };

  /* ---------- Image compression ---------- */
  function compress(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const w = Math.min(400, img.width);
          const h = Math.round(img.height * (w / img.width));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', 0.7));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- UI state ---------- */
  const state = { tab: 'all', cat: 'all', q: '', sort: 'new', range: 'all', loc: '' };
  const unlocked = new Set();
  let pendingPhoto = '';
  const grid = $('#grid'), root = $('#modalRoot');

  function visible() {
    const q = state.q.trim().toLowerCase();
    const cutoff = state.range === 'all' ? 0 : Date.now() - Number(state.range) * DAY;
    return items
      .filter(i => state.tab === 'returned' ? i.returned : state.tab === 'archived' ? stale(i)
        : (!i.returned && !stale(i) && (state.tab === 'all' || i.status === state.tab)))
      .filter(i => state.cat === 'all' || i.category === state.cat)
      .filter(i => !q || `${i.name} ${i.desc} ${i.location}`.toLowerCase().includes(q))
      .filter(i => !state.loc || i.location.toLowerCase().includes(state.loc.toLowerCase()))
      .filter(i => !cutoff || new Date(i.datetime) >= cutoff)
      .sort((a, b) => state.sort === 'old' ? a.created - b.created : (b.returnedAt || b.created) - (a.returnedAt || a.created));
  }

  /* ---------- Rendering ---------- */
  function renderChrome() {
    const live = items.filter(i => !i.returned && !stale(i));
    const count = { all: live.length, lost: live.filter(i => i.status === 'lost').length, found: live.filter(i => i.status === 'found').length,
      returned: items.filter(i => i.returned).length, archived: items.filter(stale).length };
    $('#tabs').innerHTML = [['all', 'All'], ['lost', 'Lost'], ['found', 'Found'], ['returned', 'Returned'], ['archived', 'Archived']]
      .map(([k, l]) => `<button class="tab" role="tab" data-act="tab" data-tab="${k}" aria-selected="${state.tab === k}">${l} (${count[k]})</button>`).join('');
    const done = items.filter(i => i.returned && i.returnedAt);
    const avg = done.length ? done.reduce((t, i) => t + (i.returnedAt - i.created), 0) / done.length / DAY : 0;
    $('#stats').innerHTML = `<p class="ledger">${count.all} ${count.all === 1 ? 'item' : 'items'} on the board — ${count.lost} lost, ${count.found} found. ` +
      `${count.returned} ${count.returned === 1 ? 'has' : 'have'} gone back to their owners${done.length ? `, taking ${avg < 1 ? 'less than a day' : avg.toFixed(1) + ' days'} on average` : ''}.</p>`;
    buildLocationFilter();
  }

  function cardHtml(it) {
    const m = it.returned ? 0 : matches(it).length;
    const code = it.id.slice(-4).toUpperCase();
    const age = (Date.now() - new Date(it.datetime)) / DAY;
    const noReply = !it.returned && it.status === 'lost' && !it.claims.length && Date.now() - it.created >= NO_REPLY_HOURS * 36e5;
    const media = it.photo ? `<img src="${it.photo}" alt="${esc(it.name)}" loading="lazy">` : `<div class="ph">${icon(it.category)}</div>`;
    const badge = it.returned ? `<span class="badge returned">RETURNED</span>` : `<span class="badge ${it.status}">${it.status.toUpperCase()}</span>`;
    const actions = it.returned
      ? (it.thankNote ? `<div class="actions"><div class="thank-note"><span class="thank-label">A note from the owner</span><p class="thank-text">${esc(it.thankNote)}</p></div></div>` : '')
      : `<div class="actions">
        ${noReply ? `<a class="chip" href="help.html?cat=${encodeURIComponent(it.category)}">No replies yet — see next steps</a>` : ''}
        ${m ? `<button class="chip" data-act="matches" data-id="${it.id}" type="button">${m} possible ${m === 1 ? 'match' : 'matches'} — view</button>` : ''}
        <div class="row">
          <button class="btn primary small" data-act="claim" data-id="${it.id}" type="button">${it.status === 'found' ? 'This is mine' : 'I found this'}</button>
          <button class="btn small" data-act="access" data-id="${it.id}" type="button">Poster access${it.claims.length ? ` (${it.claims.length})` : ''}</button>
        </div></div>`;
    return `<article class="card${it.returned ? ' card-returned' : ''}">
      <div class="tophead"><span>Tag ${code}</span><i class="hole"></i><span>${esc(it.category)}</span></div>
      <div class="media" data-act="view" data-id="${it.id}">${media}${badge}</div>
      <div class="body">
        <h3><button class="titlebtn" data-act="view" data-id="${it.id}" type="button">${esc(it.name)}</button></h3>
        <p class="desc">${esc(it.desc)}</p>
        ${it.desc.length > 90 ? `<button class="link readmore" data-act="view" data-id="${it.id}" type="button">Read full description</button>` : ''}
        <div class="meta">
          <span>📍 ${esc(it.location)}${it.map ? ` <a class="maplink" href="${esc(it.map)}" target="_blank" rel="noopener noreferrer">Map</a>` : ''}</span>
          <span>${it.status === 'found' ? 'Found' : 'Lost'}: ${fmt(it.datetime)}</span>
          <span>Posted by ${esc(it.alias)}</span>
          ${it.office ? '<span><strong>Kept at the office</strong></span>' : ''}
          ${!it.returned && it.status === 'found' && !it.office && age > 30 ? '<span>Unclaimed 30+ days — check the office.</span>' : ''}
          ${it.pin && !it.pinHash ? `<span class="demo-pin">Demo PIN: <strong>${esc(it.pin)}</strong></span>` : ''}
        </div>
      </div>${actions}</article>`;
  }

  function render() {
    renderChrome();
    const list = visible();
    if (!list.length) {
      const filtered = state.q || state.cat !== 'all' || state.tab !== 'all' || state.loc;
      grid.innerHTML = `<div class="empty">
        <h3>${filtered ? 'Nothing matches those filters' : 'The board is quiet right now'}</h3>
        <p>${filtered ? 'Try different keywords, a broader location, or clear the filters.' : 'Nothing has been posted yet. If you lost or found something, yours would be the first.'}</p>
        ${filtered
          ? '<button class="btn" data-act="clear" type="button">Clear filters</button>'
          : `<div class="empty-actions">
              <button class="btn primary" data-act="report" type="button">Post an item</button>
              <button class="btn" data-act="loadExamples" type="button">Load example items</button>
             </div>`}
      </div>`;
      return;
    }
    grid.innerHTML = list.map(cardHtml).join('');
  }

  /* ---------- Modal system ---------- */
  function openModal(html, wide) {
    root.innerHTML = `<div class="backdrop" data-act="backdrop"><div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
    document.body.style.overflow = 'hidden';
    const f = $('.modal input:not([type=radio]), .modal select, .modal textarea, .modal .x', root);
    if (f) f.focus();
  }
  function closeModal() { root.innerHTML = ''; document.body.style.overflow = ''; pendingPhoto = ''; }
  const head = (title, subtitle) => `<div class="mhead"><div><h2>${title}</h2>${subtitle ? `<p class="sub" style="margin:4px 0 0">${subtitle}</p>` : ''}</div><button class="x" data-act="close" type="button" aria-label="Close">&times;</button></div>`;
  const summary = it => `<div class="summary"><div class="thumb">${it.photo ? `<img src="${it.photo}" alt="">` : icon(it.category)}</div>
    <div><strong>${esc(it.name)}</strong><div class="cat">${it.status.toUpperCase()} · ${esc(it.location)}</div></div></div>`;

  /* ---------- Toasts ---------- */
  function toast(msg, isError) {
    const t = document.createElement('div');
    t.className = 'toast' + (isError ? ' error' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }

  /* ---------- Report form ---------- */
  function reportModal() {
    const opts = CATEGORIES.map(c => `<option>${esc(c)}</option>`).join('');
    openModal(`${head('Report an item', 'Your contact details stay hidden. Set a PIN to read your messages.')}
    <form class="form" id="reportForm" novalidate>
      <div class="field"><span class="lbl">What happened?</span>
        <div class="seg"><input type="radio" id="stL" name="status" value="lost" checked><label class="l" for="stL">I lost it</label>
        <input type="radio" id="stF" name="status" value="found"><label class="f" for="stF">I found it</label></div></div>
      <div class="field"><label for="fName">Item name</label><input id="fName" name="name" maxlength="60" placeholder="e.g. Blue water bottle" required></div>
      <div class="two">
        <div class="field"><label for="fCat">Category</label><select id="fCat" name="category">${opts}</select></div>
        <div class="field"><label for="fDate">When</label><input id="fDate" name="datetime" type="datetime-local" max="${localInput()}" value="${localInput()}" required></div>
      </div>
      <div class="field"><label for="fLoc">Where</label>
        <input id="fLoc" name="location" list="spots" maxlength="120" placeholder="Place, City, State, Country" required>
        <small>Be specific — include the city and state so people searching by location can find it.</small></div>
      ${MAP_FIELD('fMap')}
      <div class="field"><label for="fDesc">Description</label><textarea id="fDesc" name="desc" maxlength="300" placeholder="Colour, brand, markings. Keep one identifying detail private." required></textarea></div>
      <div class="two">
        <div class="field"><label for="fAlias">Your name or initials</label><input id="fAlias" name="alias" maxlength="24" placeholder="A.K." required></div>
        <div class="field"><label for="fPin">Secret PIN (4 digits)</label><input id="fPin" name="pin" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="e.g. 7823" required><small>Keep it private — you will need it to read messages.</small></div>
      </div>
      <div class="field"><label for="fQ">Verification question (optional)</label><input id="fQ" name="question" maxlength="120" placeholder="e.g. What sticker is on it?"><small>Claimants must answer it. Only you see their reply.</small></div>
      <div class="field"><label for="fPhoto">Photo (optional)</label><input id="fPhoto" type="file" accept="image/*"><img class="preview" id="preview" alt="Photo preview"><small>Resized to 400 px automatically.</small></div>
      <div class="error" id="formError" role="alert"></div>
      <button class="btn primary block" type="submit">Post to the board</button>
    </form>`, true);
  }

  async function submitReport(form) {
    const f = Object.fromEntries(new FormData(form).entries());
    const err = $('#formError');
    const required = ['name', 'location', 'datetime', 'desc', 'alias'];
    if (required.some(k => !String(f[k] || '').trim())) { err.textContent = 'Please fill in all required fields.'; return; }
    if (!/^\d{4}$/.test(f.pin || '')) { err.textContent = 'The PIN must be exactly 4 digits.'; return; }
    if (hasContact(`${f.name} ${f.location} ${f.desc} ${f.question || ''}`)) { err.textContent = 'Remove phone numbers or email addresses. Use private messages instead.'; return; }
    const map = cleanMap(f.mapUrl);
    if (map === null) { err.textContent = 'Enter a valid Google Maps link (Share → Copy link in Google Maps).'; return; }
    const it = {
      id: uid(), status: f.status, name: f.name.trim(), category: f.category, location: f.location.trim(),
      datetime: f.datetime, desc: f.desc.trim(), alias: f.alias.trim(), pinHash: await sha(f.pin), map, question: (f.question || '').trim(), photo: pendingPhoto,
      returned: false, claims: [], created: Date.now()
    };
    items.unshift(it);
    if (!persist()) { items.shift(); return; }
    closeModal(); state.tab = 'all'; state.cat = 'all'; state.q = ''; state.loc = '';
    $('#search').value = ''; $('#category').value = 'all'; $('#locationFilter').value = '';
    render(); toast('Your item is on the board.');
    const m = matches(it);
    if (m.length) setTimeout(() => matchModal(it.id, true), 250);
  }

  /* ---------- Match modal ---------- */
  function matchModal(id, justPosted) {
    const it = byId(id); if (!it) return;
    const list = matches(it);
    openModal(`${head('Possible match found', justPosted ? 'Your post is live. These items may be the same one.' : `Items that may match "${esc(it.name)}".`)}
      ${list.length ? list.map(m => `<div class="matchrow"><div><span class="badge ${m.status}">${m.status.toUpperCase()}</span>
        <div><strong>${esc(m.name)}</strong> <span class="cat">${label(it, m)}</span></div><div class="cat">${esc(m.location)}</div></div>
        <button class="btn primary small" data-act="claim" data-id="${m.id}" type="button">View & claim</button></div>`).join('')
        : '<p class="sub">No likely matches right now. Check back tomorrow.</p>'}`);
  }

  /* ---------- Claim modal ---------- */
  function claimModal(id) {
    const it = byId(id); if (!it || it.returned) return;
    const isFound = it.status === 'found';
    openModal(`${head(isFound ? 'Claim this item' : 'Tell the owner you found it',
      'Your message goes only to the poster. No phone numbers or emails.')}
      ${summary(it)}
      <div class="notice">What the poster wrote: ${esc(it.desc)}</div>
      <form class="form" id="claimForm" data-id="${it.id}" novalidate>
        <div class="field"><label for="cBy">Your name or initials</label><input id="cBy" name="by" maxlength="24" required></div>
        ${it.question ? `<div class="field"><label for="cAns">The poster asked: ${esc(it.question)}</label><input id="cAns" name="answer" maxlength="120" required></div>` : ''}
        <div class="field"><label for="cDetail">${isFound ? 'How do you know it is yours?' : 'What can you tell the owner?'}</label>
          <textarea id="cDetail" name="detail" maxlength="300" placeholder="${isFound ? 'e.g. It has a scratch on the base and a National Parks sticker.' : 'e.g. I found it near the library entrance.'}" required></textarea></div>
        <div class="field"><label for="cPick">Where can you meet to hand it over?</label><input id="cPick" name="pickup" maxlength="80" placeholder="e.g. School office at 3 pm" required></div>
        <div class="error" id="formError" role="alert"></div>
        <button class="btn primary block" type="submit">Send private message</button>
      </form>`);
  }

  function submitClaim(form) {
    const it = byId(form.dataset.id); if (!it) return;
    const f = Object.fromEntries(new FormData(form).entries());
    if (!f.by.trim() || !f.detail.trim() || !f.pickup.trim() || (it.question && !(f.answer || '').trim())) { $('#formError').textContent = 'Please complete every field.'; return; }
    it.claims.push({ id: uid(), by: f.by.trim(), answer: (f.answer || '').trim(), detail: f.detail.trim(), pickup: f.pickup.trim(), time: new Date().toISOString(), replies: [] });
    if (!persist()) { it.claims.pop(); return; }
    closeModal(); render(); toast('Message sent to the poster.');
  }

  /* ---------- Poster access (PIN) ---------- */
  function accessModal(id) {
    const it = byId(id); if (!it) return;
    if (!unlocked.has(id)) {
      openModal(`${head('Poster access', 'Enter the 4-digit PIN you chose when posting.')}${summary(it)}
        <form class="form" id="pinForm" data-id="${id}" novalidate>
          <div class="field"><label for="pPin">Your PIN</label><input id="pPin" name="pin" inputmode="numeric" maxlength="4" autocomplete="off"></div>
          <div class="error" id="formError" role="alert"></div>
          <button class="btn primary block" type="submit">Unlock</button>
        </form>`);
      return;
    }
    const threads = it.claims.length ? it.claims.map(c => `<div class="thread">
        <div class="bubble"><strong>${esc(c.by)}</strong><br>${c.answer ? `Their answer: ${esc(c.answer)}<br>` : ''}${esc(c.detail)}<br><em>Can meet at: ${esc(c.pickup)}</em><small>${fmt(c.time)}</small></div>
        ${c.replies.map(r => `<div class="bubble me">${esc(r.text)}<small>${fmt(r.time)}</small></div>`).join('')}
        <form class="reply" data-id="${it.id}" data-claim="${c.id}"><input name="text" maxlength="200" placeholder="Reply privately" aria-label="Reply" required><button class="btn small primary" type="submit">Send</button></form>
      </div>`).join('') : `<p class="sub">No messages yet.${it.status === 'lost' ? ` <a class="maplink" href="help.html?cat=${encodeURIComponent(it.category)}">Still missing? See next steps.</a>` : ''}</p>`;
    openModal(`${head('Private messages')}${summary(it)}${threads}
      <button class="btn success block" data-act="return" data-id="${it.id}" type="button">Mark as returned ✓</button>
      <div class="row3"><button class="btn small" data-act="edit" data-id="${it.id}" type="button">Edit details</button>
        ${it.status === 'found' ? `<button class="btn small" data-act="office" data-id="${it.id}" type="button">${it.office ? 'Remove office flag' : 'Mark as kept at office'}</button>` : ''}
        <button class="btn small" data-act="poster" data-id="${it.id}" type="button">Print poster</button>
        <button class="btn small danger" data-act="delete" data-id="${it.id}" type="button">Delete post</button></div>`, true);
  }

  async function submitPin(form) {
    const it = byId(form.dataset.id); if (!it) return;
    if (await checkPin(it, new FormData(form).get('pin') || '')) { unlocked.add(it.id); accessModal(it.id); }
    else $('#formError').textContent = 'That PIN is wrong. Try again.';
  }

  function submitReply(form) {
    const it = byId(form.dataset.id); if (!it) return;
    const c = it.claims.find(x => x.id === form.dataset.claim);
    const text = String(new FormData(form).get('text') || '').trim();
    if (!c || !text) return;
    c.replies.push({ text, time: new Date().toISOString() });
    if (persist()) { accessModal(it.id); toast('Reply sent.'); }
  }

  /* ---------- Mark returned — with thank-you note ---------- */
  function markReturnedPrompt(id) {
    const it = byId(id); if (!it) return;
    openModal(`${head('It made it back!', 'Take a moment to leave a note — it goes on the home page wall.')}
      ${summary(it)}
      <form class="form" id="returnForm" data-id="${id}" novalidate>
        <div class="field">
          <label for="thankNote">Leave a note (optional)</label>
          <textarea id="thankNote" name="thankNote" maxlength="200" class="handwriting-input"
            placeholder="e.g. Got it back the same day. Honestly did not expect that!"></textarea>
          <small>Short and genuine is perfect. It shows up on the home page.</small>
        </div>
        <button class="btn success block" type="submit">Mark as returned</button>
      </form>`);
  }

  function submitReturn(form) {
    const it = byId(form.dataset.id); if (!it) return;
    const f = Object.fromEntries(new FormData(form).entries());
    it.returned = true;
    it.returnedAt = Date.now();
    it.thankNote = (f.thankNote || '').trim();
    if (!persist()) { it.returned = false; it.returnedAt = undefined; it.thankNote = ''; return; }
    closeModal(); render();
    toast(it.thankNote ? 'Marked returned. Your note is on the home page.' : 'Marked as returned.');
  }

  /* ---------- Item detail view ---------- */
  function detailModal(id) {
    const it = byId(id); if (!it) return;
    const media = it.photo ? `<img src="${it.photo}" alt="${esc(it.name)}">` : `<div class="detailph">${icon(it.category)}</div>`;
    openModal(`${head(esc(it.name), esc(it.category))}
      <div class="detail">${media}
        <span class="badge inl ${it.returned ? 'returned' : it.status}">${it.returned ? 'RETURNED' : it.status.toUpperCase()}</span>
        <p class="full">${esc(it.desc)}</p>
        <div class="meta">
          <span>📍 ${esc(it.location)}${it.map ? ` <a class="maplink" href="${esc(it.map)}" target="_blank" rel="noopener noreferrer">View on map</a>` : ''}</span>
          <span>${it.status === 'found' ? 'Found' : 'Lost'}: ${fmt(it.datetime)}</span>
          <span>Posted by ${esc(it.alias)}</span>
          ${it.office ? '<span><strong>Kept at the office</strong></span>' : ''}
        </div>
        ${it.returned && it.thankNote ? `<div class="thank-note inl-note"><span class="thank-label">A note from the owner</span><p class="thank-text">${esc(it.thankNote)}</p></div>` : ''}
      </div>
      ${it.returned ? '' : `<div class="row3"><button class="btn primary" data-act="claim" data-id="${it.id}" type="button">${it.status === 'found' ? 'This is mine' : 'I found this'}</button>
        <button class="btn" data-act="access" data-id="${it.id}" type="button">Poster access</button></div>`}`, true);
  }

  /* ---------- Edit, delete, poster, backup ---------- */
  function editModal(id) {
    const it = byId(id); if (!it) return;
    openModal(`${head('Edit details')}<form class="form" id="editForm" data-id="${id}" novalidate>
      <div class="field"><label for="eName">Item name</label><input id="eName" name="name" maxlength="60" value="${esc(it.name)}" required></div>
      <div class="field"><label for="eLoc">Where</label>
        <input id="eLoc" name="location" list="spots" maxlength="120" value="${esc(it.location)}" required>
        <small>Include the city and state so the location filter can find it.</small></div>
      ${MAP_FIELD('eMap', it.map)}
      <div class="field"><label for="eDesc">Description</label><textarea id="eDesc" name="desc" maxlength="300" required>${esc(it.desc)}</textarea></div>
      <div class="field"><label for="eQ">Verification question</label><input id="eQ" name="question" maxlength="120" value="${esc(it.question || '')}"></div>
      <div class="error" id="formError" role="alert"></div>
      <button class="btn primary block" type="submit">Save changes</button></form>`);
  }
  function submitEdit(form) {
    const it = byId(form.dataset.id); if (!it) return;
    const f = Object.fromEntries(new FormData(form).entries());
    if (!f.name.trim() || !f.location.trim() || !f.desc.trim()) { $('#formError').textContent = 'Name, location and description are required.'; return; }
    if (hasContact(`${f.name} ${f.location} ${f.desc} ${f.question}`)) { $('#formError').textContent = 'Remove phone numbers or email addresses.'; return; }
    const map = cleanMap(f.mapUrl);
    if (map === null) { $('#formError').textContent = 'Enter a valid Google Maps link.'; return; }
    Object.assign(it, { map, name: f.name.trim(), location: f.location.trim(), desc: f.desc.trim(), question: f.question.trim() });
    if (persist()) { render(); accessModal(it.id); toast('Changes saved.'); }
  }
  function deleteItem(id) {
    if (!confirm('Delete this post permanently?')) return;
    items = items.filter(i => i.id !== id); unlocked.delete(id);
    if (persist()) { closeModal(); render(); toast('Post deleted.'); }
  }
  function toggleOffice(id) {
    const it = byId(id); if (!it) return;
    it.office = !it.office;
    if (persist()) { render(); accessModal(id); toast(it.office ? 'Marked as kept at the office.' : 'Office flag removed.'); }
  }
  function printPoster(id) {
    const it = byId(id); if (!it) return;
    const w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups to print the poster.', true); return; }
    w.document.write(`<!DOCTYPE html><title>${it.status.toUpperCase()} poster</title><body style="font-family:Arial,sans-serif;text-align:center;padding:40px">
      <h1 style="font-size:96px;margin:0">${it.status.toUpperCase()}</h1><h2 style="font-size:44px">${esc(it.name)}</h2>
      ${it.photo ? `<img src="${it.photo}" alt="" style="max-width:420px">` : ''}<p style="font-size:24px">${esc(it.desc)}</p>
      <p style="font-size:24px">${esc(it.location)}<br>${fmt(it.datetime)}</p>
      <p style="font-size:20px">Contact the poster privately through the Lost &amp; Found Board.</p></body>`);
    w.document.close(); w.focus(); w.print();
  }
  function exportData() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(items)], { type: 'application/json' }));
    a.download = 'lost-found-backup.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem('lfb.theme', t); } catch (e) { /* ignore */ } }

  /* ---------- Events ---------- */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const { act, id } = el.dataset;
    if (act === 'backdrop') { if (e.target === el) closeModal(); return; }
    const actions = {
      report: reportModal, close: closeModal, claim: () => claimModal(id), access: () => accessModal(id),
      matches: () => matchModal(id), return: () => markReturnedPrompt(id),
      view: () => detailModal(id), edit: () => editModal(id), delete: () => deleteItem(id), office: () => toggleOffice(id), poster: () => printPoster(id),
      geo: useMyLocation, export: exportData, import: () => $('#importFile').click(),
      theme: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
      tab: () => { state.tab = el.dataset.tab; render(); },
      loadExamples: loadExamples,
      clear: () => {
        Object.assign(state, { tab: 'all', cat: 'all', q: '', sort: 'new', range: 'all', loc: '' });
        $('#search').value = ''; $('#category').value = 'all'; $('#sort').value = 'new'; $('#range').value = 'all';
        const lf = $('#locationFilter'); if (lf) lf.value = '';
        render();
      },
      reset: () => {
        if (!confirm('Delete all items and messages stored in this browser?')) return;
        items = seed(); persist(); unlocked.clear(); render(); toast('All data cleared.');
      }
    };
    if (actions[act]) actions[act]();
  });

  document.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'reportForm') submitReport(f);
    else if (f.id === 'claimForm') submitClaim(f);
    else if (f.id === 'pinForm') submitPin(f);
    else if (f.id === 'editForm') submitEdit(f);
    else if (f.id === 'returnForm') submitReturn(f);
    else if (f.classList.contains('reply')) submitReply(f);
  });

  document.addEventListener('change', async e => {
    if (e.target.id !== 'fPhoto') return;
    const file = e.target.files[0], prev = $('#preview');
    if (!file) { pendingPhoto = ''; prev.style.display = 'none'; return; }
    try { pendingPhoto = await compress(file); prev.src = pendingPhoto; prev.style.display = 'block'; }
    catch (err) { pendingPhoto = ''; prev.style.display = 'none'; toast('That image could not be read.', true); }
  });

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.firstChild) closeModal(); });
  $('#search').addEventListener('input', e => { state.q = e.target.value; render(); });
  $('#sort').addEventListener('change', e => { state.sort = e.target.value; render(); });
  $('#range').addEventListener('change', e => { state.range = e.target.value; render(); });

  const locSel = $('#locationFilter');
  if (locSel) locSel.addEventListener('change', e => { state.loc = e.target.value; render(); });

  $('#importFile').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!Array.isArray(d) || d.some(x => !x.id || !x.name || !x.status)) throw new Error('invalid');
      const have = new Set(items.map(i => i.id));
      const add = d.filter(x => !have.has(x.id)).map(x => ({ claims: [], ...x }));
      items = [...add, ...items];
      if (persist()) { render(); toast(`Imported ${add.length} item${add.length === 1 ? '' : 's'}.`); }
    } catch (err) { toast('That file is not a valid backup.', true); }
  });
  $('#category').addEventListener('change', e => { state.cat = e.target.value; render(); });

  /* ---------- Init ---------- */
  $('#category').innerHTML = '<option value="all">All categories</option>' + CATEGORIES.map(c => `<option>${esc(c)}</option>`).join('');
  let theme = 'light';
  try { theme = localStorage.getItem('lfb.theme') || 'light'; } catch (e) { /* ignore */ }
  document.documentElement.dataset.theme = theme;
  render();
  if (location.hash === '#report') reportModal();
  setTimeout(() => grid.classList.remove('fresh'), 1400);
})();
