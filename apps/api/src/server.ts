import { loadBundledDataset } from '@bib/data';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const dataset = await loadBundledDataset();
const server = createApp(dataset).listen(port, () => {
  console.log(
    `API listening on http://localhost:${port} (${dataset.components.length} components)`,
  );
});

// Graceful shutdown: stop accepting connections, let in-flight requests finish.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
