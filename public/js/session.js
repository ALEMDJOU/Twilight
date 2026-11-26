// Planification de la séance du jour.
// Répartition fondée sur la recherche (Dunlosky et al., 2013 ; Roediger & Karpicke, 2006 ; Cepeda et al., 2006) :
//   40 % flashcards en répétition espacée, 40 % exercices (récupération active), 20 % leçons.
import { store, today, dayKey } from './store.js';
import { nextUnit, loadUnit, cardIds, exerciseIds, proverbExerciseIds, getProverbs, unitMeta } from './content.js';
import { dueIds, addItem, pickDue } from './srs.js';

export const SPLIT = { cards: 0.4, exercise: 0.4, lesson: 0.2 };
// Durées moyennes estimées, servent à doser la séance.
const SEC_PER_CARD = 12;
// Plafonds par jour du calendrier (séances passées reprises comprises) :
//   3 proverbes au plus ; 30 cartes au plus, toutes séances confondues (révisions, nouvelles, proverbes) :
//   15 anglais → français (c:) et 15 français → anglais (r:).
export const MAX_PROVERBS_DAY = 3;
// Séance : 20 questions au plus par série d'exercices, dictée de 5 phrases, essay de 100 mots au plus.
export const MAX_QUESTIONS = 20, DICTATION = 5, ESSAY_WORDS = 100;
export const CARDS_PER_SIDE = 15;
const NEW_MIN = 5; // places gardées pour les nouvelles cartes de chaque sens, pour continuer à avancer
export const proverbsPerDay = () => Math.max(0, Math.min(MAX_PROVERBS_DAY, Number(store.state.settings.newProverbsPerDay) || 0));
const bookOf = uid => unitMeta(uid)?.book?.key;

export function budgets() {
  const m = store.state.settings.minutesPerDay;
  return { cards: m * SPLIT.cards * 60, exercise: m * SPLIT.exercise * 60, lesson: m * SPLIT.lesson * 60 };
}

// Séances des jours précédents (14 derniers jours) qui ne sont pas terminées : on peut les reprendre.
const PENDING_DAYS = 14;
export function pendingDays() {
  const now = dayKey(), limit = new Date(); limit.setDate(limit.getDate() - PENDING_DAYS);
  const min = dayKey(limit);
  return Object.entries(store.state.days)
    .filter(([k, d]) => k < now && k >= min && d.plan?.steps?.some(s => !s.done && s.type !== 'warmup'))
    .map(([k, d]) => ({ key: k, plan: d.plan, left: d.plan.steps.filter(s => !s.done && s.type !== 'warmup').length }))
    .sort((a, b) => b.key.localeCompare(a.key));
}

// Unités prévues dans une séance passée non terminée : on ne les reprogramme pas aujourd'hui.
function reservedUnits() {
  const out = [];
  for (const p of pendingDays()) for (const s of p.plan.steps) if (s.type === 'lesson' && !s.done) out.push(s.uid);
  return out;
}

// Livres de la séance quotidienne : une unité de chacun. Le vocabulaire avancé n'y figure pas
// (il reste accessible dans la bibliothèque).
const DAILY_BOOKS = ['grammar', 'vocab_int', 'collocations', 'idioms', 'idioms_pv'];
export function activeBooks() { return DAILY_BOOKS; }

// Une unité (la suivante non étudiée) de chaque livre actif ; un livre terminé est simplement sauté.
function pickUnits(exclude = []) {
  const ex = [...exclude, ...reservedUnits()];
  const picked = [];
  for (const b of activeBooks()) {
    const u = nextUnit(b, [...ex, ...picked]);
    if (u) picked.push(u.id);
  }
  return picked;
}

// Jour dont on joue la séance : aujourd'hui, ou un jour passé repris.
export function dayRecord(key) { return key ? store.state.days[key] : today(); }
export function planFor(key) {
  if (!key) return getPlan();
  const p = store.state.days[key]?.plan;
  return p?.units ? migrate(p, false) : p || null;
}



