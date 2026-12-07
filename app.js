/* =========================================================
   Álbum NFC — tudo roda no navegador, as fotos ficam
   guardadas no próprio celular (IndexedDB). Nada vai pra
   servidor nenhum.
   Link do chaveiro:  https://album-litoral.github.io/album-nfc/?lugar=Ilhabela
   ========================================================= */

/* ---------------- Planos ---------------- */
// Grátis: 3 álbuns de 10 fotos. Os pagos ainda aparecem como "Em breve".
const PLANOS = [
  { id: 'free', nome: 'Grátis',  preco: 'R$ 0',    albuns: 3,  fotos: 10 },
  { id: 'p5',   nome: 'Praia',   preco: 'R$ 5',    albuns: 5,  fotos: 15 },
  { id: 'p7',   nome: 'Ilha',    preco: 'R$ 7,50', albuns: 7,  fotos: 15, destaque: true },
  { id: 'p10',  nome: 'Paraíso', preco: 'R$ 10',   albuns: 10, fotos: 20 },
];
const ASSINATURA_ATIVA = false; // quando tiver pagamento, liga aqui
function plano() {
  let id = 'free';
  try { id = localStorage.getItem('album-plano') || 'free'; } catch {}
  return PLANOS.find((p) => p.id === id) || PLANOS[0];
}
const maxFotos = () => plano().fotos;
const maxAlbuns = () => plano().albuns;
const planoTopo = () => plano().id === PLANOS[PLANOS.length - 1].id;

const LADO_MAX = 1800;      // px — reduz fotos gigantes pra caber bem no celular
const QUALIDADE = 0.85;
const TEMPO_SLIDE = 5000;   // ms por foto na apresentação

const params = new URLSearchParams(location.search);
const LUGAR = (params.get('lugar') || '').trim().slice(0, 40);
const LUGAR_KEY = LUGAR ? 'album:' + LUGAR.toLowerCase() : null; // álbum ligado ao chaveiro
let ALBUM = null; // álbum aberto agora

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ic = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;
const state = { names: [], place: '', photos: [], created: 0, isNew: false };
const placeName = () => state.place || (ALBUM === LUGAR_KEY ? LUGAR : '');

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
const LS = 'album-nfc-meta:';
const db = {
  async getMeta(id = ALBUM) {
    try {
      const m = await run('meta', 'readonly', (s) => s.get(id));
      if (m) return m;
    } catch (e) { console.warn(e); }
    try { return JSON.parse(localStorage.getItem(LS + id)); } catch { return null; }
  },
  async setMeta(m, id = ALBUM) {
    const rec = { ...m, album: id };
    let ok = false;
    try { localStorage.setItem(LS + id, JSON.stringify(rec)); ok = true; } catch (e) { console.warn(e); }
    try { await run('meta', 'readwrite', (s) => s.put(rec)); ok = true; } catch (e) { console.warn(e); }
    if (!ok) throw new Error('sem armazenamento');
  },
  async listAlbums() {
    const map = new Map();
    try { (await run('meta', 'readonly', (s) => s.getAll())).forEach((m) => map.set(m.album, m)); } catch (e) { console.warn(e); }
    try {
      for (let k = 0; k < localStorage.length; k++) {
        const key = localStorage.key(k);
        if (!key.startsWith(LS)) continue;
        const m = JSON.parse(localStorage.getItem(key));
        if (m && m.album && !map.has(m.album)) map.set(m.album, m);
      }
    } catch {}
    return [...map.values()].filter((m) => m.names && m.names.length);
  },
  listPhotos: (id = ALBUM) => run('photos', 'readonly', (s) => s.index('album').getAll(id)),
  addPhoto: (p, created) => run('photos', 'readwrite', (s) => s.add({ ...p, album: ALBUM, created })),
  putPhoto: (id, p, created) => run('photos', 'readwrite', (s) => s.put({ ...p, id, album: ALBUM, created })),
  delPhoto: (id) => run('photos', 'readwrite', (s) => s.delete(id)),
  async delAlbum(id) {
    const photos = await db.listPhotos(id);
    await run('photos', 'readwrite', (s) => { photos.forEach((p) => s.delete(p.id)); return null; });
    try { await run('meta', 'readwrite', (s) => s.delete(id)); } catch {}
    try { localStorage.removeItem(LS + id); } catch {}
  },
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
  const out = [];
  n.forEach((name, k) => {
    if (k > 0) out.push({ t: k === n.length - 1 ? ' e ' : ', ' });
    out.push({ t: name, hl: true });
  });
  return out;
}
function setPlace(el, place = placeName()) {
  el.innerHTML = ic(place ? 'pin' : 'sparkle');
  const s = document.createElement('span');
  s.textContent = place || 'Nosso álbum';
  el.append(s);
}
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 3400);
}
function show(id) {
  ['welcome', 'setup', 'album', 'home'].forEach((s) => {
    const el = $(s);
    const was = !el.hidden;
    el.hidden = s !== id;
    if (s === id && !was) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); }
  });
  window.scrollTo(0, 0);
  updateThemeBtn();
}
// respingo de luz onde o dedo toca
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.btn, .icon-btn, .tile-btn');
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
const isImage = (f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name);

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

