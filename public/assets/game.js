// Logique du jeu, sans dépendance au navigateur : génération des questions et calcul des points.
// Le hasard (rng) et les statistiques sont passés en paramètre pour pouvoir tester.

import { shuffle } from './common.js';

export const QUESTIONS_PER_GAME = 10;

/** Poids pour le tirage : les photos jamais vues ou souvent ratées reviennent plus souvent. */
export function weight(photo, stats = {}) {
  const s = stats[photo.id];
  if (!s) return 3;
  return (s.ko + 1) / (s.ok + 1);
}

/** Tire n photos (sans remise, hors `used`), pondérées par `weight`. */
export function pickWeighted(candidates, used = new Set(), n = 1, stats = {}, rng = Math.random) {
  let pool = candidates.filter(p => !used.has(p.id));
  const out = [];
  while (out.length < n && pool.length) {
    const ws = pool.map(p => weight(p, stats));
    let r = rng() * ws.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < pool.length - 1 && (r -= ws[i]) > 0) i++;
    out.push(pool[i]);
    pool = pool.filter((_, j) => j !== i);
  }
  return out;
}

export const distinct = arr => [...new Set(arr.filter(Boolean))];

function choicesFor(correct, others, rng) {
  return shuffle([correct, ...shuffle(others.filter(o => o !== correct), rng).slice(0, 3)], rng);
}

/** Générateurs de questions à une photo : can(p, pool) et make(p, pool, rng). */
export const GEN = {
  where: {
    can: (p, pool) =>
      Boolean((p.city && distinct(pool.map(x => x.city)).length >= 2) ||
        (p.country && distinct(pool.map(x => x.country)).length >= 2)),
    make(p, pool, rng) {
      const cities = distinct(pool.map(x => x.city));
      const countries = distinct(pool.map(x => x.country));
      const canCity = p.city && cities.length >= 2;
      const canCountry = p.country && countries.length >= 2;
      if (canCity && (!canCountry || rng() < 0.6)) {
        // De préférence des villes du même pays : on teste la ville, pas le pays.
        const same = shuffle(distinct(pool.filter(x => x.country === p.country).map(x => x.city)), rng);
        const rest = shuffle(cities.filter(c => !same.includes(c)), rng);
        const others = [...same, ...rest].filter(c => c !== p.city).slice(0, 3);
        return { type: 'choice', kind: 'city', photo: p, prompt: 'Dans quelle ville ?', answer: p.city,
          choices: shuffle([p.city, ...others], rng) };
      }
      return { type: 'choice', kind: 'country', photo: p, prompt: 'Dans quel pays ?', answer: p.country,
        choices: choicesFor(p.country, countries, rng) };
    },
  },
  when: {
    can: p => Boolean(p.year),
    make: (p, pool) => ({ type: 'year', photo: p, prompt: 'En quelle année ?', ...yearBounds(pool) }),
  },
  event: {
    can: (p, pool) => Boolean(p.event) && distinct(pool.map(x => x.event)).length >= 2,
    make: (p, pool, rng) => ({
      type: 'choice', kind: 'event', photo: p, prompt: 'Quel événement ?', answer: p.event,
      choices: choicesFor(p.event, distinct(pool.map(x => x.event)), rng),
    }),
  },
  who: {
    can: (p, pool) => p.people.length > 0 && distinct(pool.flatMap(x => x.people)).some(n => !p.people.includes(n)),
    make(p, pool, rng) {
      const answer = shuffle(p.people, rng)[0];
      const absent = distinct(pool.flatMap(x => x.people)).filter(n => !p.people.includes(n));
      return {
        type: 'choice', kind: 'who', photo: p, answer,
        prompt: p.people.length > 1 ? 'Qui est sur cette photo ?' : 'Qui est-ce ?',
        hint: p.people.length > 1 ? 'Une des personnes présentes' : '',
        choices: shuffle([answer, ...shuffle(absent, rng).slice(0, 3)], rng),
      };
    },
  },
};