const unitSteps = uid => [{ type: 'lesson', uid, done: false }, { type: 'unit-ex', uid, done: false }];

// Étapes fixes après les unités : révision mélangée, dictée, essay, proverbes, cartes.
const TAIL = ['review-ex', 'dictation', 'essay', 'proverbs', 'cards'];

export function getPlan() {
  const d = today();
  if (d.plan?.units) return migrate(d.plan, true);
  const warmDone = d.plan?.steps?.[0]?.done || false;
  const units = pickUnits();
  const steps = [{ type: 'warmup', done: warmDone }, ...units.flatMap(unitSteps), ...TAIL.map(type => ({ type, done: false }))];
  d.plan = { minutes: store.state.settings.minutesPerDay, units, steps, created: Date.now() };
  store.save();
  return d.plan;
}

// Séance déjà créée (aujourd'hui ou reprise) : on la met au format actuel sans toucher aux étapes faites.
//  - retire l'écoute, l'accent tonique et les unités de vocabulaire avancé pas encore faites ;
//  - ajoute la dictée et l'essay s'ils manquent ;
//  - pour aujourd'hui seulement, ajoute une unité des livres qui manquent.
function migrate(plan, isToday) {
  if (plan.steps.every(st => st.done)) return plan;
  const before = JSON.stringify(plan.steps);
  const dropUid = uid => !DAILY_BOOKS.includes(bookOf(uid));
  plan.steps = plan.steps.filter(st => st.done || !(st.type === 'listening' || st.type === 'stress' || (st.uid && dropUid(st.uid))));
  plan.units = plan.units.filter(uid => !dropUid(uid) || plan.steps.some(st => st.uid === uid));
  for (const type of ['dictation', 'essay']) {
    if (plan.steps.some(st => st.type === type)) continue;
    const at = plan.steps.findIndex(st => st.type === 'proverbs');
    plan.steps.splice(at < 0 ? plan.steps.length : at, 0, { type, done: false });
  }
  if (isToday) {
    const have = new Set(plan.units.map(bookOf));
    const missing = pickUnits(plan.units).filter(uid => !have.has(bookOf(uid)));
    if (missing.length) {
      const at = plan.steps.findIndex(st => st.type === 'review-ex');
      plan.steps.splice(at < 0 ? plan.steps.length : at, 0, ...missing.flatMap(unitSteps));
      plan.units.push(...missing);
    }
  }
  if (JSON.stringify(plan.steps) !== before) store.save();
  return plan;
}

export function resetPlan() { today().plan = null; return getPlan(); }

export function stepInfo(step) {
  switch (step.type) {
    case 'warmup': return { title: 'Échauffement', desc: 'Révise les cartes du jour avant d’apprendre du neuf.', method: 'cards', icon: 'cards' };
    case 'lesson': { const m = unitMeta(step.uid); return { title: `Leçon — ${m.title}`, desc: `${m.book.short} · Unité ${m.n}`, method: 'lesson', icon: 'book' }; }
    case 'unit-ex': { const m = unitMeta(step.uid); return { title: `Exercices — ${m.title}`, desc: `Pratique immédiate de l’unité ${m.n}`, method: 'exercise', icon: 'pencil' }; }
    case 'review-ex': return { title: 'Révision mélangée', desc: `${MAX_QUESTIONS} exercices au plus des unités passées, directement.`, method: 'exercise', icon: 'target' };
    case 'dictation': return { title: 'Dictée', desc: `Écoute et écris ${DICTATION} phrases de tes leçons.`, method: 'exercise', icon: 'sound' };
    case 'essay': return { title: 'Essay', desc: `Un court texte sur un sujet : ${ESSAY_WORDS} mots au plus.`, method: 'exercise', icon: 'pencil' };
    // Anciennes étapes (séances déjà terminées avant le changement).
    case 'listening': return { title: 'Écoute et prononciation', desc: '', method: 'exercise', icon: 'sound' };
    case 'stress': return { title: 'Accent tonique', desc: '', method: 'exercise', icon: 'sound' };
    case 'proverbs': return { title: 'Proverbes du jour', desc: `${proverbsPerDay()} nouveaux proverbes à découvrir (au plus ${MAX_PROVERBS_DAY} par jour).`, method: 'cards', icon: 'quote' };
    case 'cards': return { title: 'Flashcards', desc: 'Nouvelles cartes des leçons du jour et révisions restantes.', method: 'cards', icon: 'cards' };
  }
  return { title: step.type, desc: '', method: 'lesson', icon: 'book' };
}

