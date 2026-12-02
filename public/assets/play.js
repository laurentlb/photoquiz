// Interface du jeu.
import { api, esc, formatDate, formatPlace, stampDate, $, $$ } from './common.js';
import { buildGame, available, scoreYear, scoreChrono, verdictFor, endMessage } from './game.js';
import { ICONS, postmark } from './icons.js';

const params = new URLSearchParams(location.search);
const K = params.get('k') ?? localStorage.getItem('pq_k') ?? '';
const SCOPE = K || 'public';
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

const GAMES = {
  souvenirs: { title: 'Souvenirs', desc: 'Les photos défilent, on en parle, puis on révèle. Sans score.' },
  mixte: { title: 'Partie mixte', desc: 'Dix questions, de tous les genres.' },
  where: { title: 'Où est-ce ?', desc: 'Retrouver la ville ou le pays.' },
  when: { title: 'Quelle année ?', desc: 'Dater la photo, à quelques années près.' },
  chrono: { title: 'Chronologie', desc: 'Remettre quatre photos dans l\'ordre.' },
  event: { title: 'Quel événement ?', desc: 'Mariage, baptême, voyage… lequel ?' },
  who: { title: 'Qui est-ce ?', desc: 'Retrouver qui est sur la photo.' },
};

const G = { info: null, albums: new Set(), photos: [], game: null };
const main = $('#main');

const imgUrl = (p, thumb = false) =>
  `img.php?id=${p.id ?? p}${K ? '&k=' + encodeURIComponent(K) : ''}${thumb ? '&t=1' : ''}`;
const tilt = () => (Math.random() * 3 - 1.5).toFixed(2);

// ---------------------------------------------------------------- Mémoire locale

const store = {
  get(key, def) {
    try { return JSON.parse(localStorage.getItem(`pq_${key}_${SCOPE}`)) ?? def; } catch { return def; }
  },
  set(key, v) { localStorage.setItem(`pq_${key}_${SCOPE}`, JSON.stringify(v)); },
};

function recordStat(photo, ok) {
  const st = store.get('stats', {});
  const s = st[photo.id] || { ok: 0, ko: 0 };
  ok ? s.ok++ : s.ko++;
  st[photo.id] = s;
  store.set('stats', st);
}

// ---------------------------------------------------------------- Démarrage

async function start() {
  try {
    G.info = await api('play', undefined, K ? { k: K } : {});
  } catch (err) {
    if (K && !params.get('k')) {
      // Lien mémorisé devenu invalide : on l'oublie et on montre les albums publics.
      localStorage.removeItem('pq_k');
      location.reload();
      return;
    }
    return fatal(err.message === 'Lien invalide'
      ? 'Ce lien n\'est plus valide. Demandez un nouveau lien à la personne qui vous l\'a envoyé.'
      : err.message);
  }
  if (K) localStorage.setItem('pq_k', K);
  const ids = G.info.albums.map(a => a.id);
  const saved = store.get('albums', null);
  G.albums = new Set((saved || ids).filter(id => ids.includes(id)));
  if (!G.albums.size && ids.length) G.albums = new Set([ids[0]]);
  await loadPhotos();
  home();
}

function fatal(msg) {
  main.innerHTML = `${masthead()}<div class="page"><p class="lead">${esc(msg)}</p></div>`;
}

async function loadPhotos() {
  G.photos = G.albums.size
    ? (await api('play_photos', undefined, { ...(K ? { k: K } : {}), albums: [...G.albums].join(',') })).photos
    : [];
}

function masthead() {
  return `<header class="masthead">
    <a class="brand" href="./${K && params.get('k') ? '?k=' + encodeURIComponent(K) : ''}">Photoquiz</a>
    <span class="brand-sub">carnet de souvenirs</span>
  </header>`;
}

// ---------------------------------------------------------------- Accueil

