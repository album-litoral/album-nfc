/* =========================================================
   Álbum NFC — tudo roda no navegador, as fotos ficam
   guardadas no próprio celular (IndexedDB). Nada vai pra
   servidor nenhum.
   Link do chaveiro:  https://SEU-USUARIO.github.io/album-nfc/?lugar=Ilhabela
   ========================================================= */

const MAX_FOTOS = 20;
const LADO_MAX = 1800;      // px — reduz fotos gigantes pra caber bem no celular
const QUALIDADE = 0.85;
const TEMPO_SLIDE = 5000;   // ms por foto na apresentação

const params = new URLSearchParams(location.search);
const LUGAR = (params.get('lugar') || '').trim().slice(0, 40);
const ALBUM = 'album:' + (LUGAR.toLowerCase() || 'padrao'); // um álbum por lugar/chaveiro

const $ = (id) => document.getElementById(id);
const state = { names: [], place: '', photos: [] }; // photos: [{id, url}]
const placeName = () => state.place || LUGAR;

/* ---------------- Banco de dados (no celular) ---------------- */
const dbp = new Promise((res, rej) => {
  const r = indexedDB.open('album-nfc', 1);
  r.onupgradeneeded = () => {
    const db = r.result;
    db.createObjectStore('photos', { keyPath: 'id', autoIncrement: true }).createIndex('album', 'album');
    db.createObjectStore('meta', { keyPath: 'album' });
  };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});

function run(store, mode, fn) {
  return dbp.then((db) => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('abort'));
  }));
}
const LS_META = 'album-nfc-meta:' + ALBUM;
const db = {
  async getMeta() {
    try {
      const m = await run('meta', 'readonly', (s) => s.get(ALBUM));
      if (m) return m;
    } catch (e) { console.warn(e); }
    try { return JSON.parse(localStorage.getItem(LS_META)); } catch { return null; }
  },
  async setMeta(m) {
    const rec = { ...m, album: ALBUM };
    let ok = false;
    try { localStorage.setItem(LS_META, JSON.stringify(rec)); ok = true; } catch (e) { console.warn(e); }
    try { await run('meta', 'readwrite', (s) => s.put(rec)); ok = true; } catch (e) { console.warn(e); }
    if (!ok) throw new Error('sem armazenamento');
  },
  listPhotos: () => run('photos', 'readonly', (s) => s.index('album').getAll(ALBUM)),
  addPhoto: (p) => run('photos', 'readwrite', (s) => s.add({ ...p, album: ALBUM, created: Date.now() })),
  delPhoto: (id) => run('photos', 'readwrite', (s) => s.delete(id)),
};

/* ---------------- Utilidades ---------------- */
function joinNames(n) {
  if (n.length <= 1) return n[0] || '';
  return n.slice(0, -1).join(', ') + ' e ' + n[n.length - 1];
}
// Título animado: cada palavra sobe; partes com hl:true (nomes) balançam de leve
function headline(el, parts, delay = 0) {
  el.replaceChildren();
  el.style.setProperty('--d', delay + 'ms');
  el.setAttribute('aria-label', parts.map((p) => p.t).join(''));
  let i = 0;
  for (const p of parts) {
    for (const word of p.t.split(/(\s+)/)) {
      if (!word) continue;
      if (/^\s+$/.test(word)) { el.append(' '); continue; }
      const w = document.createElement('span');
      w.className = 'w';
      w.setAttribute('aria-hidden', 'true');
      const inner = document.createElement('span');
      inner.textContent = word;
      if (p.hl && /[\p{L}\d]/u.test(word)) inner.className = 'hl';
      w.style.setProperty('--i', i);
      inner.style.setProperty('--i', i++);
      w.append(inner);
      el.append(w);
    }
  }
}
function namesParts(n) {
  // "Ana, João e Pedro" com os nomes destacados
  const out = [];
  n.forEach((name, k) => {
    if (k > 0) out.push({ t: k === n.length - 1 ? ' e ' : ', ' });
    out.push({ t: name, hl: true });
  });
  return out;
}
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}
function show(id) {
  ['welcome', 'setup', 'album'].forEach((s) => {
    const el = $(s);
    const was = !el.hidden;
    el.hidden = s !== id;
    if (s === id && !was) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); }
  });
  window.scrollTo(0, 0);
}
// respingo de luz onde o dedo toca
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.btn, .icon-btn');
  if (!b || b.disabled) return;
  const r = b.getBoundingClientRect();
  const dot = document.createElement('span');
  dot.className = 'ripple';
  dot.style.left = e.clientX - r.left + 'px';
  dot.style.top = e.clientY - r.top + 'px';
  b.append(dot);
  setTimeout(() => dot.remove(), 700);
});
function toURL(rec) {
  return URL.createObjectURL(new Blob([rec.data], { type: rec.type || 'image/jpeg' }));
}
function slug() {
  return (placeName() || 'album').toLowerCase().normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'album';
}