/* ---------------- Abrir / criar álbuns ---------------- */
async function loadAlbum(id) {
  state.photos.forEach((p) => URL.revokeObjectURL(p.url));
  ALBUM = id;
  editMode = false;
  const meta = await db.getMeta(id);
  state.names = (meta && meta.names) || [];
  state.place = (meta && meta.place) || '';
  state.created = (meta && meta.created) || Date.now();
  state.isNew = false;
  state.photos = [];
  try {
    const recs = await db.listPhotos(id);
    state.photos = recs.sort((a, b) => a.created - b.created)
      .map((r) => ({ id: r.id, url: toURL(r), created: r.created }));
  } catch (err) {
    console.error(err);
    toast('Seu navegador bloqueou o armazenamento. Saia do modo anônimo.');
  }
  if (meta) db.setMeta({ ...meta, opened: Date.now() }, id).catch(() => {});
  document.title = (placeName() || 'Nosso Álbum') + ' · Nosso Álbum';
}
async function newAlbum(id) {
  const albums = await db.listAlbums();
  if (albums.length >= maxAlbuns()) {
    openPlans(`Seu plano guarda até ${maxAlbuns()} álbuns. Pra criar mais, escolha um plano maior.`);
    return false;
  }
  state.photos.forEach((p) => URL.revokeObjectURL(p.url));
  ALBUM = id || 'album:' + Date.now();
  state.names = []; state.place = id === LUGAR_KEY ? LUGAR : ''; state.photos = [];
  state.created = Date.now(); state.isNew = true;
  openSetup();
  return true;
}

/* ---------------- Meus álbuns ---------------- */
async function renderHome() {
  const albums = (await db.listAlbums()).sort((a, b) => (b.opened || b.created || 0) - (a.opened || a.created || 0));
  const p = plano();
  $('plan-name').textContent = 'Plano ' + p.nome.toLowerCase();
  $('plan-desc').textContent = `${p.albuns} álbuns de ${p.fotos} fotos`;
  $('plan-use').textContent = `${albums.length}/${p.albuns}`;
  $('plan-bar').classList.toggle('full', albums.length >= p.albuns);
  headline($('h-title'), [{ t: 'Meus ' }, { t: 'álbuns', hl: true }], 100);

  const cards = await Promise.all(albums.map(async (m, i) => {
    let photos = [];
    try { photos = (await db.listPhotos(m.album)).sort((a, b) => a.created - b.created); } catch {}
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'album-card';
    c.style.setProperty('--i', i);
    const cover = document.createElement('div');
    cover.className = 'album-cover';
    if (photos[0]) {
      const img = document.createElement('img');
      img.src = toURL(photos[0]); img.alt = '';
      cover.append(img);
    } else cover.innerHTML = ic('image');
    // mini pilha de fotos por trás da capa
    if (photos[1]) cover.style.setProperty('--back', `url("${toURL(photos[1])}")`);
    const txt = document.createElement('div');
    txt.className = 'album-txt';
    const pl = document.createElement('p'); pl.className = 'eyebrow'; setPlace(pl, m.place || (m.album === LUGAR_KEY ? LUGAR : ''));
    const nm = document.createElement('strong'); nm.textContent = joinNames(m.names);
    const ct = document.createElement('small');
    ct.textContent = `${photos.length} de ${maxFotos()} fotos`;
    txt.append(pl, nm, ct);
    const go = document.createElement('span'); go.className = 'album-go'; go.innerHTML = ic('right');
    c.append(cover, txt, go);
    c.onclick = async () => { await loadAlbum(m.album); renderAlbum(); show('album'); };
    return c;
  }));

  const locked = albums.length >= maxAlbuns();
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'album-card album-new' + (locked ? ' locked' : '');
  add.style.setProperty('--i', albums.length);
  add.innerHTML = locked
    ? `<span class="album-cover">${ic('lock')}</span><span class="album-txt"><strong>Desbloquear mais álbuns</strong><small>Você usou os ${maxAlbuns()} do seu plano</small></span><span class="album-go">${ic('crown')}</span>`
    : `<span class="album-cover">${ic('plus')}</span><span class="album-txt"><strong>Novo álbum</strong><small>Restam ${maxAlbuns() - albums.length} no seu plano</small></span><span class="album-go">${ic('right')}</span>`;
  add.onclick = () => (locked ? openPlans() : newAlbum());
  $('albums').replaceChildren(...cards, add);
  show('home');
}
$('plan-bar').onclick = () => openPlans();
$('a-back').onclick = () => renderHome();

