// Une session administrateur ne vaut que pour le mot de passe avec lequel elle a été ouverte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client } from './php-server.mjs';

test('une ancienne session ne donne pas accès à une autre base', async () => {
  const a = await startServer();
  const b = await startServer();
  try {
    const c = new Client(a.url);
    await c.api('setup', { password: 'mot-de-passe-A' });
    assert.equal((await c.api('status')).data.admin, true);

    // Même cookie (les sessions PHP sont partagées sur la machine), autre base sans mot de passe.
    c.base = b.url;
    assert.deepEqual((await c.api('status')).data, { needsSetup: true, admin: false });
    assert.equal((await c.api('photos')).status, 401);

    // Autre base avec un autre mot de passe : toujours refusé.
    const other = new Client(b.url);
    await other.api('setup', { password: 'mot-de-passe-B' });
    assert.equal((await c.api('photos')).status, 401);
  } finally {
    await a.stop();
    await b.stop();
  }
});
