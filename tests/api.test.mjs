// Tests d'intégration de l'API PHP (serveur PHP réel, base jetable).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, Client, ROOT } from './php-server.mjs';

const fixture = name => readFileSync(join(ROOT, 'tests', 'fixtures', name));
const PASSWORD = 'test-password-123';

let server, admin, ids = {};

function uploadForm(file, meta, album = '') {
  const fd = new FormData();
  const blob = new Blob([fixture(file)], { type: 'image/jpeg' });
  fd.append('image', blob, 'image.jpg');
  fd.append('thumb', blob, 'thumb.jpg');
  fd.append('meta', JSON.stringify(meta));
  fd.append('album', String(album));
  return fd;
}

before(async () => {
  server = await startServer();
  admin = new Client(server.url);
});

after(async () => {
  await server?.stop();
});

test('première visite : création du mot de passe administrateur', async () => {
  let r = await admin.api('status');
  assert.deepEqual(r.data, { needsSetup: true, admin: false });

  r = await admin.api('setup', { password: 'court' });
  assert.equal(r.status, 400);

  r = await admin.api('setup', { password: PASSWORD });
  assert.equal(r.status, 200);
  r = await admin.api('status');
  assert.deepEqual(r.data, { needsSetup: false, admin: true });

  // Impossible de redéfinir le mot de passe ensuite, même connecté.
  r = await admin.api('setup', { password: 'autre-mot-de-passe' });
  assert.equal(r.status, 403);
});

test('connexion et déconnexion', async () => {
  const c = new Client(server.url);
  let r = await c.api('login', { password: 'mauvais-mot-de-passe' });
  assert.equal(r.status, 401);
  r = await c.api('login', { password: PASSWORD });
  assert.equal(r.status, 200);
  assert.equal((await c.api('status')).data.admin, true);
  await c.api('logout', {});
  assert.equal((await c.api('status')).data.admin, false);
});

test('les actions d\'administration exigent la connexion et l\'en-tête anti-CSRF', async () => {
  const anon = new Client(server.url);
  assert.equal((await anon.api('photos')).status, 401);
  assert.equal((await anon.api('album_save', { name: 'x' })).status, 401);

  // Requête « formulaire » d'un autre site : pas d'en-tête X-Photoquiz.
  const res = await admin.raw('/api.php?a=album_save', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"x"}',
  });
  assert.equal(res.status, 403);
});

test('albums : création, publication, renommage', async () => {
  for (const [key, name] of [['famille', 'Famille'], ['voyages', 'Voyages'], ['capitales', 'Capitales']]) {
    const r = await admin.api('album_save', { name });
    assert.equal(r.status, 200);
    ids[key] = r.data.id;
  }
  await admin.api('album_save', { id: ids.capitales, public: true, description: 'Démo' });
  const { data } = await admin.api('albums');
  const cap = data.albums.find(a => a.id === ids.capitales);
  assert.equal(cap.public, true);
  assert.equal(cap.description, 'Démo');
  assert.equal(cap.name, 'Capitales');
});

test('upload : métadonnées, doublons, fichiers invalides', async () => {
  let r = await admin.api('upload', uploadForm('red.jpg', {
    hash: 'h-red', name: 'red.jpg', year: 1985, month: 7, approx: true,
    country: 'France', city: 'Paris', people: 'Anne, Paul, Anne', story: 'Une histoire',
    credit: 'Photo : X, CC BY-SA', credit_url: 'javascript:alert(1)', file: '../hack',
  }, ids.famille));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ids.red = r.data.id;

  r = await admin.api('upload', uploadForm('blue.jpg', { hash: 'h-blue', city: 'Rome', country: 'Italie' }, ids.voyages));
  ids.blue = r.data.id;
  r = await admin.api('upload', uploadForm('green.jpg', { hash: 'h-green', city: 'Berlin', country: 'Allemagne',
    credit_url: 'https://commons.wikimedia.org/wiki/File:X.jpg' }, ids.capitales));
  ids.green = r.data.id;

  // Même photo envoyée dans un autre album : pas de doublon, ajout à l'album.
  r = await admin.api('upload', uploadForm('red.jpg', { hash: 'h-red' }, ids.voyages));
  assert.deepEqual(r.data, { id: ids.red, duplicate: true });

  r = await admin.api('upload', uploadForm('not-a-jpeg.jpg', { hash: 'h-bad' }));
  assert.equal(r.status, 400);

  const { data } = await admin.api('photos');
  assert.equal(data.photos.length, 3);
  const red = data.photos.find(p => p.id === ids.red);
  assert.equal(red.year, 1985);
  assert.equal(red.approx, true);
  assert.deepEqual(red.people, ['Anne', 'Paul']);
  assert.equal(red.creditUrl, null, 'les URL non http(s) sont refusées');
  assert.deepEqual(red.albums.sort(), [ids.famille, ids.voyages].sort());
  assert.equal(red.w, 64);
  assert.equal(data.photos.find(p => p.id === ids.green).creditUrl, 'https://commons.wikimedia.org/wiki/File:X.jpg');
});