// Reduz e comprime a foto (gira certo de acordo com o EXIF nos navegadores atuais)
async function compress(file) {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    let w = img.naturalWidth, h = img.naturalHeight;
    const k = Math.min(1, LADO_MAX / Math.max(w, h));
    w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', QUALIDADE));
    if (!blob) throw new Error('toBlob');
    return { data: await blob.arrayBuffer(), type: 'image/jpeg' };
  } catch {
    // formato que o navegador não sabe redimensionar: guarda o original
    return { data: await file.arrayBuffer(), type: file.type || 'image/jpeg' };
  }
}

/* ---------------- Boas-vindas ---------------- */
function renderWelcome() {
  const n = state.names;
  $('w-place').textContent = placeName() ? '📍 ' + placeName() : '🌊 Nosso álbum';
  const parts = [{ t: n.length > 1 ? 'Bem-vindos, ' : 'Bem-vindo(a), ' }, ...namesParts(n)];
  parts[parts.length - 1] = { ...parts[parts.length - 1], t: parts[parts.length - 1].t + '!' };
  headline($('w-title'), parts, 500);
  const q = state.photos.length;
  $('w-sub').textContent = q
    ? `${q} ${q === 1 ? 'lembrança guardada' : 'lembranças guardadas'} aqui.`
    : 'Que tal guardar as fotos desse lugar?';
  $('w-enter').textContent = q ? '▶ Relembrar' : 'Adicionar fotos';
  show('welcome');
  updateThemeBtn();
}
$('w-enter').onclick = () => {
  renderAlbum();
  show('album');
  updateThemeBtn();
  if (state.photos.length) openShow(0);
};

