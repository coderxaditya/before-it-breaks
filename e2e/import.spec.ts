import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const SAMPLE_ZIP = 'data/samples/shop-microservices.zip';

test('import a codebase zip, review it, and analyse it with the same engine', async ({ page }) => {
  await page.goto('/?tab=import');
  // Choosing a file starts the scan; the zip is slimmed in the browser first.
  await page.getByLabel('Repository zip').setInputFiles(SAMPLE_ZIP);

  await expect(page.getByText('11 components, 16 dependencies')).toBeVisible();
  await expect(page.getByText(/KB zip → \d+ KB uploaded/)).toBeVisible();

  // The import survives a trip to another tab.
  await page.getByRole('button', { name: 'Evidence' }).click();
  await page.getByRole('button', { name: 'Import codebase' }).click();
  await expect(page.getByText('11 components, 16 dependencies')).toBeVisible();
  await expect(
    page.getByText(/external dependency not modelled: api\.stripe\.example/),
  ).toBeVisible();
  // The soft call (try/catch with a cached fallback) was recognised.
  await expect(page.getByLabel('Strength of orders → inventory')).toHaveValue('Soft');

  // Reviewer correction: drop an edge, which marks the graph as edited.
  await page.getByRole('button', { name: 'Remove notifications → payments' }).click();
  await expect(page.getByText('11 components, 15 dependencies (edited)')).toBeVisible();

  await page.getByRole('button', { name: 'Analyze this graph' }).click();
  await expect(page.getByText('Analysing the imported codebase')).toBeVisible();

  await page.getByLabel('Changed component').selectOption('orders-db');
  await page.getByLabel('Change type').selectOption('Unavailable');
  await page.getByRole('button', { name: 'Simulate impact' }).click();
  await expect(page.getByText('4 exposed: 3 High · 1 Uncertain')).toBeVisible();
  await expect(page.getByRole('button', { name: /^High gateway / })).toContainText(
    'orders-db → orders → gateway',
  );

  await page.getByRole('button', { name: 'Back to hackathon data' }).click();
  await expect(page.getByText('Hackathon dataset: 60 components')).toBeVisible();
});

test('the sample repo can be scanned with one click', async ({ page }) => {
  await page.goto('/?tab=import');
  await page.getByRole('button', { name: 'Try the sample shop repo' }).click();
  await expect(page.getByText('shop-microservices (sample)')).toBeVisible();
  await expect(page.getByText('11 components, 16 dependencies')).toBeVisible();
});

test('a file that is not a zip is reported, not crashed on', async ({ page }) => {
  await page.goto('/?tab=import');
  await page.getByLabel('Repository zip').setInputFiles({
    name: 'repo.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('not really a zip'),
  });
  await expect(page.getByRole('alert')).toContainText('not a readable .zip file');
});

test('a large repo zip is slimmed in the browser: node_modules and .git never leave the machine', async ({
  page,
}) => {
  const { zipSync, strToU8 } = await import('fflate');
  const entries: Record<string, Uint8Array> = {
    'big-repo/docker-compose.yml': strToU8(
      'services:\n  web:\n    build: ./web\n    environment:\n      API_URL: http://api:80\n  api:\n    build: ./api\n',
    ),
    'big-repo/web/package.json': strToU8('{"name":"web"}'),
    'big-repo/api/package.json': strToU8('{"name":"api"}'),
  };
  // ~30 MB of incompressible dependency files: over the old 20 MB server cap.
  for (let i = 0; i < 30; i += 1) {
    const junk = new Uint8Array(1024 * 1024);
    for (let j = 0; j < junk.length; j += 1) junk[j] = (j * 2654435761 + i) % 251;
    entries[`big-repo/web/node_modules/pkg${i}/index.js`] = junk;
  }
  entries['big-repo/.git/objects/pack/x.pack'] = new Uint8Array(1024 * 1024);
  const zip = Buffer.from(zipSync(entries, { level: 0 }));

  await page.goto('/?tab=import');
  await page.getByLabel('Repository zip').setInputFiles({
    name: 'big-repo.zip',
    mimeType: 'application/zip',
    buffer: zip,
  });
  await expect(page.getByText('2 components, 1 dependencies')).toBeVisible();
  await expect(
    page.getByText(/3\d\.\d MB zip → \d+ KB uploaded; 31 entries skipped/),
  ).toBeVisible();
});

test('a graph JSON downloaded from the review can be loaded back', async ({ page }) => {
  await page.goto('/?tab=import');
  await page.getByRole('button', { name: 'Try the sample shop repo' }).click();
  await expect(page.getByText('11 components, 16 dependencies')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download graph JSON' }).click();
  const path = await (await download).path();

  await page.goto('/?tab=import');
  // Playwright stores downloads under a random name, so upload the bytes as the user would.
  await page.getByLabel('Repository zip').setInputFiles({
    name: 'shop-microservices-graph.json',
    mimeType: 'application/json',
    buffer: readFileSync(path),
  });
  await expect(
    page.getByText('Loaded from a graph JSON: 11 components, 16 dependencies'),
  ).toBeVisible();
});

test('a file that is neither zip nor JSON gets a clear message', async ({ page }) => {
  await page.goto('/?tab=import');
  await page.getByLabel('Repository zip').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello'),
  });
  await expect(page.getByRole('alert')).toContainText('notes.txt is not a .zip file');
});

test('an imported graph offers its riskiest changes, and the blast radius fits on screen', async ({
  page,
}) => {
  await page.goto('/?tab=import');
  await page.getByRole('button', { name: 'Try the sample shop repo' }).click();
  await page.getByRole('button', { name: 'Analyze this graph' }).click();

  const picker = page.getByLabel('Or try one of the riskiest changes');
  // users-db backs auth, which gateway and payments call on every request: taking it down
  // exposes the most components (6), more than kafka (4).
  await expect(picker.locator('option').nth(1)).toHaveText(
    'users-db · Unavailable · exposes 6 (4 High)',
  );
  await picker.selectOption({ index: 1 });
  await expect(page.getByText(/^Unavailable on users-db/)).toBeVisible();

  // After the zoom-to-fit, every highlighted node is inside the graph pane.
  await page.waitForTimeout(1500);
  const pane = await page.locator('.react-flow').boundingBox();
  if (pane === null) throw new Error('graph pane not rendered');
  const highlighted = page
    .locator('.react-flow__node')
    .filter({ hasText: /HIGH|DEGRADED|UNCERTAIN|CHANGE/ });
  const count = await highlighted.count();
  expect(count).toBe(7); // users-db + 6 exposed
  let outside = 0;
  for (let i = 0; i < count; i += 1) {
    const box = await highlighted.nth(i).boundingBox();
    if (
      box === null ||
      box.y < pane.y ||
      box.y + box.height > pane.y + pane.height ||
      box.x < pane.x ||
      box.x + box.width > pane.x + pane.width
    ) {
      outside += 1;
    }
  }
  expect(outside).toBe(0);
});