function home() {
  G.game = null;
  document.body.classList.remove('in-game');
  const { name, albums } = G.info;
  const visitor = !name;
  main.innerHTML = `${masthead()}
    <div class="page home">
      ${visitor ? `
        <section class="hero">
          <h1>Vos photos deviennent<br><em>un jeu de mémoire.</em></h1>
          <p class="lead">Où était-ce ? En quelle année ? Avec qui ? Retrouvez vos voyages et vos souvenirs
            de famille, seul ou à plusieurs autour d'une tablette.</p>
        </section>` : `
        <p class="greeting">Bonjour ${esc(name)},</p>`}

      <section>
        <h2 class="section-title">${visitor ? 'Essayez avec un album' : 'Les albums'}</h2>
        ${albums.length ? `<div class="albums">${albums.map(albumCard).join('')}</div>`
          : '<p class="lead">Aucun album pour l\'instant… revenez bientôt.</p>'}
      </section>

      <section class="${albums.length ? '' : 'hidden'}">
        <h2 class="section-title">À quoi joue-t-on ?</h2>
        <div class="tickets">${Object.entries(GAMES).map(([k, g]) => {
          const ok = available(k, G.photos);
          const best = store.get('best_' + k, null);
          return `<button class="ticket" data-game="${k}" ${ok ? '' : 'disabled'}>
            <span class="ticket-icon">${ICONS[k]}</span>
            <span class="ticket-body">
              <strong>${g.title}</strong>
              <small>${ok ? g.desc : 'Pas assez de photos renseignées dans ces albums.'}</small>
              ${ok && best ? `<span class="ticket-best">record : ${best} pts</span>` : ''}
            </span>
          </button>`;
        }).join('')}</div>
      </section>

      ${visitor ? `
        <section class="how">
          <h2 class="section-title">Comment ça marche</h2>
          <ol>
            <li><strong>On dépose ses photos.</strong> La date et le lieu sont lus automatiquement quand l'appareil les a enregistrés ;
              pour les vieilles photos scannées, on les complète à la main.</li>
            <li><strong>On les range en albums</strong> et l'on partage un lien secret : les parents voient les photos de famille,
              les amis celles des voyages.</li>
            <li><strong>On joue</strong>, et surtout on se raconte des histoires.</li>
          </ol>
        </section>` : ''}
    </div>`;

  $$('.album').forEach(b => b.onclick = async () => {
    const id = +b.dataset.id;
    if (G.albums.has(id) && G.albums.size === 1) return;
    G.albums.has(id) ? G.albums.delete(id) : G.albums.add(id);
    store.set('albums', [...G.albums]);
    await loadPhotos();
    home();
  });
  $$('.ticket').forEach(b => b.onclick = () => startGame(b.dataset.game));
}

function albumCard(a) {
  const on = G.albums.has(a.id);
  const covers = a.covers.slice(0, 3).reverse();
  return `<button class="album${on ? ' on' : ''}" data-id="${a.id}" aria-pressed="${on}">
    <span class="stack">${covers.map((id, i) =>
      `<img src="${imgUrl(id, true)}" alt="" loading="lazy" style="--r:${(i - covers.length + 1) * 7 + 2}deg">`).join('')
      || '<span class="stack-empty"></span>'}</span>
    <span class="album-name">${esc(a.name)}</span>
    <span class="album-meta">${a.count} photo${a.count > 1 ? 's' : ''}${a.public && G.info.name ? ' · public' : ''}</span>
    ${a.description ? `<span class="album-desc">${esc(a.description)}</span>` : ''}
  </button>`;
}

// ---------------------------------------------------------------- Partie

function startGame(mode) {
  const questions = buildGame(mode, G.photos, { stats: store.get('stats', {}) });
  if (!questions.length) return home();
  G.game = { mode, questions, i: 0, score: 0, max: 0, streak: 0, results: [] };
  document.body.classList.add('in-game');
  showQuestion();
}

function gamebar() {
  const g = G.game;
  const souv = g.mode === 'souvenirs';
  return `<div class="gamebar">
    <button class="link" id="quit">← Accueil</button>
    ${souv
      ? `<span class="counter">${g.i + 1} / ${g.questions.length}</span><span></span>`
      : `<ol class="dots" aria-label="Question ${g.i + 1} sur ${g.questions.length}">${g.questions.map((_, i) => {
          const r = g.results[i];
          return `<li class="${r ? (r.pts >= 50 ? 'good' : 'bad') : i === g.i ? 'current' : ''}"></li>`;
        }).join('')}</ol>
        <span class="score"><span id="score">${g.score}</span> <small>pts</small></span>`}
  </div>`;
}

