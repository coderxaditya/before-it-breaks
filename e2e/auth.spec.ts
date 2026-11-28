import { expect, test, type Page } from '@playwright/test';
import { FAKE_SUPABASE_URL } from '../playwright.config.js';

// The :5174 web server has login enabled; Supabase Auth is faked here so the test needs no
// real project, network or account.
const APP = 'http://localhost:5174';
const user = {
  id: '11111111-1111-1111-1111-111111111111',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'judge@innovedam.test',
  app_metadata: { provider: 'email' },
  user_metadata: {},
  created_at: '2026-11-28T00:00:00Z',
};

async function fakeSupabase(page: Page) {
  await page.route(`${FAKE_SUPABASE_URL}/auth/v1/**`, async (route) => {
    const url = route.request().url();
    const json = (status: number, body: object) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/token?grant_type=password')) {
      const { password } = route.request().postDataJSON() as { password: string };
      if (password !== 'correct-horse') {
        return json(400, {
          error: 'invalid_grant',
          error_description: 'Invalid login credentials',
          code: 'invalid_credentials',
          msg: 'Invalid login credentials',
        });
      }
      return json(200, {
        access_token: 'fake-access-token',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'fake-refresh',
        user,
      });
    }
    if (url.includes('/signup')) return json(200, { ...user, identities: [{}] });
    if (url.includes('/logout')) return route.fulfill({ status: 204 });
    return json(200, {});
  });
}

test('login screen gates the app; wrong password is rejected, right one signs in', async ({
  page,
}) => {
  await fakeSupabase(page);
  await page.goto(APP);
  await expect(page.getByRole('heading', { name: 'Before It Breaks' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Simulate impact' })).toHaveCount(0);

  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill('wrong-pass');
  await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid login credentials');

  await page.getByLabel('Password').fill('correct-horse');
  await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Simulate impact' })).toBeVisible();
  await expect(page.getByText(user.email)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('sign-up asks the user to confirm their email', async ({ page }) => {
  await fakeSupabase(page);
  await page.goto(APP);
  await page.getByRole('tab', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill('new@innovedam.test');
  await page.getByLabel('Password').fill('short');
  await page.locator('form').getByRole('button', { name: 'Create account' }).click();
  // The browser's own minLength check blocks the request before Supabase is called.
  await expect(page.locator('input[type=password]:invalid')).toHaveCount(1);
  await expect(page.getByRole('status')).toHaveCount(0);

  await page.getByLabel('Password').fill('long-enough');
  await page.locator('form').getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Check new@innovedam.test for a confirmation link',
  );
});
