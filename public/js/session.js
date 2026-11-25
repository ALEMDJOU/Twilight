// Planification de la séance du jour.
// Répartition fondée sur la recherche (Dunlosky et al., 2013 ; Roediger & Karpicke, 2006 ; Cepeda et al., 2006) :
//   40 % flashcards en répétition espacée, 40 % exercices (récupération active), 20 % leçons.
import { store, today, dayKey } from './store.js';
import { nextUnit, loadUnit, unitCached, cardIds, exerciseIds, proverbExerciseIds, getProverbs, unitMeta } from './content.js';
import { dueIds, addItem, pickDue } from './srs.js';

export const SPLIT = { cards: 0.4, exercise: 0.4, lesson: 0.2 };
// Durées moyennes estimées, servent à doser la séance.
const SEC_PER_CARD = 12, SEC_PER_EXERCISE = 45, MIN_PER_LESSON = 9;
// Exercices d'une unité (médiane des livres) quand l'unité n'est pas encore chargée.
const EX_PER_UNIT = 22;
// Plafonds par jour du calendrier (séances passées reprises comprises) :
//   3 proverbes au plus ; 30 cartes au plus, toutes séances confondues (révisions, nouvelles, proverbes) :
//   15 anglais → français (c:) et 15 français → anglais (r:).
export const MAX_PROVERBS_DAY = 3;
export const CARDS_PER_SIDE = 15;
const NEW_MIN = 5; // places gardées pour les nouvelles cartes de chaque sens, pour continuer à avancer
export const proverbsPerDay = () => Math.max(0, Math.min(MAX_PROVERBS_DAY, Number(store.state.settings.newProverbsPerDay) || 0));
const bookOf = uid => unitMeta(uid)?.book?.key;

export function budgets() {
  const m = store.state.settings.minutesPerDay;
  return { cards: m * SPLIT.cards * 60, exercise: m * SPLIT.exercise * 60, lesson: m * SPLIT.lesson * 60 };
}

// Le créneau « vocabulaire » alterne entre le vocabulaire et les collocations (deux livres complémentaires).
function vocabBook(i) {
  const track = store.state.settings.vocabTrack;
  const cycle = track === 'parallel' ? ['vocab_int', 'collocations', 'idioms', 'vocab_adv', 'idioms_pv'] : ['vocab_int', 'collocations', 'idioms', 'idioms_pv'];
  return cycle[i % cycle.length];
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

// Livres actifs : chaque séance quotidienne contient une unité de chacun d'eux.
// Vocabulaire avancé : en parallèle, ou à la place de l'intermédiaire quand celui-ci est terminé.
export function activeBooks() {
  const books = ['grammar', 'vocab_int', 'collocations', 'idioms', 'idioms_pv'];
  if (store.state.settings.vocabTrack === 'parallel') books.splice(2, 0, 'vocab_adv');
  else if (!nextUnit('vocab_int')) books[1] = 'vocab_adv';
  return books;
}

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
export function planFor(key) { return key ? store.state.days[key]?.plan || null : getPlan(); }

// Exercices réels d'une unité (faits, chargés, ou estimation).
function exercisesOf(uid) {
  return store.state.units[uid]?.total ?? unitCached(uid)?.exercises?.length ?? EX_PER_UNIT;
}

// Places de révision mélangée après n leçons totalisant `unitEx` exercices.
// Le temps de leçon non utilisé (moins de nouvelles unités) va aux révisions.
function reviewRoom(n, unitEx) {
  const b = budgets();
  const free = Math.max(0, b.lesson - n * MIN_PER_LESSON * 60);
  return Math.max(8, Math.round((b.exercise + free - unitEx * SEC_PER_EXERCISE) / SEC_PER_EXERCISE));
}

const unitSteps = uid => [{ type: 'lesson', uid, done: false }, { type: 'unit-ex', uid, done: false }];

export function getPlan() {
  const d = today();
  if (d.plan?.units) {
    const plan = d.plan;
    // Séance déjà créée : on ajoute les livres qui manquent (sans toucher aux étapes faites).
    const have = new Set(plan.units.map(bookOf));
    const missing = pickUnits(plan.units).filter(uid => !have.has(bookOf(uid)));
    if (missing.length && !plan.steps.every(st => st.done)) {
      const at = plan.steps.findIndex(st => st.type === 'review-ex');
      plan.steps.splice(at < 0 ? plan.steps.length : at, 0, ...missing.flatMap(unitSteps));
      plan.units.push(...missing);
      store.save();
    }
    return withListening(plan);
  }
  const warmDone = d.plan?.steps?.[0]?.done || false;
  const units = pickUnits();
  const steps = [{ type: 'warmup', done: warmDone }, ...units.flatMap(unitSteps)];
  steps.push({ type: 'review-ex', done: false });
  steps.push({ type: 'listening', done: false });
  steps.push({ type: 'stress', done: false });
  steps.push({ type: 'proverbs', done: false });
  steps.push({ type: 'cards', done: false });
  d.plan = { minutes: store.state.settings.minutesPerDay, units, steps, created: Date.now() };
  store.save();
  return d.plan;
}

// Les séances créées avant l'ajout de l'écoute reçoivent l'étape juste avant les proverbes.
function withListening(plan) {
  if (!plan.steps.some(s => s.type === 'listening') && !plan.steps.every(s => s.done)) {
    const at = plan.steps.findIndex(s => s.type === 'proverbs');
    plan.steps.splice(at < 0 ? plan.steps.length : at, 0, { type: 'listening', done: false });
    store.save();
  }
  // Idem pour l'accent tonique.
  if (!plan.steps.some(s => s.type === 'stress') && !plan.steps.every(s => s.done)) {
    const at = plan.steps.findIndex(s => s.type === 'proverbs');
    plan.steps.splice(at < 0 ? plan.steps.length : at, 0, { type: 'stress', done: false });
    store.save();
  }
  return plan;
}

export function resetPlan() { today().plan = null; return getPlan(); }

export function stepInfo(step) {
  switch (step.type) {
    case 'warmup': return { title: 'Échauffement', desc: 'Révise les cartes du jour avant d’apprendre du neuf.', method: 'cards', icon: 'cards' };
    case 'lesson': { const m = unitMeta(step.uid); return { title: `Leçon — ${m.title}`, desc: `${m.book.short} · Unité ${m.n}`, method: 'lesson', icon: 'book' }; }
    case 'unit-ex': { const m = unitMeta(step.uid); return { title: `Exercices — ${m.title}`, desc: `Pratique immédiate de l’unité ${m.n}`, method: 'exercise', icon: 'pencil' }; }
    case 'review-ex': return { title: 'Révision mélangée', desc: 'Exercices des unités passées, mélangés pour mieux retenir.', method: 'exercise', icon: 'target' };
    case 'listening': return { title: 'Écoute et prononciation', desc: 'Dictées, compréhension et phrases à répéter à voix haute.', method: 'exercise', icon: 'sound' };
    case 'stress': return { title: 'Accent tonique', desc: 'Choisis la syllabe à accentuer dans 10 mots.', method: 'exercise', icon: 'sound' };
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
  return exerciseIds(uid, unit);
}

export function reviewExercises(plan = getPlan()) {
  // Budget calculé sur le vrai nombre d'exercices des unités du jour.
  const max = reviewRoom(plan.units.length, plan.units.reduce((s, uid) => s + exercisesOf(uid), 0));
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