function preloadNext() {
  const next = G.game.questions[G.game.i + 1];
  if (next) (next.photos || [next.photo]).forEach(p => { new Image().src = imgUrl(p, !!next.photos); });
}

/** Effet « tirage qui se développe » à l'apparition d'une photo. */
function develop(img) {
  const el = img.closest('.print');
  const done = () => requestAnimationFrame(() => el.classList.add('developed'));
  if (img.complete && img.naturalWidth) done();
  else img.addEventListener('load', done, { once: true });
}

function showQuestion() {
  const g = G.game;
  const q = g.questions[g.i];
  if (q.type === 'chrono') return showChrono(q);

  main.innerHTML = `${gamebar()}
    <div class="stage">
      <figure class="print" style="--tilt:${tilt()}deg">
        <div class="print-photo"><img src="${imgUrl(q.photo)}" alt="Photo à deviner"></div>
        <figcaption class="caption"></figcaption>
        <div class="stamp-slot"></div>
      </figure>
      <div class="side">
        ${q.prompt ? `<h2 class="prompt">${esc(q.prompt)}</h2>` : ''}
        ${q.hint ? `<p class="hint">${esc(q.hint)}</p>` : ''}
        <div id="answer"></div>
        <div id="reveal" aria-live="polite"></div>
      </div>
    </div>`;
  $('#quit').onclick = home;
  const img = $('.print img');
  develop(img);
  img.onclick = () => zoom(imgUrl(q.photo));
  const ans = $('#answer');

  if (q.type === 'souvenir') {
    ans.innerHTML = `<p class="hint">Où ? Quand ? Avec qui ? Prenez le temps d'en parler…</p>
      <button class="primary big" id="go">Révéler</button>`;
    $('#go').onclick = () => { ans.innerHTML = ''; reveal(q, null); };
  } else if (q.type === 'choice') {
    ans.innerHTML = `<div class="choices">${q.choices.map((c, i) =>
      `<button class="choice" data-v="${esc(c)}"><span class="key">${i + 1}</span><span class="label">${esc(c)}</span></button>`).join('')}</div>`;
    $$('.choice', ans).forEach(b => b.onclick = () => {
      const ok = b.dataset.v === q.answer;
      $$('.choice', ans).forEach(x => {
        x.disabled = true;
        if (x.dataset.v === q.answer) x.classList.add('good');
        else if (x !== b) x.classList.add('faded');
      });
      if (!ok) b.classList.add('bad');
      reveal(q, ok ? 100 : 0, ok ? verdictFor(100) : `Réponse : ${q.answer}`);
    });
  } else if (q.type === 'year') {
    const mid = Math.round((q.min + q.max) / 2);
    ans.innerHTML = `
      <div class="year-pick">
        <button class="round" data-d="-1" aria-label="Une année plus tôt">−</button>
        <output id="year-out" class="date-stamp">${mid}</output>
        <button class="round" data-d="1" aria-label="Une année plus tard">+</button>
      </div>
      <input type="range" id="year" class="ruler" min="${q.min}" max="${q.max}" value="${mid}" aria-label="Année">
      <div class="ruler-labels"><span>${q.min}</span><span>${q.max}</span></div>
      <button class="primary big" id="go">Valider</button>`;
    const range = $('#year');
    const sync = () => { $('#year-out').textContent = range.value; };
    range.oninput = sync;
    $$('[data-d]', ans).forEach(b => b.onclick = () => { range.value = +range.value + +b.dataset.d; sync(); });
    $('#go').onclick = () => {
      const guess = +range.value;
      const { diff, pts } = scoreYear(guess, q.photo);
      ans.innerHTML = `<p class="year-result">Votre réponse : <strong>${guess}</strong></p>`;
      const msg = diff === 0 ? 'Exactement !' : pts ? `À ${diff} an${diff > 1 ? 's' : ''} près.` : `C'était ${formatDate(q.photo)}.`;
      reveal(q, pts, msg);
    };
  }
  preloadNext();
}

