import { expect, test } from '@playwright/test';

test('follows the system setting until the user chooses', async ({ browser }) => {
  const dark = await browser.newContext({ colorScheme: 'dark' });
  const page = await dark.newPage();
  await page.goto('http://localhost:5173/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await dark.close();
});

test('the toggle switches the theme and the choice survives a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');

  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // The tokens really change: the page canvas is no longer white.
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(22, 22, 24)');

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark'); // applied before the app loads
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});
