// Le jeu.

const params = new URLSearchParams(location.search);
const K = params.get('k') || localStorage.getItem('pq_k');
const STATS_KEY = 'pq_stats_' + K;

const G = {
  info: null,         // { name, albums }
  albums: new Set(),  // albums choisis
  photos: [],
  game: null,
};

const GAMES = {
  souvenirs: { title: 'Souvenirs', icon: '🖼️', desc: 'Les photos défilent, on devine ensemble, puis on révèle. Sans score.' },
  mixte: { title: 'Partie mixte', icon: '🎲', desc: '10 questions de tous les types.' },
  where: { title: 'Où est-ce ?', icon: '🌍', desc: 'Retrouver la ville ou le pays.' },
  when: { title: 'Quelle année ?', icon: '📅', desc: 'Retrouver l\'année de la photo.' },
  chrono: { title: 'Chronologie', icon: '⏳', desc: 'Remettre 4 photos dans l\'ordre.' },
  event: { title: 'Quel événement ?', icon: '🎉', desc: 'Mariage, baptême, voyage… lequel ?' },
  who: { title: 'Qui est-ce ?', icon: '👤', desc: 'Retrouver qui est sur la photo.' },
};
const QUESTIONS_PER_GAME = 10;

const imgUrl = (p, thumb = false) => `img.php?id=${p.id}&k=${encodeURIComponent(K)}${thumb ? '&t=1' : ''}`;

// ---------------------------------------------------------------- Statistiques (révision)

function loadStats() {
  try { return JSON.parse(localStorage.getItem(STATS_KEY)) || {}; } catch { return {}; }
}

function recordStat(photo, ok) {
  const st = loadStats();
  const s = st[photo.id] || { ok: 0, ko: 0 };
  ok ? s.ok++ : s.ko++;
  st[photo.id] = s;
  localStorage.setItem(STATS_KEY, JSON.stringify(st));
}

// Les photos jamais vues ou souvent ratées reviennent plus souvent.
function weight(p, st) {
  const s = st[p.id];
  if (!s) return 3;
  return (s.ko + 1) / (s.ok + 1);
}

function pickWeighted(candidates, used, n = 1) {
  const st = loadStats();
  let pool = candidates.filter(p => !used.has(p.id));
  const out = [];
  while (out.length < n && pool.length) {
    const ws = pool.map(p => weight(p, st));
    let r = Math.random() * ws.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < pool.length - 1 && (r -= ws[i]) > 0) i++;
    out.push(pool[i]);
    pool = pool.filter((_, j) => j !== i);
  }
  return out;
}

// ---------------------------------------------------------------- Génération des questions

const distinct = arr => [...new Set(arr.filter(Boolean))];

function choicesFor(correct, others, n = 4) {
  return shuffle([correct, ...shuffle(others.filter(o => o !== correct)).slice(0, n - 1)]);
}

