// Point d'entrée de Twilight : chargement, navigation par #/route.
import { store, streak } from './store.js';
import { initContent } from './content.js';
import { h, icon, setMode, getMode, applyTheme, toggleTheme, toast, initBackToTop, route as renderGen } from './ui.js';
import { stagger } from './fx.js';
import { dashboardView } from './views/dashboard.js';
import { todayView } from './views/today.js';
import { libraryView, unitView } from './views/library.js';
import { reviewView } from './views/review.js';
import { settingsView } from './views/settings.js';
import { stressView } from './views/stress.js';
import { BOOKS, unitList } from './content.js';
import { getPlan, dueSummary } from './session.js';

const ROUTES = {
  '': dashboardView,
  today: todayView,
  library: libraryView,
  unit: unitView,
  review: reviewView,
  stress: stressView,
  settings: settingsView,
};

const NAV = [
  ['', 'home', 'Accueil'],
  ['today', 'play', 'Séance'],
  ['library', 'book', 'Livres'],
  ['review', 'cards', 'Révisions'],
  ['stress', 'sound', 'Accent'],
  ['settings', 'gear', 'Réglages'],
];

const main = document.getElementById('main');

// Mise en page type Gmail : colonne de gauche (grand bouton « Séance du jour » + onglets avec compteurs),
// barre du haut avec menu, logo et recherche. Le menu réduit la colonne aux icônes (choix gardé).
const NAV_KEY = 'twilight-nav-collapsed';
function buildNav() {
  const nav = document.getElementById('nav');
  nav.replaceChildren(...NAV.map(([r, ic, label]) => h('a', { href: `#/${r}`, 'data-route': r, title: label },
    icon(ic, 20), h('span', { class: 'nav-label' }, label), h('span', { class: 'nav-count' }))));
  document.getElementById('compose').replaceChildren(icon('play', 22), h('span', { class: 'nav-label' }, 'Séance du jour'));
  const btn = document.getElementById('menu-toggle');
  btn.replaceChildren(icon('menu', 22));
  const setCollapsed = c => {
    document.body.classList.toggle('nav-collapsed', c);
    btn.setAttribute('aria-expanded', String(!c));
    btn.setAttribute('aria-label', c ? 'Agrandir le menu' : 'Réduire le menu');
    try { localStorage.setItem(NAV_KEY, c ? '1' : ''); } catch { /* stockage indisponible */ }
  };
  let saved = false;
  try { saved = localStorage.getItem(NAV_KEY) === '1'; } catch { /* stockage indisponible */ }
  setCollapsed(saved);
  btn.addEventListener('click', () => setCollapsed(!document.body.classList.contains('nav-collapsed')));
  buildSearch();
}

// Recherche (comme la barre de Gmail) : livres et unités par titre ou numéro ; flèches + Entrée au clavier.
function buildSearch() {
  const box = document.getElementById('search');
  const input = h('input', { type: 'search', id: 'search-input', autocomplete: 'off', spellcheck: 'false', placeholder: 'Rechercher une unité ou un livre',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'search-list', 'aria-autocomplete': 'list', 'aria-label': 'Rechercher une unité ou un livre' });
  const list = h('ul', { id: 'search-list', class: 'search-list', role: 'listbox', 'aria-label': 'Résultats', hidden: true });
  box.replaceChildren(h('label', { class: 'search-ic', for: 'search-input' }, icon('search', 20)), input, list);
  let items = [], sel = -1;
  const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const all = () => BOOKS.filter(b => b.key !== 'proverbs').flatMap(b => [{ label: b.title + (b.subtitle ? ' — ' + b.subtitle : ''), meta: 'Livre', href: `#/library/${b.key}` },
    ...unitList(b.key).filter(u => u.available).map(u => ({ label: u.title, meta: `${b.short} · Unité ${u.n}`, href: `#/unit/${u.id}`, n: String(u.n) }))])
    .concat([{ label: '150 Common English Proverbs', meta: 'Livre', href: '#/library/proverbs' }]);
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); sel = -1; };
  const paint = () => [...list.children].forEach((li, k) => { li.setAttribute('aria-selected', String(k === sel)); if (k === sel) input.setAttribute('aria-activedescendant', li.id); });
  const go = it => { if (!it) return; location.hash = it.href; input.value = ''; close(); input.blur(); };
  input.addEventListener('input', () => {
    const q = norm(input.value.trim());
    if (!q) return close();
    const words = q.split(/\s+/);
    items = all().filter(it => words.every(w => norm(it.label + ' ' + it.meta).includes(w) || it.n === w)).slice(0, 8);
    sel = items.length ? 0 : -1;
    list.replaceChildren(...(items.length ? items.map((it, k) => h('li', { id: `search-opt-${k}`, role: 'option', onmousedown: e => { e.preventDefault(); go(it); } },
      h('span', { class: 'search-label' }, it.label), h('span', { class: 'search-meta' }, it.meta)))
      : [h('li', { class: 'search-empty', role: 'option', 'aria-disabled': 'true' }, 'Aucun résultat')]));
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
    paint();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!items.length) return; e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(items[sel]); }
    else if (e.key === 'Escape') { input.value = ''; close(); }
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  // « / » place le curseur dans la recherche (raccourci de Gmail), sauf pendant une saisie.
  addEventListener('keydown', e => { if (e.key === '/' && !e.target.matches('input, textarea, select, [contenteditable]')) { e.preventDefault(); input.focus(); } });
}

