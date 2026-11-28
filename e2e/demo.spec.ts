import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const WORKBOOK = 'data/raw/PS04_Before_It_Breaks.xlsx';

test('simulating a practice change shows exposure, paths and a plan', async ({ page }) => {
  await page.goto('/?tab=simulate');
  await page.getByLabel('Or load a practice change').selectOption('CH036');
  await expect(page.getByText('4 exposed: 3 High · 1 Degraded')).toBeVisible();
  await expect(page.getByText('Verify fallbacks for hard dependents')).toBeVisible();

  await page.getByRole('button', { name: /S037 billing-adapter/ }).click();
  await expect(
    page.getByText('R5: weakest link on the strongest path is L062 → Degraded'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'S034 → S032 → S037' })).toBeVisible();
});

test('an empty result explains why nothing is exposed', async ({ page }) => {
  await page.goto('/?component=S052&change=Auth%20incompatible');
  await expect(page.getByText('No component is exposed.')).toBeVisible();
  await expect(page.getByText(/none match/)).toBeVisible();
});

test('benchmark mode runs the practice workbook and exports CSV', async ({ page }) => {
  await page.goto('/?tab=benchmark');
  await page.getByLabel('Benchmark input file').setInputFiles(WORKBOOK);
  await page.getByRole('button', { name: 'Run benchmark' }).click();
  await expect(page.getByText('Changes analysed')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(36);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const path = await (await download).path();
  const csv = readFileSync(path, 'utf8');
  expect(csv.split('\n')[0]).toBe(
    'change_id,changed_component,change_type,component_id,risk,depth,scope,path,deciding_edge,reasons',
  );
  expect(csv).toContain('CH036,S034,Unavailable,S037,Degraded,2,indirect');
});

test('benchmark mode reports a bad file instead of crashing', async ({ page }) => {
  await page.goto('/?tab=benchmark');
  await page.getByLabel('Benchmark input file').setInputFiles({
    name: 'wrong.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('foo,bar\n1,2\n'),
  });
  await page.getByRole('button', { name: 'Run benchmark' }).click();
  await expect(page.getByRole('alert')).toContainText('no Changes sheet found');
});

test('a combined release merges blast radii and credits the change behind each label', async ({
  page,
}) => {
  await page.goto('/?tab=simulate');
  await page.getByLabel('Changed component').selectOption('S006');
  await page.getByLabel('Change type').selectOption('Unavailable');
  await page.getByRole('button', { name: 'Add S006 · Unavailable' }).click();
  await page.getByLabel('Changed component').selectOption('S024');
  await page.getByLabel('Change type').selectOption('Auth incompatible');
  await page.getByRole('button', { name: 'Add S024 · Auth incompatible' }).click();
  await page.getByRole('button', { name: 'Simulate release (2)' }).click();

  await expect(page.getByText('Release of 2 change(s)')).toBeVisible();
  await expect(page.getByText('Exposed by two or more changes:')).toBeVisible();
  // Row names start "<risk> <id>"; other rows also mention S027 inside their paths.
  const s027 = page.getByRole('button', { name: /^High S027 / });
  await expect(s027).toContainText('via #2 S024 Auth incompatible');
  await expect(s027).toContainText('Also exposed by: #1 S006 Unavailable (Degraded)');
});

test('home: the quick-simulate field runs a simulation and the tools are linked', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'See what breaks before you ship it.' }),
  ).toBeVisible();
  await page.getByLabel('Type of change').selectOption('Unavailable');
  await page.getByRole('button', { name: 'Simulate impact' }).click();
  await expect(page.getByText('4 exposed: 3 High · 1 Degraded')).toBeVisible();

  await page.getByRole('button', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Import a repository' }).click();
  await expect(page.getByRole('heading', { name: 'Import a codebase' })).toBeVisible();
});
