// Administration : upload, éditeur de photos, albums, joueurs.
import { api, esc, formatDate, MONTHS, $, $$ } from './common.js';

/* global exifr */

const S = {
  photos: [],
  albums: [],
  players: [],
  selected: new Set(),
  lastClicked: null,
  filterAlbum: 'all',
  filterMissing: '',
};

const BIG = 2560;    // côté le plus long de la photo stockée
const THUMB = 480;   // miniature de l'éditeur

// ---------------------------------------------------------------- Démarrage

async function boot() {
  const st = await api('status');
  if (st.admin) return showApp();
  $('#login').classList.remove('hidden');
  $('#login-msg').textContent = st.needsSetup
    ? 'Première connexion : choisissez le mot de passe administrateur (8 caractères minimum).'
    : '';
  $('#login-pw').autocomplete = st.needsSetup ? 'new-password' : 'current-password';
  $('#login-form').onsubmit = async e => {
    e.preventDefault();
    try {
      await api(st.needsSetup ? 'setup' : 'login', { password: $('#login-pw').value });
      $('#login').classList.add('hidden');
      showApp();
    } catch (err) {
      $('#login-err').textContent = err.message;
    }
  };
}

async function showApp() {
  $('#app').classList.remove('hidden');
  $$('.tab').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $('#logout').onclick = async () => { await api('logout', {}); location.reload(); };
  $('#filter-album').onchange = e => { S.filterAlbum = e.target.value; S.selected.clear(); renderGrid(); renderPanel(); };
  $('#filter-missing').onchange = e => { S.filterMissing = e.target.value; renderGrid(); };
  $('#select-all').onclick = () => {
    const vis = visiblePhotos();
    const all = vis.length && vis.every(p => S.selected.has(p.id));
    S.selected = all ? new Set() : new Set(vis.map(p => p.id));
    renderGrid(); renderPanel();
  };
  $('#file-input').onchange = e => { uploadFiles([...e.target.files]); e.target.value = ''; };
  $('#album-new').onsubmit = async e => {
    e.preventDefault();
    await api('album_save', { name: $('#album-new-name').value });
    $('#album-new-name').value = '';
    await loadAll();
  };
  $('#player-new').onsubmit = async e => {
    e.preventDefault();
    await api('player_save', { name: $('#player-new-name').value });
    $('#player-new-name').value = '';
    await loadAll();
  };
  setupDrop();
  document.addEventListener('keydown', onKey);
  await loadAll();
}

function showTab(name) {
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tabpane').forEach(s => s.classList.toggle('hidden', s.id !== 'tab-' + name));
}

async function loadAll() {
  const [ph, al, pl] = await Promise.all([api('photos'), api('albums'), api('players')]);
  S.photos = ph.photos;
  S.albums = al.albums;
  S.players = pl.players;
  const known = new Set(S.photos.map(p => p.id));
  S.selected = new Set([...S.selected].filter(id => known.has(id)));
  renderAll();
}

async function reloadPhotos() {
  S.photos = (await api('photos')).photos;
  S.albums = (await api('albums')).albums;
  renderAll();
}

function renderAll() {
  renderFilter();
  renderDatalists();
  renderGrid();
  renderPanel();
  renderAlbums();
  renderPlayers();
}

// ---------------------------------------------------------------- Grille

function renderFilter() {
  const sel = $('#filter-album');
  const opts = [['all', `Toutes les photos (${S.photos.length})`],
    ['none', `Sans album (${S.photos.filter(p => !p.albums.length).length})`],
    ...S.albums.map(a => [String(a.id), `${a.name} (${a.count})${a.public ? ' · public' : ''}`])];
  if (!opts.some(o => o[0] === S.filterAlbum)) S.filterAlbum = 'all';
  sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  sel.value = S.filterAlbum;
}

function visiblePhotos() {
  return S.photos.filter(p => {
    if (S.filterAlbum === 'none' && p.albums.length) return false;
    if (S.filterAlbum !== 'all' && S.filterAlbum !== 'none' && !p.albums.includes(+S.filterAlbum)) return false;
    if (S.filterMissing === 'date' && p.year) return false;
    if (S.filterMissing === 'place' && (p.country || p.city || p.place)) return false;
    if (S.filterMissing === 'event' && p.event) return false;
    return true;
  });
}