/* ---------------- Planos ---------------- */
function openPlans(why) {
  $('plans-why').textContent = why || 'Escolha um plano para ter mais álbuns e mais fotos em cada um.';
  headline($('plans-title'), [{ t: 'Guarde mais ' }, { t: 'viagens', hl: true }], 100);
  const atual = plano().id;
  $('plan-cards').replaceChildren(...PLANOS.map((p, i) => {
    const c = document.createElement('div');
    c.className = 'plan-card' + (p.destaque ? ' best' : '') + (p.id === atual ? ' current' : '');
    c.style.setProperty('--i', i);
    const tag = p.id === atual ? '<span class="plan-tag">Seu plano</span>' : p.destaque ? '<span class="plan-tag hot">Mais escolhido</span>' : '';
    const btn = p.id === atual
      ? `<button class="btn btn-sm" disabled>${ic('check')}<span>Ativo</span></button>`
      : p.id === 'free'
        ? ''
        : `<button class="btn btn-sm btn-primary" ${ASSINATURA_ATIVA ? '' : 'disabled'}>${ASSINATURA_ATIVA ? 'Assinar' : 'Em breve'}</button>`;
    c.innerHTML = `${tag}
      <div class="plan-top"><strong>${p.nome}</strong><span class="plan-price">${p.preco}<small>${p.id === 'free' ? '' : '/mês'}</small></span></div>
      <ul>
        <li>${ic('album')}<span><b>${p.albuns}</b> álbuns</span></li>
        <li>${ic('image')}<span><b>${p.fotos}</b> fotos por álbum</span></li>
      </ul>${btn}`;
    return c;
  }));
  $('plans').hidden = false;
  document.body.style.overflow = 'hidden';
}
function closePlans() {
  $('plans').hidden = true;
  if ($('show').hidden && $('review').hidden) document.body.style.overflow = '';
}
$('plans-close').onclick = closePlans;
$('plans').addEventListener('click', (e) => { if (e.target.id === 'plans') closePlans(); });

/* ---------------- Carregando (barra) ---------------- */
function loading(on, text, pct) {
  $('loading').hidden = !on;
  if (text) $('load-text').textContent = text;
  if (pct != null) $('load-bar').style.width = pct + '%';
}

/* ---------------- Esperando a galeria ---------------- */
// No celular, depois de escolher as fotos a galeria fica "parada" uns segundos
// enquanto copia os arquivos. Mostramos um aviso pra pessoa não achar que travou.
let pickWatch = null;
function openPicker(input) {
  $('picking').hidden = false;
  clearTimeout(pickWatch);
  pickWatch = setTimeout(() => ($('picking').hidden = true), 90000);
  input.click();
}
function pickerDone() {
  clearTimeout(pickWatch);
  $('picking').hidden = true;
}
['file', 'file-one', 'file-more'].forEach((id) => {
  $(id).addEventListener('cancel', pickerDone); // navegadores novos avisam quando cancela
});
$('picking-cancel').onclick = pickerDone;
// a área de soltar é um <label>: o toque nela abre a galeria; só mostramos o aviso
$('dropzone').addEventListener('click', (e) => {
  if (state.photos.length >= maxFotos()) {
    e.preventDefault();
    if (!planoTopo()) openPlans(`Seu plano guarda até ${maxFotos()} fotos por álbum. Pra colocar mais, escolha um plano maior.`);
    return;
  }
  if (e.target.id === 'file') { $('picking').hidden = false; pickWatch = setTimeout(pickerDone, 90000); }
});

/* ---------------- Boas-vindas ---------------- */
function renderWelcome() {
  const n = state.names;
  setPlace($('w-place'));
  const parts = [{ t: n.length > 1 ? 'Bem-vindos, ' : 'Bem-vindo(a), ' }, ...namesParts(n)];
  parts[parts.length - 1] = { ...parts[parts.length - 1], t: parts[parts.length - 1].t + '!' };
  headline($('w-title'), parts, 500);
  const q = state.photos.length;
  $('w-sub').textContent = q
    ? `${q} ${q === 1 ? 'lembrança guardada' : 'lembranças guardadas'} aqui.`
    : 'Que tal guardar as fotos desse lugar?';
  $('w-enter').innerHTML = q ? ic('play') + '<span>Relembrar</span>' : ic('image') + '<span>Adicionar fotos</span>';
  show('welcome');
}
$('w-enter').onclick = () => {
  renderAlbum();
  show('album');
  if (state.photos.length) openShow(0, true);
};