/* ---------------- Nomes ---------------- */
let draft = [];
function canSave() {
  $('s-save').disabled = !draft.length && !$('name-input').value.trim();
}
function renderChips() {
  const ul = $('chips');
  ul.replaceChildren(...draft.map((name, i) => {
    const li = document.createElement('li');
    li.textContent = name;
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = '✕'; b.setAttribute('aria-label', 'Remover ' + name);
    b.onclick = () => {
      li.classList.add('out');
      setTimeout(() => { draft.splice(i, 1); renderChips(); }, 280);
    };
    li.append(b);
    return li;
  }));
  canSave();
}
function openSetup() {
  draft = [...state.names];
  const editing = state.names.length > 0;
  $('place-input').value = placeName();
  $('name-input').value = '';
  $('s-save').textContent = editing ? 'Salvar' : 'Continuar';
  $('s-cancel').hidden = !editing;
  headline($('s-title'), [{ t: editing ? 'Editar ' : 'Conta pra gente ' }, { t: editing ? 'seu álbum' : 'dessa viagem', hl: true }], 150);
  renderChips();
  show('setup');
  updateThemeBtn();
}
$('name-input').addEventListener('input', canSave);
$('place-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('name-input').focus(); }
});
$('s-cancel').onclick = () => { renderAlbum(); show('album'); updateThemeBtn(); };
$('name-form').onsubmit = (e) => {
  e.preventDefault();
  const v = $('name-input').value.trim().replace(/\s+/g, ' ');
  if (!v) return;
  if (draft.length >= 12) return toast('Máximo de 12 nomes');
  draft.push(cap(v));
  $('name-input').value = '';
  renderChips();
  $('name-input').focus();
};
function cap(v) {
  v = v.trim().replace(/\s+/g, ' ');
  return v.charAt(0).toUpperCase() + v.slice(1);
}
$('s-save').onclick = async () => {
  // se a pessoa digitou e não clicou em "Adicionar", aproveita o nome
  const pend = $('name-input').value.trim();
  if (pend) { draft.push(cap(pend)); $('name-input').value = ''; renderChips(); }
  if (!draft.length) return toast('Coloque pelo menos um nome');
  state.names = [...draft];
  state.place = cap($('place-input').value).slice(0, 40);
  try {
    await db.setMeta({ names: state.names, place: state.place });
  } catch (err) {
    console.error(err);
    toast('Não deu pra salvar neste navegador. Saia do modo anônimo e tente de novo.');
    return;
  }
  requestPersist();
  if (placeName()) document.title = placeName() + ' · Nosso Álbum';
  renderAlbum();
  show('album');
  updateThemeBtn();
  toast('Salvo! ✨');
};
$('a-edit').onclick = openSetup;

/* ---------------- Álbum ---------------- */
function renderAlbum() {
  $('a-place').textContent = placeName() ? '📍 ' + placeName() : '🌊 Nosso álbum';
  const names = joinNames(state.names);
  if ($('a-names').getAttribute('aria-label') !== names) headline($('a-names'), namesParts(state.names), 100);
  const q = state.photos.length;
  $('actions').hidden = !q;
  $('dz-count').textContent = `${q} de ${MAX_FOTOS} fotos`;
  $('dz-title').textContent = q >= MAX_FOTOS ? 'Álbum completo ✨' : q ? 'Adicionar mais fotos' : 'Escolher fotos da galeria';
  $('dropzone').classList.toggle('full', q >= MAX_FOTOS);
  $('dropzone').classList.toggle('big', !q);
  $('grid').replaceChildren(...state.photos.map((p, i) => {
    const b = document.createElement('button');
    b.setAttribute('aria-label', 'Abrir foto ' + (i + 1));
    b.style.setProperty('--i', i);
    const img = document.createElement('img');
    img.src = p.url; img.loading = 'lazy'; img.alt = '';
    b.append(img);
    b.onclick = () => openShow(i);
    return b;
  }));
}