function renderGrid() {
  const vis = visiblePhotos();
  $('#photo-count').textContent = `${vis.length} photo${vis.length > 1 ? 's' : ''}`
    + (S.selected.size ? ` · ${S.selected.size} sélectionnée${S.selected.size > 1 ? 's' : ''}` : '');
  $('#grid-empty').classList.toggle('hidden', vis.length > 0);
  const grid = $('#grid');
  grid.innerHTML = vis.map(p => {
    const missing = [];
    if (!p.year) missing.push('date');
    if (!p.country && !p.city && !p.place) missing.push('lieu');
    return `<div class="thumb${S.selected.has(p.id) ? ' selected' : ''}" data-id="${p.id}">
      <img loading="lazy" src="img.php?id=${p.id}&t=1" alt="">
      ${missing.length ? `<span class="badge">sans ${missing.join(' ni ')}</span>` : ''}
      <span class="caption">${esc(formatDate(p) || '')}${p.year && (p.city || p.country) ? ' · ' : ''}${esc(p.city || p.country || '')}</span>
    </div>`;
  }).join('');
  grid.onclick = e => {
    const el = e.target.closest('.thumb');
    if (!el) return;
    clickPhoto(+el.dataset.id, e);
  };
}

function clickPhoto(id, e) {
  if (e.shiftKey && S.lastClicked !== null) {
    const ids = visiblePhotos().map(p => p.id);
    const [a, b] = [ids.indexOf(S.lastClicked), ids.indexOf(id)].sort((x, y) => x - y);
    if (a >= 0) ids.slice(a, b + 1).forEach(i => S.selected.add(i));
  } else if (e.ctrlKey || e.metaKey) {
    S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id);
  } else {
    S.selected = new Set([id]);
  }
  S.lastClicked = id;
  renderGrid();
  renderPanel();
}

function onKey(e) {
  if (e.target.closest('input, textarea, select')) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); savePanel(true); }
    return;
  }
  if (S.selected.size !== 1 || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
  moveSelection(e.key === 'ArrowRight' ? 1 : -1);
}