/* ---------------- Lugar e nomes ---------------- */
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
    b.type = 'button'; b.innerHTML = ic('x'); b.setAttribute('aria-label', 'Remover ' + name);
    b.onclick = () => {
      li.classList.add('out');
      setTimeout(() => { draft.splice(i, 1); renderChips(); }, 280);
    };
    li.append(b);
    return li;
  }));
  canSave();
}
async function openSetup() {
  draft = [...state.names];
  const editing = !state.isNew;
  const hasAlbums = (await db.listAlbums()).length > 0;
  $('place-input').value = placeName();
  $('name-input').value = '';
  $('s-eyebrow').textContent = editing ? 'Seu álbum' : 'Novo álbum';
  $('s-save').textContent = editing ? 'Salvar' : 'Criar álbum';
  $('s-cancel').hidden = !editing && !hasAlbums;
  $('s-delete').hidden = !editing;
  headline($('s-title'), [{ t: editing ? 'Editar ' : 'Conta pra gente ' }, { t: editing ? 'seu álbum' : 'dessa viagem', hl: true }], 150);
  renderChips();
  show('setup');
}
$('name-input').addEventListener('input', canSave);
$('place-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('name-input').focus(); }
});
$('s-cancel').onclick = () => {
  if (state.isNew) return renderHome();
  renderAlbum(); show('album');
};
$('s-delete').onclick = async () => {
  if (!confirm(`Apagar o álbum "${placeName() || joinNames(state.names)}" e todas as fotos dele? Isso não pode ser desfeito.`)) return;
  await db.delAlbum(ALBUM);
  state.photos.forEach((p) => URL.revokeObjectURL(p.url));
  state.photos = []; ALBUM = null;
  toast('Álbum apagado');
  if ((await db.listAlbums()).length) renderHome();
  else newAlbum();
};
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
    await db.setMeta({ names: state.names, place: state.place, created: state.created, opened: Date.now() });
  } catch (err) {
    console.error(err);
    toast('Não deu pra salvar neste navegador. Saia do modo anônimo e tente de novo.');
    return;
  }
  const wasNew = state.isNew;
  state.isNew = false;
  requestPersist();
  document.title = (placeName() || 'Nosso Álbum') + ' · Nosso Álbum';
  renderAlbum();
  show('album');
  toast(wasNew ? 'Álbum criado! Agora escolha as fotos ✨' : 'Salvo! ✨');
};
$('a-edit').onclick = openSetup;

/* ---------------- Álbum ---------------- */
let editMode = false;
function tileButtons(onSwap, onDel) {
  const wrap = document.createElement('div');
  wrap.className = 'tile-tools';
  const s = document.createElement('button');
  s.className = 'tile-btn'; s.type = 'button'; s.innerHTML = ic('swap'); s.setAttribute('aria-label', 'Trocar foto');
  s.onclick = (e) => { e.stopPropagation(); onSwap(); };
  const d = document.createElement('button');
  d.className = 'tile-btn del'; d.type = 'button'; d.innerHTML = ic('trash'); d.setAttribute('aria-label', 'Remover foto');
  d.onclick = (e) => { e.stopPropagation(); onDel(); };
  wrap.append(s, d);
  return wrap;
}
function renderAlbum() {
  setPlace($('a-place'));
  const names = joinNames(state.names);
  if ($('a-names').getAttribute('aria-label') !== names) headline($('a-names'), namesParts(state.names), 100);
  const q = state.photos.length, max = maxFotos();
  if (!q) editMode = false;
  $('actions').hidden = !q;
  $('a-editmode').classList.toggle('on', editMode);
  $('a-editmode-t').textContent = editMode ? 'Pronto' : 'Trocar / remover';
  $('a-editmode').querySelector('use').setAttribute('href', editMode ? '#i-check' : '#i-swap');
  const full = q >= max;
  $('dz-count').textContent = `${Math.min(q, max)} de ${max} fotos`;
  $('dz-title').textContent = full ? (planoTopo() ? 'Álbum completo ✨' : 'Álbum completo · ver planos') : q ? 'Adicionar mais fotos' : 'Escolher fotos da galeria';
  $('dropzone').classList.toggle('full', full);
  $('dropzone').classList.toggle('upsell', full && !planoTopo());
  $('dropzone').querySelector('.dz-icon use').setAttribute('href', full ? (planoTopo() ? '#i-check' : '#i-crown') : '#i-plus');
  $('dropzone').classList.toggle('big', !q);
  $('file').disabled = full;
  $('gallery-hint').hidden = full;
  $('grid').classList.toggle('editing', editMode);
  $('grid').replaceChildren(...state.photos.map((p, i) => {
    const b = document.createElement('div');
    b.className = 'tile';
    b.tabIndex = 0;
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', 'Abrir foto ' + (i + 1));
    b.style.setProperty('--i', i);
    const img = document.createElement('img');
    img.src = p.url; img.loading = 'lazy'; img.alt = '';
    const n = document.createElement('span');
    n.className = 'tile-n'; n.textContent = i + 1;
    b.append(img, n);
    if (editMode) b.append(tileButtons(() => swapSaved(i), () => removeSaved(i)));
    b.onclick = () => (editMode ? null : openShow(i));
    return b;
  }));
}
$('a-editmode').onclick = () => {
  editMode = !editMode;
  renderAlbum();
  if (editMode) toast('Toque em ⇄ pra trocar ou na lixeira pra remover');
};