function showChrono(q) {
  const order = [];
  main.innerHTML = `${gamebar()}
    <div class="chrono">
      <div class="chrono-head">
        <h2 class="prompt">${esc(q.prompt)}</h2>
        <p class="hint">${esc(q.hint)} : touchez les photos dans l'ordre.</p>
      </div>
      <div class="table">${q.photos.map(p => `
        <figure class="print small" data-id="${p.id}" style="--tilt:${(Math.random() * 6 - 3).toFixed(1)}deg">
          <div class="print-photo"><img src="${imgUrl(p, true)}" alt=""></div>
          <figcaption class="caption"></figcaption>
          <span class="sticker"></span>
        </figure>`).join('')}
      </div>
      <div id="answer"><button class="primary big" id="go" disabled>Valider</button></div>
      <div id="reveal" aria-live="polite"></div>
    </div>`;
  $('#quit').onclick = home;
  const items = $$('.table .print');
  items.forEach(el => develop($('img', el)));
  const paint = () => {
    items.forEach(el => {
      const i = order.indexOf(+el.dataset.id);
      $('.sticker', el).textContent = i >= 0 ? i + 1 : '';
      el.classList.toggle('picked', i >= 0);
    });
    $('#go').disabled = order.length !== q.photos.length;
  };
  items.forEach(el => el.onclick = () => {
    const id = +el.dataset.id;
    if (el.classList.contains('done')) return zoom(imgUrl(id));
    const i = order.indexOf(id);
    i >= 0 ? order.splice(i, 1) : order.push(id);
    paint();
  });
  $('#go').onclick = () => {
    const { correct, good, pts } = scoreChrono(order, q.photos);
    items.forEach(el => {
      const id = +el.dataset.id;
      const p = q.photos.find(x => x.id === id);
      el.classList.add('done', order.indexOf(id) === correct.indexOf(id) ? 'good' : 'bad');
      $('.sticker', el).textContent = correct.indexOf(id) + 1;
      $('.caption', el).textContent = formatDate(p);
    });
    // Les photos glissent à leur place.
    flip($('.table'), correct.map(id => items.find(el => +el.dataset.id === id)));
    $$('.caption', $('.table')).forEach(c => c.classList.add('written'));
    $('#answer').innerHTML = '';
    reveal(q, pts, good === q.photos.length ? 'Parfait !' : `${good} sur ${q.photos.length} à la bonne place.`);
  };
  preloadNext();
}

/** Réordonne les enfants avec une animation (technique FLIP). */
function flip(container, ordered) {
  const before = new Map(ordered.map(el => [el, el.getBoundingClientRect()]));
  ordered.forEach(el => container.appendChild(el));
  if (REDUCED) return;
  for (const el of ordered) {
    const a = before.get(el);
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (dx || dy) {
      el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }],
        { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }
}