function moveSelection(delta) {
  const ids = visiblePhotos().map(p => p.id);
  const i = ids.indexOf([...S.selected][0]);
  const next = ids[i + delta];
  if (next === undefined) return false;
  S.selected = new Set([next]);
  S.lastClicked = next;
  renderGrid();
  renderPanel();
  $(`.thumb[data-id="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  return true;
}

// ---------------------------------------------------------------- Éditeur

const FIELDS = [
  ['year', 'Année', 'number'], ['month', 'Mois', 'month'], ['day', 'Jour', 'number'],
  ['country', 'Pays', 'text', 'dl-country'], ['city', 'Ville', 'text', 'dl-city'],
  ['place', 'Lieu précis', 'text'], ['event', 'Événement', 'text', 'dl-event'],
  ['people', 'Personnes', 'text'], ['story', 'Anecdote', 'textarea'],
  ['credit', 'Crédit (auteur, licence)', 'text'], ['credit_url', 'Lien vers la source', 'url'],
];

function renderDatalists() {
  for (const k of ['country', 'city', 'event']) {
    const vals = [...new Set(S.photos.map(p => p[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    $('#dl-' + k).innerHTML = vals.map(v => `<option value="${esc(v)}">`).join('');
  }
}

function knownPeople() {
  return [...new Set(S.photos.flatMap(p => p.people))].sort((a, b) => a.localeCompare(b, 'fr'));
}

function commonValue(photos, k) {
  const vals = photos.map(p => k === 'people' ? p.people.join(', ') : k === 'credit_url' ? p.creditUrl : p[k]);
  return vals.every(v => v === vals[0]) ? { value: vals[0] } : { mixed: true };
}

function renderPanel() {
  const panel = $('#panel');
  const sel = S.photos.filter(p => S.selected.has(p.id));
  if (!sel.length) {
    panel.innerHTML = `<p class="muted">Cliquez sur une photo pour la décrire.<br><br>
      Ctrl+clic ou Maj+clic : sélectionner plusieurs photos et les décrire d'un coup (pratique pour un voyage ou une pellicule).<br><br>
      ← → : photo précédente / suivante.<br>Ctrl+Entrée : enregistrer et passer à la suivante.</p>`;
    return;
  }
  const one = sel.length === 1 ? sel[0] : null;
  const field = ([k, label, type, list]) => {
    const c = commonValue(sel, k);
    const v = c.mixed ? '' : (c.value ?? '');
    const ph = c.mixed ? 'placeholder="(plusieurs valeurs)"' : '';
    let input;
    if (type === 'textarea') {
      input = `<textarea data-k="${k}" rows="3" ${ph}>${esc(v)}</textarea>`;
    } else if (type === 'month') {
      input = `<select data-k="${k}">
        <option value="">${c.mixed ? '(plusieurs)' : '—'}</option>
        ${MONTHS.map((m, i) => `<option value="${i + 1}"${!c.mixed && v === i + 1 ? ' selected' : ''}>${m}</option>`).join('')}
      </select>`;
    } else {
      input = `<input data-k="${k}" type="${type}" value="${esc(v)}" ${ph} ${list ? `list="${list}"` : ''}>`;
    }
    return `<label class="f-${k}"><span>${label}</span>${input}</label>`;
  };
  const approx = commonValue(sel, 'approx');
  const peopleChips = knownPeople().map(n =>
    `<button type="button" class="chip" data-person="${esc(n)}">${esc(n)}</button>`).join('');

  panel.innerHTML = `
    ${one
      ? `<img class="preview" src="img.php?id=${one.id}" alt="">
         <p class="muted small">${esc(one.name || '')} · ${one.w}×${one.h}${one.lat != null ? ` · GPS ${one.lat.toFixed(4)}, ${one.lon.toFixed(4)}` : ''}</p>`
      : `<div class="preview-multi">${sel.slice(0, 8).map(p => `<img src="img.php?id=${p.id}&t=1" alt="">`).join('')}</div>
         <p><strong>${sel.length} photos sélectionnées.</strong> Seuls les champs modifiés seront appliqués à toutes.</p>`}
    <form id="edit-form">
      <div class="date-row">${FIELDS.slice(0, 3).map(field).join('')}
        <label class="f-approx"><span>Environ</span><input type="checkbox" data-k="approx"
          ${!approx.mixed && approx.value ? 'checked' : ''}></label>
      </div>
      ${FIELDS.slice(3).map(field).join('')}
      ${peopleChips ? `<div class="chips">${peopleChips}</div>` : ''}
      <fieldset class="album-checks"><legend>Albums</legend>
        ${S.albums.map(a => {
          const n = sel.filter(p => p.albums.includes(a.id)).length;
          const state = n === 0 ? 'none' : n === sel.length ? 'all' : 'some';
          return `<label><input type="checkbox" data-album="${a.id}" data-initial="${state}"
            ${state === 'all' ? 'checked' : ''}> ${esc(a.name)}</label>`;
        }).join('') || '<span class="muted">Créez d\'abord un album (onglet Albums).</span>'}
      </fieldset>
      <div class="row">
        <button type="submit">Enregistrer</button>
        ${one ? '<button type="button" id="save-next" class="secondary">Enregistrer et suivante</button>' : ''}
        <span class="spacer"></span>
        <button type="button" id="delete" class="danger">Supprimer</button>
      </div>
      <p id="save-msg" class="muted small"></p>
    </form>`;

  const form = $('#edit-form');
  if (approx.mixed) $('[data-k="approx"]', form).indeterminate = true;
  $$('[data-album]', form).forEach(cb => { if (cb.dataset.initial === 'some') cb.indeterminate = true; });
  form.addEventListener('input', e => e.target.dataset.k && (e.target.dataset.dirty = '1'));
  form.addEventListener('change', e => e.target.dataset.k && (e.target.dataset.dirty = '1'));
  form.onsubmit = e => { e.preventDefault(); savePanel(false); };
  $('#save-next')?.addEventListener('click', () => savePanel(true));
  $('#delete').onclick = deleteSelected;
  $$('.chip', form).forEach(b => b.onclick = () => {
    const input = $('[data-k="people"]', form);
    const names = input.value.split(',').map(s => s.trim()).filter(Boolean);
    const n = b.dataset.person;
    input.value = (names.includes(n) ? names.filter(x => x !== n) : [...names, n]).join(', ');
    input.dataset.dirty = '1';
  });
}

async function savePanel(goNext) {
  const form = $('#edit-form');
  if (!form) return;
  const fields = {};
  for (const el of $$('[data-k][data-dirty]', form)) {
    fields[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value;
  }
  const addAlbums = [], removeAlbums = [];
  for (const cb of $$('[data-album]', form)) {
    if (cb.indeterminate) continue;
    if (cb.checked && cb.dataset.initial !== 'all') addAlbums.push(+cb.dataset.album);
    if (!cb.checked && cb.dataset.initial !== 'none') removeAlbums.push(+cb.dataset.album);
  }
  try {
    await api('update', { ids: [...S.selected], fields, addAlbums, removeAlbums });
  } catch (err) {
    $('#save-msg').textContent = err.message;
    return;
  }
  await reloadPhotos();
  if (!(goNext && moveSelection(1))) {
    const msg = $('#save-msg');
    if (msg) msg.textContent = 'Enregistré ✓';
  }
}

async function deleteSelected() {
  const n = S.selected.size;
  if (!confirm(`Supprimer définitivement ${n} photo${n > 1 ? 's' : ''} du serveur ?`)) return;
  await api('delete_photos', { ids: [...S.selected] });
  S.selected.clear();
  await reloadPhotos();
}

// ---------------------------------------------------------------- Upload

function setupDrop() {
  const overlay = $('#drop-overlay');
  let depth = 0;
  const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragenter', e => { if (isFiles(e)) { depth++; overlay.classList.remove('hidden'); } });
  document.addEventListener('dragleave', e => { if (isFiles(e) && --depth <= 0) { depth = 0; overlay.classList.add('hidden'); } });
  document.addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault(); });
  document.addEventListener('drop', e => {
    if (!isFiles(e)) return;
    e.preventDefault();
    depth = 0;
    overlay.classList.add('hidden');
    showTab('photos');
    uploadFiles([...e.dataTransfer.files].filter(f => f.type.startsWith('image/')));
  });
}

async function readExif(file) {
  const meta = {};
  try {
    const ex = await exifr.parse(file);
    const d = ex?.DateTimeOriginal || ex?.CreateDate;
    if (d instanceof Date && !isNaN(d)) {
      meta.year = d.getFullYear();
      meta.month = d.getMonth() + 1;
      meta.day = d.getDate();
    }
    if (typeof ex?.latitude === 'number' && typeof ex?.longitude === 'number') {
      meta.lat = ex.latitude;
      meta.lon = ex.longitude;
    }
  } catch { /* pas d'EXIF : photo scannée, capture d'écran… */ }
  return meta;
}

function toJpeg(bmp, max, quality) {
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(new Error('Conversion JPEG impossible')), 'image/jpeg', quality));
}

async function sha256(file) {
  if (!crypto.subtle) return null;
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function uploadFiles(files) {
  if (!files.length) return;
  const album = /^\d+$/.test(S.filterAlbum) ? S.filterAlbum : '';
  const albumName = album ? S.albums.find(a => a.id === +album)?.name : null;
  const status = $('#upload-status');
  status.classList.remove('hidden');
  const errors = [];
  const newIds = [];
  let dup = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    status.textContent = `Envoi ${i + 1}/${files.length} : ${f.name}`
      + (albumName ? ` → album « ${albumName} »` : ' (sans album : choisissez un album dans le filtre pour y ajouter directement)');
    try {
      const meta = await readExif(f);
      meta.name = f.name;
      meta.hash = await sha256(f);
      // createImageBitmap applique l'orientation EXIF (photos prises en portrait).
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const big = await toJpeg(bmp, BIG, 0.85);
      const thumb = await toJpeg(bmp, THUMB, 0.75);
      bmp.close();
      const fd = new FormData();
      fd.append('image', big, 'image.jpg');
      fd.append('thumb', thumb, 'thumb.jpg');
      fd.append('meta', JSON.stringify(meta));
      fd.append('album', album);
      const r = await api('upload', fd);
      if (r.duplicate) dup++; else newIds.push(r.id);
    } catch (err) {
      errors.push(`${f.name} : ${err.message}`);
    }
  }
  await reloadPhotos();
  status.innerHTML = esc(`${newIds.length} photo(s) ajoutée(s)`)
    + (dup ? esc(`, ${dup} déjà présente(s)`) : '')
    + (errors.length ? '<br>' + errors.map(esc).join('<br>') : '');
  geocodeMissing(newIds);
}

// Pays et ville déduits des coordonnées GPS (service OpenStreetMap Nominatim, 1 requête/seconde).
async function geocodeMissing(ids) {
  const todo = S.photos.filter(p => ids.includes(p.id) && p.lat != null && !p.country && !p.city);
  if (!todo.length) return;
  const status = $('#upload-status');
  const base = status.innerHTML;
  const cache = new Map();
  for (let i = 0; i < todo.length; i++) {
    const p = todo[i];
    status.innerHTML = base + `<br>Recherche des lieux à partir du GPS : ${i + 1}/${todo.length}`;
    // Arrondi à ~1 km : évite de redemander pour une série de photos au même endroit.
    const key = p.lat.toFixed(2) + ',' + p.lon.toFixed(2);
    try {
      if (!cache.has(key)) {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=fr&lat=${p.lat}&lon=${p.lon}`;
        const a = (await (await fetch(url)).json()).address || {};
        cache.set(key, {
          country: a.country || '',
          city: a.city || a.town || a.village || a.municipality || a.county || '',
        });
        await new Promise(r => setTimeout(r, 1100));
      }
      await api('update', { ids: [p.id], fields: cache.get(key) });
    } catch { /* hors ligne : on laisse vide */ }
  }
  status.innerHTML = base + '<br>Lieux complétés à partir du GPS ✓';
  await reloadPhotos();
}