$('file').onchange = async (e) => {
  const files = [...e.target.files].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
  e.target.value = '';
  await addFiles(files);
};
// arrastar e soltar (computador)
const dz = $('dropzone');
dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
dz.ondragleave = () => dz.classList.remove('drag');
dz.ondrop = (e) => {
  e.preventDefault(); dz.classList.remove('drag');
  addFiles([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')));
};

async function addFiles(files) {
  if (!files.length) return;
  const room = MAX_FOTOS - state.photos.length;
  if (room <= 0) return toast(`O álbum já tem ${MAX_FOTOS} fotos`);
  const sel = files.slice(0, room);
  const start = state.photos.length;

  $('loading').hidden = false;
  $('load-bar').style.width = '0%';
  let ok = 0;
  for (let i = 0; i < sel.length; i++) {
    $('load-text').textContent = `Guardando foto ${i + 1} de ${sel.length}…`;
    try {
      const rec = await compress(sel[i]);
      const id = await db.addPhoto(rec);
      state.photos.push({ id, url: toURL(rec) });
      ok++;
    } catch (err) {
      console.error(err);
    }
    $('load-bar').style.width = ((i + 1) / sel.length) * 100 + '%';
  }
  $('load-text').textContent = 'Prontinho! ✨';
  await new Promise((r) => setTimeout(r, 600));
  $('loading').hidden = true;

  requestPersist();
  renderAlbum();
  if (files.length > room) toast(`Cabiam só mais ${room} — guardamos as primeiras ${room}.`);
  else if (ok < sel.length) toast(`${sel.length - ok} foto(s) não puderam ser salvas.`);
  if (ok) openShow(start); // começa a apresentar pelas fotos novas
}

/* ---------------- Salvar no celular ---------------- */
async function photoFiles(list) {
  return Promise.all(list.map(async (p) => {
    const i = state.photos.indexOf(p) + 1;
    const b = await (await fetch(p.url)).blob();
    return new File([b], `${slug()}-${String(i).padStart(2, '0')}.jpg`, { type: b.type || 'image/jpeg' });
  }));
}
async function saveToPhone(list) {
  if (!list.length) return;
  const files = await photoFiles(list);
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: placeName() || 'Nosso álbum' }); } catch { /* cancelou */ }
    return;
  }
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    await new Promise((r) => setTimeout(r, 250));
  }
}
$('a-save').onclick = () => saveToPhone(state.photos);
$('a-play').onclick = () => openShow(0);

/* ---------------- Apresentação ---------------- */
const sh = { i: 0, layer: 0, paused: false, timer: null, startedAt: 0, left: TEMPO_SLIDE };

function openShow(i) {
  if (!state.photos.length) return;
  $('show-title').textContent = placeName() || joinNames(state.names);
  $('show').hidden = false;
  document.body.style.overflow = 'hidden';
  sh.paused = false;
  $('show').classList.remove('paused');
  $('sh-pause').textContent = '❚❚';
  buildProgress();
  go(i);
}
function closeShow() {
  clearTimeout(sh.timer);
  $('show').hidden = true;
  document.body.style.overflow = '';
}
function buildProgress() {
  $('progress').replaceChildren(...state.photos.map(() => {
    const s = document.createElement('span');
    s.append(document.createElement('i'));
    return s;
  }));
}
function go(i) {
  const n = state.photos.length;
  if (!n) return closeShow();
  sh.i = ((i % n) + n) % n;

  // troca de camada com fade + efeito Ken Burns
  const imgs = [$('img-a'), $('img-b')];
  const next = imgs[sh.layer ^ 1], cur = imgs[sh.layer];
  next.className = '';
  next.src = state.photos[sh.i].url;
  void next.offsetWidth;
  next.className = 'on kb' + (1 + (sh.i % 3));
  cur.classList.remove('on');
  sh.layer ^= 1;
  $('show-bg').style.backgroundImage = `url("${state.photos[sh.i].url}")`;
  $('sh-count').textContent = `${sh.i + 1} / ${n}`;

  // barrinhas de progresso
  [...$('progress').children].forEach((s, k) => {
    s.className = k < sh.i ? 'done' : '';
    s.firstChild.style.animation = 'none';
    void s.offsetWidth;
    s.firstChild.style.animation = '';
  });
  $('progress').children[sh.i].className = 'now';
  $('progress').style.setProperty('--dur', TEMPO_SLIDE + 'ms');

  sh.left = TEMPO_SLIDE;
  schedule();
}
function schedule() {
  clearTimeout(sh.timer);
  if (sh.paused) return;
  sh.startedAt = Date.now();
  sh.timer = setTimeout(() => go(sh.i + 1), sh.left);
}
function togglePause() {
  sh.paused = !sh.paused;
  $('show').classList.toggle('paused', sh.paused);
  $('sh-pause').textContent = sh.paused ? '▶' : '❚❚';
  if (sh.paused) {
    clearTimeout(sh.timer);
    sh.left = Math.max(300, sh.left - (Date.now() - sh.startedAt));
  } else schedule();
}

