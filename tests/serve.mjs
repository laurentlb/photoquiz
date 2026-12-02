// Serveur de développement : npm run serve [-- port]
// Données dans .local-data/ (ignoré par git).
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { startServer, ROOT } from './php-server.mjs';

const port = Number(process.argv[2] || process.env.PORT || 8123);
const dataDir = join(ROOT, '.local-data');
mkdirSync(dataDir, { recursive: true });
const server = await startServer({ dataDir, port });
console.log(`Photoquiz : ${server.url}/  (admin : ${server.url}/admin.html)`);
process.on('SIGINT', async () => { await server.stop(); process.exit(0); });
process.on('SIGTERM', async () => { await server.stop(); process.exit(0); });