function infoCard(p) {
  const rows = [['Lieu', formatPlace(p)], ['Date', formatDate(p)], ['Événement', p.event],
    ['Avec', p.people.join(', ')]].filter(r => r[1]);
  return `<div class="fiche">
    ${rows.length ? `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
    ${p.story ? `<p class="story">${esc(p.story)}</p>` : ''}
    ${p.lat != null ? '<div class="map" id="map"></div>' : ''}
    ${p.credit ? `<p class="credit">${p.creditUrl
      ? `<a href="${esc(p.creditUrl)}" target="_blank" rel="noopener">${esc(p.credit)}</a>` : esc(p.credit)}</p>` : ''}
  </div>`;
}

function animateNumber(el, from, to) {
  if (REDUCED || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = t => {
    const k = Math.min(1, (t - t0) / 700);
    el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  el.parentElement.classList.remove('bump');
  void el.offsetWidth;
  el.parentElement.classList.add('bump');
}

function reveal(q, pts, msg) {
  const g = G.game;
  const before = g.score;
  if (pts !== null) {
    g.score += pts;
    g.max += 100;
    g.results[g.i] = { q, pts };
    g.streak = pts >= 50 ? g.streak + 1 : 0;
    (q.photos || [q.photo]).forEach(p => recordStat(p, pts >= 50));
    animateNumber($('#score'), before, g.score);
    const dot = $$('.dots li')[g.i];
    if (dot) dot.className = pts >= 50 ? 'good' : 'bad';
  }

  // Légende manuscrite et tampon sur le tirage.
  const p = q.photo;
  if (p) {
    const cap = $('.stage .caption');
    cap.textContent = [p.city || p.place || p.country, formatDate(p)].filter(Boolean).join(' — ') || '…';
    cap.classList.add('written');
    $('.stamp-slot').innerHTML = postmark(p.city || p.country || p.event || 'Souvenir', stampDate(p), p.id);
    $('.stamp-slot').classList.add('stamped');
  }

  const last = g.i >= g.questions.length - 1;
  const good = pts !== null && pts >= 50;
  $('#reveal').innerHTML = `
    ${msg ? `<p class="verdict ${good ? 'good' : 'bad'}">${esc(msg)}
      ${pts ? `<span class="points">+${pts}</span>` : ''}</p>` : ''}
    ${g.streak >= 3 && good ? `<p class="streak">${g.streak} bonnes réponses de suite</p>` : ''}
    ${p ? infoCard(p) : ''}
    <button class="primary big" id="next">${last ? (g.mode === 'souvenirs' ? 'Terminer' : 'Voir le résultat') : 'Suivante →'}</button>`;

  if (p?.lat != null && window.L) {
    const map = L.map('map', { scrollWheelZoom: false, attributionControl: true }).setView([p.lat, p.lon], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    L.circleMarker([p.lat, p.lon], { radius: 7, color: '#a8402f', weight: 2, fillOpacity: .6 }).addTo(map);
  }
  $('#next').onclick = () => {
    if (last) return g.mode === 'souvenirs' ? home() : endScreen();
    g.i++;
    showQuestion();
    window.scrollTo(0, 0);
  };
  $('#next').focus({ preventScroll: true });
  if (matchMedia('(max-width: 800px)').matches) {
    $('#reveal').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
  }
}

function endScreen() {
  const g = G.game;
  const pct = g.max ? Math.round(100 * g.score / g.max) : 0;
  const best = store.get('best_' + g.mode, 0);
  const record = g.score > best;
  if (record) store.set('best_' + g.mode, g.score);
  main.innerHTML = `${masthead()}
    <div class="page end">
      <p class="eyebrow">${esc(GAMES[g.mode].title)} · fin de la partie</p>
      <h1 class="final-score"><span id="final">0</span> <small>points</small></h1>
      <p class="end-msg">${endMessage(pct)}</p>
      ${record && best ? '<p class="record">Nouveau record !</p>' : ''}
      <div class="recap">${g.results.filter(Boolean).map((r, i) => {
        const p = r.q.photo || r.q.photos[0];
        return `<figure class="print tiny ${r.pts >= 50 ? 'good' : 'bad'}" style="--tilt:${(Math.random() * 8 - 4).toFixed(1)}deg; --d:${i * 70}ms">
          <div class="print-photo"><img src="${imgUrl(p, true)}" alt=""></div>
          <span class="mark">${r.pts >= 50 ? '✓' : '✗'}</span>
        </figure>`;
      }).join('')}</div>
      <div class="row center">
        <button class="primary big" id="again">Rejouer</button>
        <button class="secondary big" id="home">Autre jeu</button>
      </div>
    </div>`;
  document.body.classList.remove('in-game');
  animateNumber($('#final'), 0, g.score);
  $('#again').onclick = () => startGame(g.mode);
  $('#home').onclick = home;
}

function zoom(src) {
  const z = $('#zoom');
  $('img', z).src = src;
  z.classList.remove('hidden');
  z.onclick = () => z.classList.add('hidden');
}

// Clavier : 1-4 pour répondre, Entrée pour continuer, Échap pour fermer le zoom.
document.addEventListener('keydown', e => {
  if (e.target.closest('input:not([type=range]), textarea')) return;
  if (e.key === 'Escape') return $('#zoom').classList.add('hidden');
  if (!G.game) return;
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= 4) $$('.choice:not(:disabled)')[n - 1]?.click();
  if (e.key === 'Enter' && !e.target.closest('button')) ($('#next') || $('#go'))?.click();
});

start();