// ---------------------------------------------------------------- Albums

function renderAlbums() {
  $('#album-list').innerHTML = S.albums.map(a => `
    <div class="card" data-id="${a.id}">
      <div class="row">
        <input class="al-name" value="${esc(a.name)}" aria-label="Nom">
        <span class="muted nowrap">${a.count} photo${a.count > 1 ? 's' : ''}</span>
      </div>
      <input class="al-desc" value="${esc(a.description || '')}" placeholder="Description (facultatif)" aria-label="Description">
      <div class="row">
        <label class="nowrap"><input type="checkbox" class="al-public" ${a.public ? 'checked' : ''}>
          Public : visible par tous, sans lien</label>
        <span class="spacer"></span>
        <button class="al-save secondary">Enregistrer</button>
        <button class="al-del danger">Supprimer</button>
      </div>
    </div>`).join('') || '<p class="muted">Aucun album pour l\'instant.</p>';
  $$('#album-list .card').forEach(card => {
    const id = +card.dataset.id;
    $('.al-save', card).onclick = async () => {
      await api('album_save', { id, name: $('.al-name', card).value, description: $('.al-desc', card).value });
      await loadAll();
    };
    $('.al-public', card).onchange = async e => {
      if (e.target.checked && !confirm('Rendre cet album public ? Toute personne qui ouvre le site verra ses photos et leurs informations.')) {
        e.target.checked = false;
        return;
      }
      await api('album_save', { id, public: e.target.checked });
      await loadAll();
    };
    $('.al-del', card).onclick = async () => {
      if (!confirm('Supprimer cet album ? Les photos restent sur le serveur (dans « Toutes les photos »).')) return;
      await api('album_delete', { id });
      await loadAll();
    };
  });
}