test('mise à jour par lot et albums', async () => {
  let r = await admin.api('update', {
    ids: [ids.red, ids.blue],
    fields: { event: 'Vacances', year: '', unknown: 'ignoré' },
    removeAlbums: [ids.voyages],
    addAlbums: [ids.famille],
  });
  assert.equal(r.status, 200);
  const { data } = await admin.api('photos');
  for (const id of [ids.red, ids.blue]) {
    const p = data.photos.find(x => x.id === id);
    assert.equal(p.event, 'Vacances');
    assert.equal(p.year, null);
    assert.deepEqual(p.albums, [ids.famille]);
  }
  r = await admin.api('update', { ids: [], fields: {} });
  assert.equal(r.status, 400);
});

test('joueurs : accès limité à leurs albums et aux albums publics', async () => {
  let r = await admin.api('player_save', { name: 'Parents', albums: [ids.famille] });
  const parentsId = r.data.id;
  r = await admin.api('player_save', { name: 'Amis', albums: [ids.voyages] });
  const players = (await admin.api('players')).data.players;
  const tokenOf = id => players.find(p => p.id === id).token;
  const parents = tokenOf(parentsId);
  const amis = tokenOf(r.data.id);

  const visitor = new Client(server.url);
  const albumNames = async k => (await visitor.api('play', undefined, k ? { k } : {})).data.albums.map(a => a.name).sort();
  assert.deepEqual(await albumNames(parents), ['Capitales', 'Famille']);
  assert.deepEqual(await albumNames(amis), ['Capitales', 'Voyages']);
  assert.deepEqual(await albumNames(null), ['Capitales'], 'visiteur sans lien : albums publics seulement');
  assert.equal((await visitor.api('play', undefined, { k: 'faux' })).status, 404);

  // Demander un album non autorisé ne renvoie rien de plus.
  const photosOf = async (k, albums) => (await visitor.api('play_photos', undefined,
    { ...(k ? { k } : {}), albums: albums.join(',') })).data.photos.map(p => p.id).sort();
  assert.deepEqual(await photosOf(amis, [ids.famille]), []);
  assert.deepEqual(await photosOf(null, [ids.famille, ids.capitales]), [ids.green]);
  assert.deepEqual(await photosOf(parents, [ids.famille]), [ids.red, ids.blue].sort((a, b) => a - b));

  // Images : même règle.
  const img = async (id, k) => (await visitor.raw(`/img.php?id=${id}&t=1${k ? '&k=' + k : ''}`)).status;
  assert.equal(await img(ids.red, parents), 200);
  assert.equal(await img(ids.red, amis), 404);
  assert.equal(await img(ids.red, null), 404);
  assert.equal(await img(ids.green, null), 200, 'photo d\'un album public');
  assert.equal(await img(ids.green, 'faux'), 200, 'une photo publique reste visible avec un lien invalide');
  assert.equal(await img(99999, parents), 404);

  // Nouveau lien : l'ancien ne marche plus.
  await admin.api('player_save', { id: parentsId, newToken: true });
  assert.equal((await visitor.api('play', undefined, { k: parents })).status, 404);
});

test('suppression d\'album et de photos', async () => {
  await admin.api('album_delete', { id: ids.voyages });
  let albums = (await admin.api('albums')).data.albums;
  assert.ok(!albums.some(a => a.id === ids.voyages));

  await admin.api('delete_photos', { ids: [ids.blue] });
  const photos = (await admin.api('photos')).data.photos;
  assert.ok(!photos.some(p => p.id === ids.blue));
  albums = (await admin.api('albums')).data.albums;
  assert.equal(albums.find(a => a.id === ids.famille).count, 1);
});

test('aucune erreur PHP dans les journaux', () => {
  const errors = server.logs().split(/\r?\n/).filter(l => /(Fatal|Warning|Notice|Deprecated)/.test(l));
  assert.deepEqual(errors, []);
});
