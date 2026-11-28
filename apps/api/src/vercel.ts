// Vercel entry: the same Express app as server.ts, exported instead of listening. esbuild bundles
// this file with every dependency, the released dataset and the sample repository zip into one
// self-contained module (see the "bundle" script), so the function needs no other files.
import dataset from '../../../data/normalized/dataset.json' with { type: 'json' };
import sampleRepoZip from '../../../data/samples/shop-microservices.zip';
import { datasetSchema, findDatasetProblems } from '@bib/engine';
import { createApp } from './app.js';
import { supabaseVerifier } from './auth.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const parsed = datasetSchema.parse(dataset);
const problems = findDatasetProblems(parsed);
if (problems.length > 0) throw new Error(`Bundled dataset is invalid: ${problems.join('; ')}`);

export default createApp(parsed, {
  verifyToken:
    config.supabase === null
      ? undefined
      : supabaseVerifier(config.supabase.url, config.supabase.anonKey),
  sampleRepoZip,
});