// ---------------------------------------------------------------- Joueurs

function playerLink(p) {
  return new URL('./?k=' + p.token, location.href).href;
}

function renderPlayers() {
  $('#player-list').innerHTML = S.players.map(p => `
    <div class="card" data-id="${p.id}">
      <div class="row"><strong>${esc(p.name)}</strong></div>
      <div class="row">
        <input class="pl-link" readonly value="${esc(playerLink(p))}">
        <button class="pl-copy secondary">Copier</button>
        <a class="button secondary" href="${esc(playerLink(p))}" target="_blank">Ouvrir</a>
      </div>
      <div class="row wrap">${S.albums.map(a => `<label><input type="checkbox" data-album="${a.id}"
        ${p.albums.includes(a.id) ? 'checked' : ''}> ${esc(a.name)}</label>`).join('') || '<span class="muted">Aucun album.</span>'}</div>
      <div class="row">
        <button class="pl-token secondary">Nouveau lien (l'ancien ne marchera plus)</button>
        <button class="pl-del danger">Supprimer</button>
      </div>
    </div>`).join('') || '<p class="muted">Aucun joueur pour l\'instant.</p>';
  $$('#player-list .card').forEach(card => {
    const id = +card.dataset.id;
    $('.pl-copy', card).onclick = async e => {
      await navigator.clipboard.writeText($('.pl-link', card).value);
      e.target.textContent = 'Copié ✓';
    };
    $$('[data-album]', card).forEach(cb => cb.onchange = async () => {
      const albums = $$('[data-album]:checked', card).map(c => +c.dataset.album);
      await api('player_save', { id, albums });
      S.players.find(p => p.id === id).albums = albums;
    });
    $('.pl-token', card).onclick = async () => {
      if (!confirm('Générer un nouveau lien ? L\'ancien lien cessera de fonctionner.')) return;
      await api('player_save', { id, newToken: true });
      await loadAll();
    };
    $('.pl-del', card).onclick = async () => {
      if (!confirm('Supprimer ce joueur ? Son lien cessera de fonctionner.')) return;
      await api('player_delete', { id });
      await loadAll();
    };
  });
}

boot().catch(err => { document.body.textContent = 'Erreur : ' + err.message; });