$('sh-close').onclick = closeShow;
$('sh-pause').onclick = togglePause;
$('tap-l').onclick = () => go(sh.i - 1);
$('tap-r').onclick = () => go(sh.i + 1);
$('sh-share').onclick = () => saveToPhone([state.photos[sh.i]]);
$('sh-del').onclick = async () => {
  if (!confirm('Apagar esta foto do álbum?')) return;
  const [p] = state.photos.splice(sh.i, 1);
  await db.delPhoto(p.id);
  URL.revokeObjectURL(p.url);
  renderAlbum();
  if (!state.photos.length) return closeShow();
  buildProgress();
  go(sh.i);
  toast('Foto apagada');
};
document.addEventListener('keydown', (e) => {
  if ($('show').hidden) return;
  if (e.key === 'Escape') closeShow();
  if (e.key === 'ArrowRight') go(sh.i + 1);
  if (e.key === 'ArrowLeft') go(sh.i - 1);
  if (e.key === ' ') { e.preventDefault(); togglePause(); }
});
// arrastar pro lado no celular
let touchX = null;
$('show').addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
$('show').addEventListener('touchend', (e) => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) > 50) go(sh.i + (dx < 0 ? 1 : -1));
});

/* ---------------- Tema claro / escuro ---------------- */
function updateThemeBtn() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const b = $('theme-btn');
  b.innerHTML = '<span class="ic">' + (dark ? '☀️' : '🌙') + '</span>';
  b.setAttribute('aria-label', dark ? 'Mudar para tema claro' : 'Mudar para tema escuro');
  b.classList.toggle('on-sky', !$('welcome').hidden);
  document.querySelector('meta[name="theme-color"]').content = dark ? '#0c1a1f' : '#0b3c49';
}
$('theme-btn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('album-theme', next); } catch {}
  updateThemeBtn();
};

/* ---------------- Guardar com segurança / instalar ---------------- */
function requestPersist() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (!isStandalone && isIOS) {
  $('install-text').textContent = 'Dica: toque em Compartilhar ⬆️ e depois em “Adicionar à Tela de Início” para o álbum ficar guardado com segurança.';
  $('install-tip').hidden = false;
}
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  $('install-text').textContent = 'Instale o álbum no celular para abrir mais rápido e manter as fotos seguras.';
  $('install-btn').hidden = false;
  $('install-tip').hidden = false;
});
$('install-btn').onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice;
  installEvt = null;
  $('install-tip').hidden = true;
};

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ---------------- Abertura com folhas de bananeira ---------------- */
const introOpening = new Promise((resolve) => {
  const intro = $('intro');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!intro || reduce) { if (intro) intro.classList.add('gone'); return resolve(); }
  const end = () => intro.classList.add('gone');
  setTimeout(resolve, 900);        // conteúdo começa a entrar quando as folhas abrem
  setTimeout(end, 2700);           // abertura terminou
  intro.addEventListener('click', () => { resolve(); end(); }); // tocar pula
});

/* ---------------- Início ---------------- */
(async function init() {
  if (LUGAR) document.title = LUGAR + ' · Nosso Álbum';
  const meta = await db.getMeta();
  state.names = (meta && meta.names) || [];
  state.place = (meta && meta.place) || '';
  if (placeName()) document.title = placeName() + ' · Nosso Álbum';
  try {
    const recs = await db.listPhotos();
    state.photos = recs.sort((a, b) => a.created - b.created).map((r) => ({ id: r.id, url: toURL(r) }));
  } catch (err) {
    console.error(err);
    toast('Seu navegador bloqueou o armazenamento. Saia do modo anônimo.');
  }
  // a tela aparece enquanto as folhas da abertura se abrem
  await introOpening;
  if (!state.names.length) openSetup();
  else renderWelcome();
})();
