// Fonctions partagées entre le jeu et l'administration (et les tests).

export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_SHORT = ['JANV', 'FÉVR', 'MARS', 'AVR', 'MAI', 'JUIN', 'JUIL', 'AOÛT', 'SEPT', 'OCT', 'NOV', 'DÉC'];

export async function api(action, body, params = {}) {
  const qs = new URLSearchParams({ a: action, ...params });
  const opts = { headers: { 'X-Photoquiz': '1' } };
  if (body instanceof FormData) {
    opts.method = 'POST';
    opts.body = body;
  } else if (body !== undefined) {
    opts.method = 'POST';
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch('api.php?' + qs, opts);
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Réponse invalide du serveur (${res.status})`);
  }
  if (!res.ok || data.error) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** « 14 juillet 1985 », « juillet 1985 », « vers 1985 »… */
export function formatDate(p) {
  if (!p.year) return '';
  let s = '';
  if (p.month) {
    s = (p.day ? (p.day === 1 ? '1er' : p.day) + ' ' : '') + MONTHS[p.month - 1] + ' ';
  }
  s += p.year;
  return p.approx ? 'vers ' + s : s;
}

/** Date courte pour un tampon : « NOV 2026 », « 1985 », « ~1985 ». */
export function stampDate(p) {
  if (!p.year) return '';
  if (p.approx) return '~' + p.year;
  return (p.month ? MONTHS_SHORT[p.month - 1] + ' ' : '') + p.year;
}

export function formatPlace(p) {
  return [p.place, p.city, p.country].filter(Boolean).join(', ');
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