// Quand une leçon est terminée, ses cartes et exercices entrent dans le planning.
export async function markLessonDone(uid) {
  const unit = await loadUnit(uid);
  const u = store.state.units[uid] || (store.state.units[uid] = {});
  if (!u.lessonDone) u.lessonDone = Date.now();
  for (const id of cardIds(uid, unit)) addItem(id, 0);
  store.save();
}

export function markUnitExercises(uid, right, total) {
  const u = store.state.units[uid] || (store.state.units[uid] = {});
  u.exDone = Date.now();
  u.right = right; u.total = total;
  store.save();
}

/* ---- Contenu de chaque étape (calculé au moment où l'étape commence) ---- */

const CARD_PREFIX = ['c:', 'r:'];
const isNew = id => (store.state.items[id]?.reps ?? 0) === 0 && !(store.state.items[id]?.last);

// Plafond quotidien des cartes, quelle que soit la séance (du jour, reprise, révisions libres, bibliothèque).
// Les cartes déjà servies aujourd'hui restent permises (une carte ratée peut revenir) sans compter deux fois.
// `ids` est rangé par priorité ; on renvoie au plus 15 cartes de chaque sens pour la journée.
export function capCards(ids) {
  const d = today();
  const seen = (d.cardsDay ||= { c: [], r: [] });
  const out = [];
  for (const id of ids) {
    const k = id.startsWith('r:') ? 'r' : id.startsWith('c:') ? 'c' : null;
    if (!k) { out.push(id); continue; }
    if (seen[k].includes(id)) { out.push(id); continue; }
    if (seen[k].length >= CARDS_PER_SIDE) continue;
    seen[k].push(id); out.push(id);
  }
  store.save();
  return out;
}
// Places restantes aujourd'hui pour un sens de carte.
export const cardsLeft = () => { const s = today().cardsDay || { c: [], r: [] }; return Math.max(0, CARDS_PER_SIDE - s.c.length) + Math.max(0, CARDS_PER_SIDE - s.r.length); };

// Ordre de priorité d'un sens : révisions (erreurs récentes, plus en retard), en gardant NEW_MIN places pour du neuf.
function prioritize(due, prefix) {
  const reviews = due.filter(id => id.startsWith(prefix) && !isNew(id));
  const fresh = due.filter(id => id.startsWith(prefix) && isNew(id));
  const room = CARDS_PER_SIDE - Math.min(NEW_MIN, fresh.length);
  const first = pickDue(reviews, room);
  const kept = new Set(first);
  return [...first, ...fresh, ...reviews.filter(id => !kept.has(id))];
}

export function warmupCards() {
  // Échauffement : seulement des révisions, au plus la moitié des places de chaque sens.
  const due = dueIds(CARD_PREFIX).filter(id => !isNew(id));
  const half = Math.ceil(CARDS_PER_SIDE / 2);
  return capCards([...pickDue(due.filter(id => id.startsWith('c:')), half), ...pickDue(due.filter(id => id.startsWith('r:')), half)]);
}

export async function unitExercises(uid) {
  const unit = await loadUnit(uid);
  return usefulExercises(exerciseIds(uid, unit), unit.exercises || []);
}