// trocar uma foto já guardada (mantém a posição dela)
let oneTarget = null;
function swapSaved(i) {
  oneTarget = async (file) => {
    loading(true, 'Trocando a foto…', 50);
    const p = state.photos[i];
    const rec = await compress(file);
    await db.putPhoto(p.id, rec, p.created);
    URL.revokeObjectURL(p.url);
    state.photos[i] = { ...p, url: toURL(rec) };
    loading(true, 'Foto trocada! ✨', 100);
    await sleep(400);
    loading(false);
    renderAlbum();
    if (!$('show').hidden) { buildDots(); go(i, 'fx-zoom'); }
    toast('Foto trocada');
  };
  openPicker($('file-one'));
}
async function removeSaved(i) {
  if (!confirm('Remover esta foto do álbum?')) return false;
  const [p] = state.photos.splice(i, 1);
  await db.delPhoto(p.id);
  URL.revokeObjectURL(p.url);
  renderAlbum();
  toast('Foto removida');
  return true;
}
$('file-one').onchange = async (e) => {
  const f = [...e.target.files].find(isImage);
  e.target.value = '';
  pickerDone();
  if (f && oneTarget) await oneTarget(f);
  oneTarget = null;
};

$('file').onchange = async (e) => {
  const files = [...e.target.files].filter(isImage);
  e.target.value = '';
  pickerDone();
  await startReview(files);
};
// arrastar e soltar (computador)
const dz = $('dropzone');
dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
dz.ondragleave = () => dz.classList.remove('drag');
dz.ondrop = (e) => {
  e.preventDefault(); dz.classList.remove('drag');
  startReview([...e.dataTransfer.files].filter(isImage));
};

/* ---------------- Confirmar fotos (antes da apresentação) ---------------- */
let pending = []; // [{rec, url}]
const room = () => maxFotos() - state.photos.length - pending.length;

async function prepare(files) {
  const free = room();
  if (free <= 0) { toast(`Seu plano guarda até ${maxFotos()} fotos por álbum`); return; }
  const sel = files.slice(0, free);
  loading(true, 'Preparando as fotos…', 0);
  for (let i = 0; i < sel.length; i++) {
    loading(true, `Preparando foto ${i + 1} de ${sel.length}…`, (i / sel.length) * 100);
    try {
      const rec = await compress(sel[i]);
      pending.push({ rec, url: toURL(rec) });
    } catch (err) { console.error(err); }
  }
  loading(true, 'Prontinho! ✨', 100);
  await sleep(350);
  loading(false);
  if (files.length > free) {
    toast(`Seu plano guarda ${maxFotos()} fotos por álbum — pegamos as primeiras ${free}.`);
  }
}
async function startReview(files) {
  if (!files.length) return;
  pending = [];
  await prepare(files);
  if (!pending.length) return;
  openReview();
}
function openReview() {
  $('review').hidden = false;
  document.body.style.overflow = 'hidden';
  $('review').scrollTop = 0;
  headline($('rv-title'), [{ t: 'Confira suas ' }, { t: 'fotos', hl: true }], 100);
  renderReview();
}
function closeReview() {
  $('review').hidden = true;
  document.body.style.overflow = '';
}
function renderReview() {
  const n = pending.length;
  const total = state.photos.length + n;
  $('rv-sub').textContent = `${n} ${n === 1 ? 'foto nova' : 'fotos novas'} · ${total} de ${maxFotos()} no álbum. Troque ou remova antes de confirmar.`;
  $('rv-ok-t').textContent = n ? 'Confirmar e assistir' : 'Confirmar';
  $('rv-ok').disabled = !n;
  const tiles = pending.map((p, i) => {
    const t = document.createElement('div');
    t.className = 'tile';
    t.style.setProperty('--i', i);
    const img = document.createElement('img');
    img.src = p.url; img.alt = '';
    const num = document.createElement('span');
    num.className = 'tile-n'; num.textContent = i + 1;
    t.append(img, num, tileButtons(
      () => {
        oneTarget = async (file) => {
          loading(true, 'Trocando a foto…', 60);
          const rec = await compress(file);
          URL.revokeObjectURL(pending[i].url);
          pending[i] = { rec, url: toURL(rec) };
          loading(false);
          renderReview();
          toast('Foto trocada');
        };
        openPicker($('file-one'));
      },
      () => {
        t.classList.add('out');
        setTimeout(() => {
          URL.revokeObjectURL(pending[i].url);
          pending.splice(i, 1);
          renderReview();
        }, 300);
      }
    ));
    return t;
  });
  const add = document.createElement('button');
  add.className = 'tile tile-add';
  add.type = 'button';
  add.style.setProperty('--i', n);
  if (room() > 0) {
    add.innerHTML = ic('plus') + `<span>Mais fotos</span><small>cabem ${room()}</small>`;
    add.onclick = () => openPicker($('file-more'));
    tiles.push(add);
  } else if (!planoTopo()) {
    add.classList.add('tile-lock');
    add.innerHTML = ic('crown') + `<span>Quer mais?</span><small>ver planos</small>`;
    add.onclick = () => openPlans(`Seu plano guarda até ${maxFotos()} fotos por álbum. Pra colocar mais, escolha um plano maior.`);
    tiles.push(add);
  }
  $('rv-grid').replaceChildren(...tiles);
}
$('file-more').onchange = async (e) => {
  const files = [...e.target.files].filter(isImage);
  e.target.value = '';
  pickerDone();
  if (!files.length) return;
  await prepare(files);
  renderReview();
};
$('rv-cancel').onclick = () => {
  if (pending.length && !confirm('Descartar essas fotos?')) return;
  pending.forEach((p) => URL.revokeObjectURL(p.url));
  pending = [];
  closeReview();
};
$('rv-ok').onclick = async () => {
  const list = pending;
  pending = [];
  closeReview();
  const start = state.photos.length;
  let ok = 0;
  for (let i = 0; i < list.length; i++) {
    loading(true, `Guardando foto ${i + 1} de ${list.length}…`, (i / list.length) * 100);
    try {
      const created = Date.now() + i;
      const id = await db.addPhoto(list[i].rec, created);
      state.photos.push({ id, url: list[i].url, created });
      ok++;
    } catch (err) { console.error(err); }
  }
  loading(true, 'Guardado no seu celular! ✨', 100);
  await sleep(600);
  loading(false);
  requestPersist();
  renderAlbum();
  if (ok < list.length) toast(`${list.length - ok} foto(s) não puderam ser salvas.`);
  if (ok) openShow(start, true); // abre com o cartão de título
};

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
    await sleep(250);
  }
}
$('a-save').onclick = () => saveToPhone(state.photos);
$('a-play').onclick = () => openShow(0, true);

