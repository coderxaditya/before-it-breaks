import { expect, test } from '@playwright/test';

const SAMPLE_ZIP = 'data/samples/shop-microservices.zip';

test('import a codebase zip, review it, and analyse it with the same engine', async ({ page }) => {
  await page.goto('/?tab=import');
  await page.getByLabel('Repository zip').setInputFiles(SAMPLE_ZIP);
  await page.getByRole('button', { name: 'Scan repository' }).click();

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

  await page.getByLabel('Component').selectOption('orders-db');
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
  await page.getByRole('button', { name: 'Scan repository' }).click();
  await expect(page.getByRole('alert')).toContainText('not a readable .zip file');
});