// Au plus MAX_QUESTIONS exercices d'une unité, les plus utiles : la production (écrire, corriger, compléter,
// remettre dans l'ordre) avant la reconnaissance (QCM, associations), au moins un exemple de chaque type,
// dans l'ordre du livre (progression de l'unité).
const USEFUL = { write: 4, fix: 4, gap: 3, order: 2, mcq: 1, match: 1 };
function usefulExercises(ids, exs) {
  if (ids.length <= MAX_QUESTIONS) return ids;
  const idx = ids.map((_, i) => i);
  const keep = new Set();
  for (const t of Object.keys(USEFUL)) { const i = idx.find(k => exs[k]?.t === t); if (i != null) keep.add(i); }
  // Puis par utilité ; à égalité, un exercice sur deux d'abord pour couvrir toute l'unité.
  const rest = idx.filter(i => !keep.has(i)).sort((a, b) => (USEFUL[exs[b]?.t] || 0) - (USEFUL[exs[a]?.t] || 0) || (a % 2) - (b % 2) || a - b);
  for (const i of rest) { if (keep.size >= MAX_QUESTIONS) break; keep.add(i); }
  return [...keep].sort((a, b) => a - b).map(i => ids[i]);
}

export function reviewExercises(plan = getPlan()) {
  // Budget calculé sur le vrai nombre d'exercices des unités du jour.
  const max = MAX_QUESTIONS;
  const todays = new Set(plan.units);
  const due = dueIds(['x:']).filter(id => !todays.has(id.split(':')[1]));
  // On choisit d'abord (erreurs récentes + plus en retard), puis on mélange.
  return interleave(pickDue(due, max));
}

// Mélange les exercices de sources différentes pour éviter les blocs d'un même sujet.
function interleave(ids) {
  const groups = new Map();
  for (const id of ids) {
    const k = id.split(':')[1];
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(id);
  }
  const out = [], lists = [...groups.values()];
  while (lists.some(l => l.length)) for (const l of lists) if (l.length) out.push(l.shift());
  return out;
}

// Nouveaux proverbes de la séance `d`. Le plafond compte sur le jour réel : reprendre une séance passée
// n'en ajoute pas si les 3 du jour sont déjà découverts.
export function introduceProverbs(d = today()) {
  const real = today();
  if (d.proverbsFrom == null) {
    const n = Math.max(0, Math.min(proverbsPerDay(), MAX_PROVERBS_DAY - (real.proverbsNew || 0)));
    d.proverbsFrom = store.state.proverbsIntroduced;
    store.state.proverbsIntroduced = Math.min(getProverbs().length, d.proverbsFrom + n);
    d.proverbsTo = store.state.proverbsIntroduced;
    real.proverbsNew = (real.proverbsNew || 0) + (d.proverbsTo - d.proverbsFrom);
  }
  // Anciennes séances (avant proverbsTo) : leurs proverbes sont ceux qui suivent proverbsFrom, plafonnés.
  const to = d.proverbsTo ?? Math.min(store.state.proverbsIntroduced, d.proverbsFrom + MAX_PROVERBS_DAY);
  const ids = [];
  for (let n = d.proverbsFrom + 1; n <= to; n++) {
    ids.push(`c:p:${n}`);
    addItem(`c:p:${n}`, 0);
    for (const x of proverbExerciseIds(n)) addItem(x, 2);
  }
  store.save();
  return capCards(ids.filter(id => (store.state.items[id]?.due ?? 0) <= Date.now()));
}

export function remainingCards() {
  const due = dueIds(CARD_PREFIX);
  return capCards([...prioritize(due, 'c:'), ...prioritize(due, 'r:')]);
}

export function dueSummary() {
  // Cartes réellement proposées aujourd'hui : plafonnées à 15 par sens (30 au total).
  const due = dueIds(CARD_PREFIX);
  const side = p => Math.min(due.filter(id => id.startsWith(p)).length, Math.max(0, CARDS_PER_SIDE - ((today().cardsDay || {})[p[0]]?.length || 0)));
  const cards = side('c:') + side('r:');
  const ex = dueIds(['x:']).length;
  return { cards, ex };
}
