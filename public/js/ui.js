// Petits outils d'interface : création d'éléments, icônes, notifications, suivi du temps actif.
import { store, today } from './store.js';
import { speak, ttsAvailable } from './tts.js';

// append / replaceChildren ignorent null et false (pratique pour les éléments conditionnels).
for (const m of ['append', 'prepend', 'replaceChildren', 'before', 'after']) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...nodes) { return orig.apply(this, nodes.filter(n => n != null && n !== false)); };
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Mise en forme légère du contenu : **gras**, *italique*, ==surligné== (mot clé, ambre), ~~barré~~ (forme fautive).
export function rich(s) {
  return esc(s)
    .replace(/~~(.+?)~~/g, '<s>$1</s>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/==(.+?)==/g, '<mark>$1</mark>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
    .replace(/\n/g, '<br>');
}

const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  play: 'M8 5v14l11-7z',
  book: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5zM4 21.5A2.5 2.5 0 0 1 6.5 19H20v3H6.5',
  cards: 'M7 3h12a2 2 0 0 1 2 2v12M3 7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  sound: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  check: 'M20 6 9 17l-5-5',
  x: 'M18 6 6 18M6 6l12 12',
  flame: 'M12 2s5 4.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 1-3.5S9 11 10.5 11C10.5 7 12 2 12 2z',
  star: 'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  back: 'M19 12H5M11 18l-6-6 6-6',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z',
  quote: 'M7 7h4v4c0 3-2 5-4 6M15 7h4v4c0 3-2 5-4 6',
  target: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  pencil: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8',
  note: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5',
  save: 'M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
};

export function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true'); s.classList.add('icon');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name] || '');
  if (name === 'play' || name === 'star' || name === 'flame') p.setAttribute('fill', 'currentColor');
  s.append(p);
  return s;
}

export function speakBtn(text, label = 'Écouter') {
  if (!ttsAvailable() || !text) return null;
  return h('button', { class: 'speak', type: 'button', title: label, 'aria-label': label, onclick: e => {
    e.stopPropagation();
    const b = e.currentTarget;
    document.querySelectorAll('.speak.playing').forEach(x => x.classList.remove('playing'));
    b.classList.add('playing');
    speak(text, undefined, () => b.classList.remove('playing'));
  } }, icon('sound', 18));
}

export function applyTheme() {
  const t = store.state.settings.theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    const dark = isDark();
    btn.replaceChildren(icon(dark ? 'sun' : 'moon', 18));
    btn.title = dark ? 'Passer au thème clair' : 'Passer au thème sombre';
    btn.setAttribute('aria-label', btn.title);
  }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', isDark() ? '#12112A' : '#FBF7F2');
}

export function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}

export function toggleTheme() {
  store.state.settings.theme = isDark() ? 'light' : 'dark';
  document.documentElement.classList.add('theme-anim');
  applyTheme();
  setTimeout(() => document.documentElement.classList.remove('theme-anim'), 600);
  store.save();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme());

export function toast(msg, kind = '') {
  const t = h('div', { class: `toast ${kind}`, role: 'status' }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2600);
}

export function fmtMin(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/* ---------- Suivi du temps actif ---------- */
// Le temps n'est compté que si l'onglet est visible et qu'il y a eu une action dans les 2 dernières minutes.
let mode = null, lastActive = Date.now();
export function setMode(m) { mode = m; lastActive = Date.now(); }
export function getMode() { return mode; }
['pointerdown', 'keydown', 'scroll', 'pointermove'].forEach(ev => addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));
setInterval(() => {
  if (!mode || document.hidden || Date.now() - lastActive > 120000) return;
  today().time[mode] += 1;
  if (today().time[mode] % 15 === 0) store.save();
  document.dispatchEvent(new CustomEvent('tick'));
}, 1000);

// Ancrages des pages longues : barre collante de raccourcis vers les sections, avec la section en cours
// mise en évidence. On défile en JavaScript (le « # » de l'adresse sert déjà au routeur de l'application).
// entries : [[libellé, élément], …]
export function anchorNav(entries, { label = 'Aller à' } = {}) {
  const list = entries.filter(([, el]) => el);
  if (list.length < 3) return null;
  const nav = h('nav', { class: 'anchor-nav', 'aria-label': label });
  let lock = 0;
  // Allume un ancrage et le fait défiler horizontalement dans la barre (sans toucher au défilement de la page).
  const setOn = k => btns.forEach((b, i) => {
    b.classList.toggle('on', i === k);
    if (i === k && (b.offsetLeft < nav.scrollLeft || b.offsetLeft + b.offsetWidth > nav.scrollLeft + nav.clientWidth)) nav.scrollTo({ left: b.offsetLeft - 60, behavior: 'smooth' });
  });
  const btns = list.map(([text, el], i) => {
    el.classList.add('anchor-target');
    return h('button', { type: 'button', class: 'anchor-chip', onclick: () => {
      lock = Date.now() + 1000; setOn(i);
      if (el.tagName === 'DETAILS') el.open = true; // section repliable : on l'ouvre avant d'y aller
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } }, text);
  });
  nav.append(h('span', { class: 'anchor-label' }, label), ...btns);
  // Met en évidence la section en cours : la dernière dont le haut est passé sous la barre ;
  // en bas de page, la dernière visible (les dernières sections, courtes, n'atteignent jamais le haut).
  let raf = 0, misses = 0;
  const update = () => {
    raf = 0;
    // Barre retirée de la page (ou jamais affichée) : on arrête d'écouter le défilement.
    if (!nav.isConnected) { if (nav._done || ++misses > 1) removeEventListener('scroll', onScroll); return; }
    nav._done = true;
    if (Date.now() < lock) return;
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    let k = 0;
    list.forEach(([, el], i) => { const t = el.getBoundingClientRect().top; if (t <= 150 || (atEnd && t < innerHeight - 80)) k = i; });
    setOn(k);
  };
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
  addEventListener('scroll', onScroll, { passive: true });
  requestAnimationFrame(update);
  nav._disconnect = () => removeEventListener('scroll', onScroll);
  return nav;
}

// Génération de rendu : une vue asynchrone vérifie après chaque await qu'on n'a pas changé de page entre-temps.
export const route = { gen: 0 };
export function staleCheck() { const g = route.gen; return () => g !== route.gen; }

// Titre de page : dans les pages d'entraînement, le titre du module (h2 de .runner-head) devient le h1,
// y compris quand le module se redessine (nouvelle petite séance de cartes, etc.).
export function pageHeading(el) {
  const fix = () => el.querySelectorAll('.runner-head h2').forEach(t => {
    const h1 = h('h1', { class: t.className || null });
    h1.append(...t.childNodes);
    t.replaceWith(h1);
  });
  fix();
  new MutationObserver(fix).observe(el, { childList: true, subtree: true });
  return el;
}

// Bouton « remonter en haut », affiché quand on a défilé loin.
export function initBackToTop() {
  const btn = h('button', { class: 'to-top', type: 'button', title: 'Remonter en haut', 'aria-label': 'Remonter en haut', onclick: () => window.scrollTo({ top: 0, behavior: 'smooth' }) }, icon('arrow', 18));
  document.body.append(btn);
  const update = () => btn.classList.toggle('show', window.scrollY > 900);
  addEventListener('scroll', update, { passive: true });
  update();
}