const GEN = {
  where: {
    can: (p, pool) =>
      (p.city && distinct(pool.map(x => x.city)).length >= 2) ||
      (p.country && distinct(pool.map(x => x.country)).length >= 2),
    make(p, pool) {
      const cities = distinct(pool.map(x => x.city));
      const countries = distinct(pool.map(x => x.country));
      const canCity = p.city && cities.length >= 2;
      const canCountry = p.country && countries.length >= 2;
      const useCity = canCity && (!canCountry || Math.random() < 0.6);
      if (useCity) {
        // De préférence des villes du même pays : on teste la ville, pas le pays.
        const same = shuffle(distinct(pool.filter(x => x.country === p.country).map(x => x.city)));
        const rest = shuffle(cities.filter(c => !same.includes(c)));
        const others = [...same, ...rest].filter(c => c !== p.city).slice(0, 3);
        return { type: 'choice', photo: p, prompt: 'Dans quelle ville ?', answer: p.city, choices: shuffle([p.city, ...others]) };
      }
      return { type: 'choice', photo: p, prompt: 'Dans quel pays ?', answer: p.country, choices: choicesFor(p.country, countries) };
    },
  },
  when: {
    can: p => !!p.year,
    make(p, pool) {
      const years = pool.filter(x => x.year).map(x => x.year);
      const now = new Date().getFullYear();
      return {
        type: 'year', photo: p, prompt: 'En quelle année ?',
        min: Math.min(...years) - 5, max: Math.min(now, Math.max(...years) + 5),
      };
    },
  },
  event: {
    can: (p, pool) => p.event && distinct(pool.map(x => x.event)).length >= 2,
    make: (p, pool) => ({
      type: 'choice', photo: p, prompt: 'Quel événement ?', answer: p.event,
      choices: choicesFor(p.event, distinct(pool.map(x => x.event))),
    }),
  },
  who: {
    can: (p, pool) => p.people.length > 0 && distinct(pool.flatMap(x => x.people)).some(n => !p.people.includes(n)),
    make(p, pool) {
      const answer = shuffle(p.people)[0];
      const absent = distinct(pool.flatMap(x => x.people)).filter(n => !p.people.includes(n));
      return {
        type: 'choice', photo: p, answer,
        prompt: p.people.length > 1 ? 'Qui est sur cette photo ? (une des personnes)' : 'Qui est sur cette photo ?',
        choices: shuffle([answer, ...shuffle(absent).slice(0, 3)]),
      };
    },
  },
};

// Chronologie : 4 photos d'années différentes.
function makeChrono(pool, used) {
  const byYear = new Map();
  for (const p of pickWeighted(pool.filter(p => p.year), used, Infinity)) {
    if (!byYear.has(p.year)) byYear.set(p.year, p);
  }
  if (byYear.size < 3) return null;
  const photos = shuffle([...byYear.values()].slice(0, 4));
  return { type: 'chrono', photos, prompt: 'Remettez ces photos dans l\'ordre, de la plus ancienne à la plus récente.' };
}

function canChrono(pool) {
  return distinct(pool.map(p => p.year)).length >= 3;
}

function available(game, pool) {
  if (!pool.length) return false;
  if (game === 'souvenirs') return true;
  if (game === 'chrono') return canChrono(pool);
  if (game === 'mixte') return Object.keys(GEN).some(t => available(t, pool)) || canChrono(pool);
  return pool.some(p => GEN[game].can(p, pool));
}

function makeQuestion(type, pool, used) {
  if (type === 'chrono') return makeChrono(pool, used);
  const [p] = pickWeighted(pool.filter(x => GEN[type].can(x, pool)), used);
  return p ? GEN[type].make(p, pool) : null;
}

function buildGame(mode, pool) {
  const used = new Set();
  const questions = [];
  const MIX = { where: 3, when: 3, event: 2, who: 2, chrono: 1 };
  for (let i = 0; i < QUESTIONS_PER_GAME * 3 && questions.length < QUESTIONS_PER_GAME; i++) {
    let type = mode;
    if (mode === 'mixte') {
      const types = Object.keys(MIX).filter(t => available(t, pool));
      const total = types.reduce((s, t) => s + MIX[t], 0);
      let r = Math.random() * total;
      type = types.find(t => (r -= MIX[t]) < 0) || types[0];
      // Pas deux chronologies d'affilée.
      if (type === 'chrono' && questions.at(-1)?.type === 'chrono') continue;
    }
    const q = makeQuestion(type, pool, used);
    if (!q) continue;
    (q.photos || [q.photo]).forEach(p => used.add(p.id));
    questions.push(q);
  }
  return questions;
}

// ---------------------------------------------------------------- Écrans

const main = $('#main');