// Compteurs de la colonne (comme les messages non lus) : étapes restantes du jour, cartes du jour.
function updateCounts() {
  const set = (route, n, label) => {
    const el = document.querySelector(`#nav a[data-route="${route}"] .nav-count`);
    if (!el) return;
    el.textContent = n ? String(n) : '';
    el.setAttribute('aria-label', n ? label : '');
  };
  try {
    const plan = getPlan();
    const left = plan.steps.filter(st => !st.done).length;
    set('today', left, `${left} étape${left > 1 ? 's' : ''} restante${left > 1 ? 's' : ''}`);
    const c = dueSummary().cards;
    set('review', c, `${c} carte${c > 1 ? 's' : ''} aujourd’hui`);
  } catch { /* contenu pas encore prêt */ }
}

function updateChrome(route) {
  let label = 'Accueil';
  document.querySelectorAll('#nav a').forEach(a => {
    const on = a.dataset.route === route || (route === 'unit' && a.dataset.route === 'library');
    a.classList.toggle('active', on);
    if (on) { a.setAttribute('aria-current', 'page'); label = a.textContent.trim(); } else a.removeAttribute('aria-current');
  });
  document.title = `${label} · Twilight`;
  const s = streak();
  const badge = document.getElementById('streak');
  const txt = `${s} jour${s > 1 ? 's' : ''} de suite (au moins 15 min par jour)`;
  // Série : texte visible court, phrase complète pour les lecteurs d'écran et en info-bulle.
  badge.replaceChildren(icon('flame', 16), h('span', { 'aria-hidden': 'true' }, `${s} jour${s > 1 ? 's' : ''}`), h('span', { class: 'sr-only' }, `Série : ${txt}`));
  badge.title = `Série : ${txt}`;
  badge.removeAttribute('aria-label');
  updateCounts();
}

async function render() {
  const gen = ++renderGen.gen;
  main._cleanup?.();
  main._cleanup = null;
  main.querySelectorAll('.anchor-nav').forEach(n => n._disconnect?.());
  setMode(null);
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const route = parts[0] || '';
  const view = ROUTES[route] || dashboardView;
  updateChrome(route);
  main.classList.remove('view-enter');
  void main.offsetWidth;
  main.classList.add('view-enter');
  try {
    await view(main, parts.slice(1));
    if (gen !== renderGen.gen) return; // une autre page a été demandée pendant le chargement
    stagger(main);
  } catch (e) {
    if (gen !== renderGen.gen) return;
    console.error(e);
    main.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Oups, une erreur est survenue.'), h('pre', { class: 'muted small' }, String(e.stack || e))));
  }
  main.focus({ preventScroll: true });
}

async function start() {
  await store.load();
  applyTheme();
  document.getElementById('theme-toggle').addEventListener('click', toggleTheme);
  await initContent();
  buildNav();
  initBackToTop();
  // Bandeau discret quand le serveur est arrêté : on continue hors ligne, la synchro se fera au retour.
  const banner = h('div', { class: 'offline-banner', hidden: true }, 'Mode hors ligne : ta progression est gardée dans ce navigateur et sera synchronisée dès que Twilight (le serveur) sera relancé.');
  document.body.prepend(banner);
  const syncBanner = () => { banner.hidden = store.online; };
  syncBanner();
  store.on(syncBanner);
  // Aucune voix anglaise locale : on explique comment l'installer pour la prononciation hors ligne.
  document.addEventListener('tts-missing', () => toast('Pas de voix anglaise installée : voir Réglages → Voix pour la prononciation hors ligne.', 'warn'));
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(reg => reg.active?.postMessage('sync')).catch(() => {});
  }
  addEventListener('hashchange', render);
  // Progression mise à jour par un autre onglet : on réaffiche la page, sauf en pleine leçon ou exercice.
  addEventListener('twilight-sync', () => { applyTheme(); if (!getMode()) render(); });
  addEventListener('beforeunload', () => store.save(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.save(true); });
  document.getElementById('loading')?.remove();
  render();
}

start().catch(e => {
  console.error(e);
  main.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Impossible de charger Twilight.'), h('p', {}, 'Lance l’application avec « Lancer Twilight.bat ».'), h('pre', { class: 'muted small' }, String(e))));
});
