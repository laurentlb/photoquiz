// Fonctions partagées entre le jeu et l'administration.

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];

async function api(action, body, params = {}) {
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

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// « 14 juillet 1985 », « juillet 1985 », « vers 1985 »…
function formatDate(p) {
  if (!p.year) return '';
  let s = '';
  if (p.month) {
    s = (p.day ? (p.day === 1 ? '1er' : p.day) + ' ' : '') + MONTHS[p.month - 1] + ' ';
  }
  s += p.year;
  return p.approx ? 'vers ' + s : s;
}

function formatPlace(p) {
  return [p.place, p.city, p.country].filter(Boolean).join(', ');
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function $(sel, root = document) { return root.querySelector(sel); }
function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
