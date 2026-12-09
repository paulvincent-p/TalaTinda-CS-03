import { config } from './config/index.js';
import { getDb } from './db/database.js';
import { createApp } from './app.js';
import { seed, isEmpty } from './db/seed.js';

const db = getDb();

// Free hosting wipes SQLite files on restart, so the sample data is loaded again when the database is empty.
if (config.autoSeed && isEmpty(db)) {
  console.log('Empty database: loading sample data…');
  await seed(db);
}

const app = createApp(db);
const server = app.listen(config.port, () => {
  console.log(`TalaTinda running at http://localhost:${config.port}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