/* ---------------- Apresentação ---------------- */
// 16 jeitos diferentes de uma foto entrar (sem repetir em sequência)
const EFEITOS = ['fx-zoom', 'fx-slide', 'fx-blur', 'fx-circle', 'fx-rotate', 'fx-wipe', 'fx-flip', 'fx-fade',
  'fx-zoomout', 'fx-rise', 'fx-diamond', 'fx-split', 'fx-blinds', 'fx-spin', 'fx-tilt', 'fx-curtain'];
// e 4 jeitos da foto anterior sair
const SAIDAS = ['out-fade', 'out-zoom', 'out-left', 'out-drop'];
const LEGENDAS = ['Que dia lindo ☀️', 'Lembra disso? 🥥', 'Momento perfeito 🌺', 'Pé na areia 🏝️', 'Água quentinha 🌊',
  'Bora voltar? 🌴', 'Só alegria 🍹', 'Cenário de filme 🎬', 'Paraíso 🐚', 'Vibe tropical 🍍'];
const sh = { i: 0, layer: 0, paused: false, timer: null, startedAt: 0, left: TEMPO_SLIDE, phase: 'photo', fxOrder: [] };

// embaralha a ordem dos efeitos para cada apresentação
function shuffleFx() {
  const a = [...EFEITOS];
  for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; }
  sh.fxOrder = a;
}
function openShow(i, withIntro = false) {
  if (!state.photos.length) return;
  $('show-title').querySelector('span').textContent = placeName() || joinNames(state.names);
  $('show').hidden = false;
  document.body.style.overflow = 'hidden';
  sh.paused = false;
  $('show').classList.remove('paused', 'ended');
  setPauseIcon();
  $('sh-end').hidden = true;
  shuffleFx();
  buildDots();
  startParticles();
  ['ly-a', 'ly-b'].forEach((id) => { $(id).className = 'layer'; $(id).style.transform = ''; });
  if (withIntro) playIntro(i);
  else go(i);
}
function closeShow() {
  clearTimeout(sh.timer);
  $('show').hidden = true;
  $('sh-intro').hidden = true;
  $('sh-end').hidden = true;
  $('particles').replaceChildren();
  document.body.style.overflow = '';
}
function playIntro(i) {
  sh.phase = 'intro';
  $('show').classList.add('intro-on');
  setPlace($('sh-intro-place'));
  headline($('sh-intro-names'), namesParts(state.names), 200);
  const q = state.photos.length;
  $('sh-intro-sub').textContent = `${q} ${q === 1 ? 'lembrança' : 'lembranças'} · ${new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase())}`;
  $('sh-intro').hidden = false;
  $('show-bg').style.backgroundImage = `url("${state.photos[i].url}")`;
  clearTimeout(sh.timer);
  sh.timer = setTimeout(() => {
    $('sh-intro').classList.add('leaving');
    setTimeout(() => {
      $('sh-intro').hidden = true;
      $('sh-intro').classList.remove('leaving');
      $('show').classList.remove('intro-on');
      go(i);
    }, 600);
  }, 2800);
}
// pontinhos discretos (no lugar das linhas do topo)
function buildDots() {
  const n = state.photos.length;
  $('dots').replaceChildren(...state.photos.map(() => document.createElement('i')));
  $('dots').classList.toggle('many', n > 12);
}
function setPauseIcon() {
  $('sh-pause').innerHTML = ic(sh.paused ? 'play' : 'pause');
  $('sh-pause').setAttribute('aria-label', sh.paused ? 'Continuar' : 'Pausar');
}
function restartRing() {
  const r = $('ring');
  r.style.animation = 'none'; void r.getBoundingClientRect();
  r.style.animation = '';
  r.style.setProperty('--dur', TEMPO_SLIDE + 'ms');
}
function go(i, forceFx, forceOut) {
  const n = state.photos.length;
  if (!n) return closeShow();
  if (i >= n && sh.phase === 'photo' && !sh.manual) return showEnd();
  sh.manual = false;
  sh.phase = 'photo';
  $('sh-end').hidden = true;
  $('show').classList.remove('ended');
  sh.i = ((i % n) + n) % n;

  // troca de camada: a nova entra com um efeito, a velha sai com outro
  const layers = [$('ly-a'), $('ly-b')];
  const next = layers[sh.layer ^ 1], cur = layers[sh.layer];
  next.querySelector('img').src = state.photos[sh.i].url;
  next.style.transform = '';
  next.className = 'layer';
  void next.offsetWidth;
  const fx = forceFx || sh.fxOrder[sh.i % sh.fxOrder.length];
  const kb = `kb${1 + (sh.i % 3)}`;
  next.className = `layer on ${fx} ${kb}`;
  // quando terminar de entrar, tira o efeito (assim arrastar com o dedo não repete a animação)
  next.onanimationend = (e) => {
    if (e.target === next && next.classList.contains('on')) next.className = `layer on ${kb}`;
  };
  const out = forceOut || SAIDAS[sh.i % SAIDAS.length];
  cur.style.transform = '';
  cur.className = cur.className.includes('on') ? 'layer out ' + out : 'layer';
  sh.layer ^= 1;
  $('show-bg').style.backgroundImage = `url("${state.photos[sh.i].url}")`;

  // legenda divertida
  const cap = $('sh-caption');
  cap.classList.remove('on'); void cap.offsetWidth;
  cap.innerHTML = `<b>${sh.i + 1}</b><span>de ${n}</span><em></em>`;
  cap.querySelector('em').textContent = LEGENDAS[sh.i % LEGENDAS.length];
  cap.classList.add('on');

  [...$('dots').children].forEach((d, k) => d.classList.toggle('on', k === sh.i));
  restartRing();

  sh.left = TEMPO_SLIDE;
  schedule();
}
function showEnd() {
  clearTimeout(sh.timer);
  sh.phase = 'end';
  $('show').classList.add('ended');
  $('sh-caption').classList.remove('on');
  headline($('sh-end-title'), [{ t: 'Que ' }, { t: 'viagem!', hl: true }], 150);
  $('sh-end').hidden = false;
  burst();
}
function burst() {
  const b = $('burst');
  const cores = ['#ffd15c', '#ff6b6b', '#4fd6c0', '#a6e86b', '#ff9eb0', '#fff'];
  b.replaceChildren(...Array.from({ length: 36 }, (_, k) => {
    const p = document.createElement('i');
    const ang = (k / 36) * Math.PI * 2;
    const dist = 120 + Math.random() * 140;
    p.style.setProperty('--x', Math.cos(ang) * dist + 'px');
    p.style.setProperty('--y', Math.sin(ang) * dist + 'px');
    p.style.setProperty('--r', Math.random() * 720 - 360 + 'deg');
    p.style.background = cores[k % cores.length];
    p.style.animationDelay = Math.random() * 0.15 + 's';
    return p;
  }));
}
function schedule() {
  clearTimeout(sh.timer);
  if (sh.paused || sh.phase !== 'photo') return;
  sh.startedAt = Date.now();
  sh.timer = setTimeout(() => go(sh.i + 1), sh.left);
}
function togglePause() {
  if (sh.phase !== 'photo') return;
  sh.paused = !sh.paused;
  $('show').classList.toggle('paused', sh.paused);
  setPauseIcon();
  if (sh.paused) {
    clearTimeout(sh.timer);
    sh.left = Math.max(300, sh.left - (Date.now() - sh.startedAt));
  } else schedule();
}
// passar com o dedo/botões: a foto desliza no sentido do gesto
function step(d) {
  if (sh.phase === 'intro') return;
  if (sh.phase === 'end') { if (d < 0) { sh.manual = true; go(state.photos.length - 1, 'fx-swipe-r', 'out-right'); } return; }
  if (d > 0 && sh.i === state.photos.length - 1) return showEnd();
  sh.manual = true;
  go(sh.i + d, d > 0 ? 'fx-swipe-l' : 'fx-swipe-r', d > 0 ? 'out-left' : 'out-right');
}

