import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadBundledDataset } from '@bib/data';
import { createApp } from './app.js';
import { supabaseVerifier } from './auth.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const dataset = await loadBundledDataset();
const verifyToken =
  config.supabase === null
    ? undefined
    : supabaseVerifier(config.supabase.url, config.supabase.anonKey);

const samplePath = resolve(import.meta.dirname, '../../../data/samples/shop-microservices.zip');
const sampleRepoZip = existsSync(samplePath) ? new Uint8Array(readFileSync(samplePath)) : undefined;

const server = createApp(dataset, {
  verifyToken,
  sampleRepoZip,
  corsOrigins: config.corsOrigins,
}).listen(config.port, () => {
  console.log(
    `API listening on http://localhost:${config.port} (${dataset.components.length} components, ` +
      `login ${verifyToken === undefined ? 'DISABLED' : 'via Supabase'})`,
  );
});

// Graceful shutdown: stop accepting connections, let in-flight requests finish.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