/** Bornes du curseur d'année : un peu de marge autour des photos de la sélection. */
export function yearBounds(pool, now = new Date().getFullYear()) {
  const years = pool.filter(x => x.year).map(x => x.year);
  return { min: Math.min(...years) - 5, max: Math.min(now, Math.max(...years) + 5) };
}

/** Chronologie : 3 ou 4 photos d'années différentes. */
export function makeChrono(pool, used = new Set(), stats = {}, rng = Math.random) {
  const byYear = new Map();
  for (const p of pickWeighted(pool.filter(p => p.year), used, Infinity, stats, rng)) {
    if (!byYear.has(p.year)) byYear.set(p.year, p);
  }
  if (byYear.size < 3) return null;
  return {
    type: 'chrono',
    photos: shuffle([...byYear.values()].slice(0, 4), rng),
    prompt: 'Dans quel ordre ?',
    hint: 'De la plus ancienne à la plus récente',
  };
}

export function available(game, pool) {
  if (!pool.length) return false;
  if (game === 'souvenirs') return true;
  if (game === 'chrono') return distinct(pool.map(p => p.year)).length >= 3;
  if (game === 'mixte') return ['where', 'when', 'event', 'who', 'chrono'].some(t => available(t, pool));
  return pool.some(p => GEN[game].can(p, pool));
}

const MIX = { where: 3, when: 3, event: 2, who: 2, chrono: 1 };

/** Construit une partie : liste de questions, sans réutiliser une photo. */
export function buildGame(mode, pool, { stats = {}, rng = Math.random, count = QUESTIONS_PER_GAME } = {}) {
  if (mode === 'souvenirs') {
    return pickWeighted(pool, new Set(), Infinity, stats, rng).map(photo => ({ type: 'souvenir', photo }));
  }
  const used = new Set();
  const questions = [];
  const types = mode === 'mixte' ? Object.keys(MIX).filter(t => available(t, pool)) : [mode];
  for (let i = 0; i < count * 4 && questions.length < count; i++) {
    let type = types[0];
    if (mode === 'mixte') {
      let r = rng() * types.reduce((s, t) => s + MIX[t], 0);
      type = types.find(t => (r -= MIX[t]) < 0) || types[0];
      if (type === 'chrono' && questions.at(-1)?.type === 'chrono') continue;
    }
    let q = null;
    if (type === 'chrono') {
      q = makeChrono(pool, used, stats, rng);
    } else {
      const [p] = pickWeighted(pool.filter(x => GEN[type].can(x, pool)), used, 1, stats, rng);
      q = p ? GEN[type].make(p, pool, rng) : null;
    }
    if (!q) {
      if (mode !== 'mixte') break;
      continue;
    }
    (q.photos || [q.photo]).forEach(p => used.add(p.id));
    questions.push(q);
  }
  return questions;
}

/** Points pour une année : 100 si exact, 25 de moins par année d'écart (±2 ans de tolérance si « environ »). */
export function scoreYear(guess, photo) {
  let diff = Math.abs(guess - photo.year);
  if (photo.approx) diff = Math.max(0, diff - 2);
  return { diff, pts: Math.max(0, 100 - 25 * diff) };
}

/** Points pour une chronologie : proportion de photos à la bonne place. */
export function scoreChrono(orderIds, photos) {
  const correct = photos.slice().sort((a, b) => a.year - b.year).map(p => p.id);
  const good = orderIds.filter((id, i) => correct[i] === id).length;
  return { correct, good, pts: Math.round(100 * good / photos.length) };
}

export function verdictFor(pts) {
  if (pts >= 100) return 'Bravo !';
  if (pts >= 70) return 'Presque !';
  if (pts >= 40) return 'Pas loin…';
  return 'Raté…';
}

export function endMessage(pct) {
  if (pct >= 90) return 'Une mémoire d\'éléphant.';
  if (pct >= 70) return 'Très beau voyage dans le temps.';
  if (pct >= 40) return 'De jolis souvenirs retrouvés.';
  return 'Les souvenirs reviendront… on rejoue ?';
}

/** Générateur pseudo-aléatoire déterministe (tests). */
export function seededRng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