// partículas: folhinhas e brilhos flutuando
function startParticles() {
  const box = $('particles');
  box.replaceChildren(...Array.from({ length: 10 }, (_, k) => {
    const leaf = k % 2 === 0;
    const el = document.createElement('span');
    el.className = leaf ? 'pt leafy' : 'pt spark';
    el.innerHTML = leaf ? '<svg><use href="#leafC"/></svg>' : ic('sparkle');
    el.style.left = Math.random() * 100 + '%';
    el.style.setProperty('--dur', 9 + Math.random() * 9 + 's');
    el.style.setProperty('--delay', -Math.random() * 15 + 's');
    el.style.setProperty('--drift', (Math.random() * 120 - 60) + 'px');
    el.style.setProperty('--size', (leaf ? 18 + Math.random() * 18 : 8 + Math.random() * 10) + 'px');
    return el;
  }));
}

// toque duplo na foto = coraçãozinho
let lastTap = 0;
function heart(x, y) {
  const h = $('heart-pop');
  h.style.left = x + 'px'; h.style.top = y + 'px';
  h.classList.remove('on'); void h.offsetWidth; h.classList.add('on');
}

$('sh-close').onclick = closeShow;
$('sh-pause').onclick = togglePause;
$('sh-prev').onclick = () => step(-1);
$('sh-next').onclick = () => step(1);
['tap-l', 'tap-r'].forEach((id, k) => {
  $(id).onclick = (e) => {
    if (dragMoved) return;
    const now = Date.now();
    if (now - lastTap < 300) { heart(e.clientX, e.clientY); lastTap = 0; return; }
    lastTap = now;
    setTimeout(() => { if (lastTap === now) step(k ? 1 : -1); }, 300);
  };
});
$('sh-share').onclick = () => saveToPhone([state.photos[sh.i]]);
$('sh-swap').onclick = () => {
  if (!sh.paused) togglePause();
  swapSaved(sh.i);
};
$('sh-del').onclick = async () => {
  const i = sh.i;
  if (!(await removeSaved(i))) return;
  if (!state.photos.length) return closeShow();
  buildDots();
  sh.manual = true;
  go(Math.min(i, state.photos.length - 1), 'fx-zoomout', 'out-drop');
};
$('sh-again').onclick = () => { burst(); openShow(0, true); };
$('sh-album').onclick = closeShow;
document.addEventListener('keydown', (e) => {
  if ($('show').hidden) return;
  if (e.key === 'Escape') closeShow();
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === ' ') { e.preventDefault(); togglePause(); }
});