async function start() {
  if (!K) return fatal('Ce lien n\'est pas valide. Demandez votre lien personnel.');
  try {
    G.info = await api('play', undefined, { k: K });
  } catch (err) {
    localStorage.removeItem('pq_k');
    return fatal(err.message === 'Lien invalide' ? 'Ce lien n\'est plus valide. Demandez un nouveau lien.' : err.message);
  }
  localStorage.setItem('pq_k', K);
  const saved = JSON.parse(localStorage.getItem('pq_albums_' + K) || 'null');
  const ids = G.info.albums.map(a => a.id);
  G.albums = new Set(saved ? saved.filter(id => ids.includes(id)) : ids);
  if (!G.albums.size) G.albums = new Set(ids);
  await loadPhotos();
  home();
}

function fatal(msg) {
  main.innerHTML = `<div class="center-box"><h1>Photoquiz</h1><p>${esc(msg)}</p></div>`;
}

async function loadPhotos() {
  G.photos = G.albums.size
    ? (await api('play_photos', undefined, { k: K, albums: [...G.albums].join(',') })).photos
    : [];
}

function home() {
  G.game = null;
  const albums = G.info.albums;
  main.innerHTML = `
    <div class="home">
      <h1>Bonjour ${esc(G.info.name)} !</h1>
      ${albums.length > 1 ? `
        <h2>Quelles photos ?</h2>
        <div class="album-cards">${albums.map(a => `
          <button class="album-card${G.albums.has(a.id) ? ' on' : ''}" data-id="${a.id}">
            <strong>${esc(a.name)}</strong>
            <span>${a.count} photo${a.count > 1 ? 's' : ''}</span>
            ${a.description ? `<small>${esc(a.description)}</small>` : ''}
          </button>`).join('')}
        </div>` : ''}
      ${albums.length ? '' : '<p>Aucun album pour l\'instant… revenez bientôt !</p>'}
      <h2>À quoi joue-t-on ?</h2>
      <div class="game-cards">${Object.entries(GAMES).map(([k, g]) => {
        const ok = available(k, G.photos);
        return `<button class="game-card" data-game="${k}" ${ok ? '' : 'disabled'}>
          <span class="icon">${g.icon}</span><strong>${g.title}</strong><small>${ok ? g.desc : 'Pas assez de photos renseignées.'}</small>
        </button>`;
      }).join('')}</div>
    </div>`;
  $$('.album-card').forEach(b => b.onclick = async () => {
    const id = +b.dataset.id;
    G.albums.has(id) ? G.albums.delete(id) : G.albums.add(id);
    localStorage.setItem('pq_albums_' + K, JSON.stringify([...G.albums]));
    await loadPhotos();
    home();
  });
  $$('.game-card').forEach(b => b.onclick = () => startGame(b.dataset.game));
}

function startGame(mode) {
  if (mode === 'souvenirs') {
    const order = pickWeighted(G.photos, new Set(), Infinity);
    G.game = { mode, questions: order.map(p => ({ type: 'souvenir', photo: p })), i: 0, score: 0, max: 0, results: [] };
  } else {
    G.game = { mode, questions: buildGame(mode, G.photos), i: 0, score: 0, max: 0, results: [] };
  }
  if (!G.game.questions.length) return home();
  showQuestion();
}

function topbar() {
  const g = G.game;
  const souv = g.mode === 'souvenirs';
  return `<div class="gamebar">
    <button class="link" id="quit">← Accueil</button>
    <span>${souv ? `${g.i + 1} / ${g.questions.length}` : `Question ${g.i + 1} / ${g.questions.length}`}</span>
    <span>${souv ? '' : `${g.score} pts`}</span>
  </div>`;
}

function preloadNext() {
  const next = G.game.questions[G.game.i + 1];
  if (next) (next.photos || [next.photo]).forEach(p => { new Image().src = imgUrl(p, !!next.photos); });
}

