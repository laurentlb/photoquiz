// Une base créée par la toute première version (sans user_version) doit être migrée sans perte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { phpArgs, startServer, Client } from './php-server.mjs';

const PHP = process.env.PHP || 'php';

test('migration d\'une base de la version 1', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'photoquiz-mig-'));
  mkdirSync(join(dataDir, 'photos'));
  const script = `
    $db = new PDO('sqlite:' . $argv[1] . '/photoquiz.sqlite');
    $db->exec("CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE photos (id INTEGER PRIMARY KEY AUTOINCREMENT, file TEXT NOT NULL, width INTEGER, height INTEGER,
        year INTEGER, month INTEGER, day INTEGER, approx INTEGER NOT NULL DEFAULT 0, lat REAL, lon REAL,
        country TEXT, city TEXT, place TEXT, event TEXT, people TEXT, story TEXT, orig_name TEXT, orig_hash TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE albums (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT);
      CREATE TABLE album_photos (album_id INTEGER NOT NULL, photo_id INTEGER NOT NULL, PRIMARY KEY (album_id, photo_id));
      CREATE TABLE players (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE);
      CREATE TABLE player_albums (player_id INTEGER NOT NULL, album_id INTEGER NOT NULL, PRIMARY KEY (player_id, album_id));
      INSERT INTO albums (name) VALUES ('Ancien album');
      INSERT INTO players (name, token) VALUES ('Ancien joueur', 'tok123');
      INSERT INTO player_albums VALUES (1, 1);");
  `;
  execFileSync(PHP, [...phpArgs(), '-r', script, dataDir]);

  const server = await startServer({ dataDir });
  try {
    const r = await new Client(server.url).api('play', undefined, { k: 'tok123' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.name, 'Ancien joueur');
    assert.deepEqual(r.data.albums.map(a => [a.name, a.public]), [['Ancien album', false]]);
  } finally {
    await server.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
