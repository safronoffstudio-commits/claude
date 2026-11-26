import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { purgeExpired } from './auth.js';
import { createBilling } from './billing.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createMailer } from './email.js';

const config = loadConfig();
const db = openDb(config.databasePath);
const billing = createBilling(db, config);
const app = createApp({ config, db, billing, mailer: createMailer(config.email) });

purgeExpired(db);
setInterval(() => purgeExpired(db), 6 * 3600 * 1000).unref();

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.info(`PayLens listening on http://localhost:${info.port} (${config.env})`);
  console.info(`  Billing: ${billing.enabled ? 'Stripe' : 'disabled (set STRIPE_SECRET_KEY)'}`);
});

function shutdown(signal: string): void {
  console.info(`${signal} received, shutting down`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
