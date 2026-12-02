// Tests unitaires de la logique du jeu (aucun navigateur ni serveur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  available, buildGame, makeChrono, pickWeighted, scoreChrono, scoreYear, seededRng, weight, yearBounds, GEN,
} from '../public/assets/game.js';
import { formatDate, stampDate, formatPlace, shuffle } from '../public/assets/common.js';

let nextId = 1;
const photo = (o = {}) => ({
  id: nextId++, year: null, month: null, day: null, approx: false, country: null, city: null,
  place: null, event: null, people: [], story: null, ...o,
});

const travel = [
  photo({ year: 2015, country: 'France', city: 'Paris' }),
  photo({ year: 2015, country: 'France', city: 'Lyon' }),
  photo({ year: 2018, country: 'Italie', city: 'Rome' }),
  photo({ year: 2019, country: 'Japon', city: 'Kyoto' }),
  photo({ year: 2026, country: 'Sénégal', city: 'Dakar', event: 'Voyage en Afrique' }),
  photo({ year: 2012, country: 'Portugal', city: 'Lisbonne', event: 'Vacances' }),
];
const family = [
  photo({ year: 1985, approx: true, event: 'Mariage', people: ['Anne', 'Paul'] }),
  photo({ year: 1988, event: 'Baptême', people: ['Léa'] }),
  photo({}),
];

test('formatage des dates et lieux', () => {
  assert.equal(formatDate({ year: 1985, month: 7, day: 14 }), '14 juillet 1985');
  assert.equal(formatDate({ year: 1985, month: 7, day: 1 }), '1er juillet 1985');
  assert.equal(formatDate({ year: 1985, approx: true }), 'vers 1985');
  assert.equal(formatDate({}), '');
  assert.equal(stampDate({ year: 2026, month: 11 }), 'NOV 2026');
  assert.equal(stampDate({ year: 1985, approx: true }), '~1985');
  assert.equal(formatPlace({ place: 'Tour Eiffel', city: 'Paris', country: 'France' }), 'Tour Eiffel, Paris, France');
});

test('shuffle garde les mêmes éléments', () => {
  const a = [1, 2, 3, 4, 5];
  assert.deepEqual(shuffle(a, seededRng(3)).sort(), a);
});

test('points de l\'année', () => {
  assert.deepEqual(scoreYear(1985, { year: 1985 }), { diff: 0, pts: 100 });
  assert.deepEqual(scoreYear(1987, { year: 1985 }), { diff: 2, pts: 50 });
  assert.deepEqual(scoreYear(1995, { year: 1985 }), { diff: 10, pts: 0 });
  // « vers 1985 » : 2 ans de tolérance.
  assert.equal(scoreYear(1987, { year: 1985, approx: true }).pts, 100);
  assert.equal(scoreYear(1988, { year: 1985, approx: true }).pts, 75);
});

test('points de la chronologie', () => {
  const ps = [{ id: 1, year: 2000 }, { id: 2, year: 1990 }, { id: 3, year: 2010 }, { id: 4, year: 1980 }];
  assert.deepEqual(scoreChrono([4, 2, 1, 3], ps), { correct: [4, 2, 1, 3], good: 4, pts: 100 });
  assert.equal(scoreChrono([2, 4, 1, 3], ps).pts, 50);
});

test('jeux disponibles selon les informations des photos', () => {
  assert.equal(available('where', travel), true);
  assert.equal(available('who', travel), false);
  assert.equal(available('who', family), true);
  assert.equal(available('chrono', family), false, 'seulement 2 années distinctes');
  assert.equal(available('chrono', travel), true);
  assert.equal(available('souvenirs', family), true);
  assert.equal(available('mixte', [photo({})]), false);
  assert.equal(available('souvenirs', []), false);
});

test('question « où » : la bonne réponse fait partie des choix, sans doublon', () => {
  const rng = seededRng(42);
  for (let i = 0; i < 50; i++) {
    const p = travel[i % travel.length];
    const q = GEN.where.make(p, travel, rng);
    assert.ok(q.choices.includes(q.answer));
    assert.equal(new Set(q.choices).size, q.choices.length);
    assert.ok(q.choices.length >= 2 && q.choices.length <= 4);
    if (q.kind === 'city') assert.equal(q.answer, p.city);
    else assert.equal(q.answer, p.country);
  }
});

test('question « qui » : les autres choix ne sont pas sur la photo', () => {
  const q = GEN.who.make(family[0], family, seededRng(1));
  assert.ok(family[0].people.includes(q.answer));
  for (const c of q.choices) if (c !== q.answer) assert.ok(!family[0].people.includes(c));
});

test('partie : 10 questions au plus, chaque photo une seule fois', () => {
  const pool = [...travel, ...family];
  for (let seed = 1; seed <= 20; seed++) {
    const qs = buildGame('mixte', pool, { rng: seededRng(seed) });
    assert.ok(qs.length > 0 && qs.length <= 10);
    const ids = qs.flatMap(q => (q.photos || [q.photo]).map(p => p.id));
    assert.equal(new Set(ids).size, ids.length, `photo répétée (graine ${seed})`);
  }
  assert.equal(buildGame('when', travel, { rng: seededRng(1) }).length, travel.length);
  assert.equal(buildGame('souvenirs', family).length, family.length);
});

test('chronologie : années toutes différentes', () => {
  const q = makeChrono(travel, new Set(), {}, seededRng(7));
  assert.ok(q.photos.length >= 3);
  assert.equal(new Set(q.photos.map(p => p.year)).size, q.photos.length);
  assert.equal(makeChrono(family), null);
});

test('révision : les photos ratées sortent plus souvent', () => {
  const [a, b] = [photo({}), photo({})];
  const stats = { [a.id]: { ok: 0, ko: 5 }, [b.id]: { ok: 5, ko: 0 } };
  assert.ok(weight(a, stats) > weight(b, stats));
  const rng = seededRng(9);
  let countA = 0;
  for (let i = 0; i < 500; i++) if (pickWeighted([a, b], new Set(), 1, stats, rng)[0] === a) countA++;
  assert.ok(countA > 450, `a tiré ${countA} fois sur 500`);
});

test('bornes du curseur d\'année', () => {
  assert.deepEqual(yearBounds(travel, 2026), { min: 2007, max: 2026 });
});