function showQuestion() {
  const g = G.game;
  const q = g.questions[g.i];
  if (q.type === 'chrono') return showChrono(q);

  main.innerHTML = `${topbar()}
    <div class="question">
      <div class="photo-wrap"><img class="photo" src="${imgUrl(q.photo)}" alt=""></div>
      <div class="answer-zone">
        ${q.prompt ? `<h2>${esc(q.prompt)}</h2>` : ''}
        <div id="answer"></div>
        <div id="reveal"></div>
      </div>
    </div>`;
  $('#quit').onclick = home;
  $('.photo').onclick = () => zoom(imgUrl(q.photo));
  const ans = $('#answer');

  if (q.type === 'souvenir') {
    ans.innerHTML = `<p class="muted">Où ? Quand ? Avec qui ? Prenez le temps d'en parler…</p>
      <button class="big" id="go">Révéler</button>`;
    $('#go').onclick = () => { ans.innerHTML = ''; reveal(q, null); };
  } else if (q.type === 'choice') {
    ans.innerHTML = `<div class="choices">${q.choices.map(c =>
      `<button class="choice" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
    $$('.choice', ans).forEach(b => b.onclick = () => {
      const ok = b.dataset.v === q.answer;
      $$('.choice', ans).forEach(x => {
        x.disabled = true;
        if (x.dataset.v === q.answer) x.classList.add('good');
      });
      if (!ok) b.classList.add('bad');
      reveal(q, ok ? 100 : 0, ok ? 'Bravo !' : `C'était : ${q.answer}`);
    });
  } else if (q.type === 'year') {
    const mid = Math.round((q.min + q.max) / 2);
    ans.innerHTML = `
      <div class="year-pick">
        <button class="round" data-d="-1">−</button>
        <output id="year-out">${mid}</output>
        <button class="round" data-d="1">+</button>
      </div>
      <input type="range" id="year" min="${q.min}" max="${q.max}" value="${mid}">
      <button class="big" id="go">Valider</button>`;
    const range = $('#year');
    const sync = () => { $('#year-out').textContent = range.value; };
    range.oninput = sync;
    $$('[data-d]', ans).forEach(b => b.onclick = () => { range.value = +range.value + +b.dataset.d; sync(); });
    $('#go').onclick = () => {
      const guess = +range.value;
      let diff = Math.abs(guess - q.photo.year);
      if (q.photo.approx) diff = Math.max(0, diff - 2);
      const pts = Math.max(0, 100 - 25 * diff);
      ans.innerHTML = `<p class="year-result">Vous : <strong>${guess}</strong> — Réponse : <strong>${formatDate(q.photo)}</strong></p>`;
      reveal(q, pts, diff === 0 ? 'Exactement !' : pts ? `À ${diff} an${diff > 1 ? 's' : ''} près` : 'Raté…');
    };
  }
  preloadNext();
}

function showChrono(q) {
  const order = [];  // ids dans l'ordre cliqué
  main.innerHTML = `${topbar()}
    <div class="chrono">
      <h2>${esc(q.prompt)}</h2>
      <p class="muted">Touchez les photos dans l'ordre. Touchez à nouveau pour annuler.</p>
      <div class="chrono-grid">${q.photos.map(p => `
        <div class="chrono-item" data-id="${p.id}">
          <img src="${imgUrl(p, true)}" alt="">
          <span class="rank"></span>
          <span class="when"></span>
        </div>`).join('')}
      </div>
      <div id="answer"><button class="big" id="go" disabled>Valider</button></div>
      <div id="reveal"></div>
    </div>`;
  $('#quit').onclick = home;
  const items = $$('.chrono-item');
  const paint = () => {
    items.forEach(el => {
      const i = order.indexOf(+el.dataset.id);
      $('.rank', el).textContent = i >= 0 ? i + 1 : '';
      el.classList.toggle('picked', i >= 0);
    });
    $('#go').disabled = order.length !== q.photos.length;
  };
  items.forEach(el => el.onclick = () => {
    if (el.classList.contains('done')) return zoom(imgUrl(q.photos.find(p => p.id === +el.dataset.id)));
    const id = +el.dataset.id;
    const i = order.indexOf(id);
    i >= 0 ? order.splice(i, 1) : order.push(id);
    paint();
  });
  $('#go').onclick = () => {
    const correct = q.photos.slice().sort((a, b) => a.year - b.year).map(p => p.id);
    let good = 0;
    items.forEach(el => {
      const id = +el.dataset.id;
      const p = q.photos.find(x => x.id === id);
      const ok = order.indexOf(id) === correct.indexOf(id);
      if (ok) good++;
      el.classList.add('done', ok ? 'good' : 'bad');
      $('.rank', el).textContent = correct.indexOf(id) + 1;
      $('.when', el).textContent = formatDate(p);
    });
    const pts = Math.round(100 * good / q.photos.length);
    $('#answer').innerHTML = '';
    reveal(q, pts, good === q.photos.length ? 'Parfait !' : `${good} sur ${q.photos.length} à la bonne place`);
  };
  preloadNext();
}