// arrastar: a foto acompanha o dedo e, ao soltar, passa pra próxima/anterior
let dragX = null, dragMoved = false;
$('show').addEventListener('touchstart', (e) => {
  if (sh.phase !== 'photo' || e.target.closest('.show-bottom, .show-top')) return;
  dragX = e.touches[0].clientX; dragMoved = false;
}, { passive: true });
$('show').addEventListener('touchmove', (e) => {
  if (dragX == null) return;
  const dx = e.touches[0].clientX - dragX;
  if (Math.abs(dx) > 8) dragMoved = true;
  const cur = [$('ly-a'), $('ly-b')][sh.layer];
  cur.classList.add('dragging');
  cur.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg) scale(${1 - Math.min(Math.abs(dx), 300) / 2500})`;
}, { passive: true });
$('show').addEventListener('touchend', (e) => {
  if (dragX == null) return;
  const dx = e.changedTouches[0].clientX - dragX;
  dragX = null;
  const cur = [$('ly-a'), $('ly-b')][sh.layer];
  cur.classList.remove('dragging');
  if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1);
  else cur.style.transform = '';
  setTimeout(() => { dragMoved = false; }, 50);
});

/* ---------------- Tema claro / escuro ---------------- */
function updateThemeBtn() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const b = $('theme-btn');
  b.innerHTML = '<span class="ic">' + ic(dark ? 'sun' : 'moon') + '</span>';
  b.setAttribute('aria-label', dark ? 'Mudar para tema claro' : 'Mudar para tema escuro');
  b.classList.toggle('on-sky', !$('welcome').hidden);
  document.querySelector('meta[name="theme-color"]').content = dark ? '#061612' : '#0b3b33';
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
  const albums = (await db.listAlbums()).sort((a, b) => (b.opened || b.created || 0) - (a.opened || a.created || 0));
  let startAt = 'welcome';
  if (LUGAR_KEY && albums.some((a) => a.album === LUGAR_KEY)) {
    await loadAlbum(LUGAR_KEY);              // chaveiro de um álbum que já existe
  } else if (LUGAR_KEY && albums.length < maxAlbuns()) {
    startAt = 'new';                          // chaveiro novo: cria o álbum desse lugar
  } else if (albums.length) {
    await loadAlbum(albums[0].album);         // abre o último álbum usado
    if (LUGAR_KEY) startAt = 'full';
  } else {
    startAt = 'new';
  }
  // a tela aparece enquanto as folhas da abertura se abrem
  await introOpening;
  if (startAt === 'new') await newAlbum(LUGAR_KEY || undefined);
  else if (startAt === 'full') {
    await renderHome();
    openPlans(`Você já tem ${albums.length} álbuns, o máximo do seu plano. Pra criar o álbum de ${LUGAR}, escolha um plano maior.`);
  } else renderWelcome();
})();