function infoCard(p) {
  const rows = [
    ['📍', formatPlace(p)], ['📅', formatDate(p)], ['🎉', p.event],
    ['👤', p.people.join(', ')],
  ].filter(r => r[1]);
  return `<div class="info">
    ${rows.map(([i, t]) => `<div><span>${i}</span> ${esc(t)}</div>`).join('')}
    ${p.story ? `<p class="story">${esc(p.story)}</p>` : ''}
    ${p.lat != null ? '<div class="map" id="map"></div>' : ''}
  </div>`;
}

function reveal(q, pts, msg) {
  const g = G.game;
  if (pts !== null) {
    g.score += pts;
    g.max += 100;
    g.results.push({ q, pts });
    (q.photos || [q.photo]).forEach(p => recordStat(p, pts >= 50));
  }
  const last = g.i >= g.questions.length - 1;
  $('#reveal').innerHTML = `
    ${msg ? `<p class="verdict ${pts >= 50 ? 'good' : 'bad'}">${esc(msg)}${pts ? ` <small>+${pts} pts</small>` : ''}</p>` : ''}
    ${q.photo ? infoCard(q.photo) : ''}
    <button class="big" id="next">${last ? (g.mode === 'souvenirs' ? 'Terminer' : 'Voir le score') : 'Suivante →'}</button>`;
  $('.gamebar span:last-child').textContent = g.mode === 'souvenirs' ? '' : `${g.score} pts`;
  if (q.photo?.lat != null && window.L) {
    const map = L.map('map', { scrollWheelZoom: false }).setView([q.photo.lat, q.photo.lon], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '© OpenStreetMap',
    }).addTo(map);
    L.marker([q.photo.lat, q.photo.lon]).addTo(map);
  }
  $('#next').onclick = () => {
    if (last) return g.mode === 'souvenirs' ? home() : endScreen();
    g.i++;
    showQuestion();
    window.scrollTo(0, 0);
  };
  $('#next').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function endScreen() {
  const g = G.game;
  const pct = g.max ? Math.round(100 * g.score / g.max) : 0;
  const msg = pct >= 90 ? 'Mémoire d\'éléphant ! 🐘' : pct >= 60 ? 'Très bien !' : pct >= 30 ? 'Pas mal !' : 'Les souvenirs reviendront…';
  main.innerHTML = `
    <div class="end">
      <h1>${g.score} / ${g.max} points</h1>
      <p class="big-msg">${msg}</p>
      <div class="recap">${g.results.map(r => {
        const p = r.q.photo || r.q.photos[0];
        return `<div class="recap-item ${r.pts >= 50 ? 'good' : 'bad'}">
          <img src="${imgUrl(p, true)}" alt=""><span>${r.pts >= 50 ? '✓' : '✗'}</span></div>`;
      }).join('')}</div>
      <div class="row center">
        <button class="big" id="again">Rejouer</button>
        <button class="big secondary" id="home">Accueil</button>
      </div>
    </div>`;
  $('#again').onclick = () => startGame(g.mode);
  $('#home').onclick = home;
}

function zoom(src) {
  const z = $('#zoom');
  $('img', z).src = src;
  z.classList.remove('hidden');
  z.onclick = () => z.classList.add('hidden');
}

start();
