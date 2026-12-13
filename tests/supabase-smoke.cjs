const assert = require('node:assert/strict');
const { createAppServer } = require('../server.js');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.env.IRONLOG_PLAYWRIGHT_MODULE || 'playwright');

const statusPath = process.env.IRONLOG_SUPABASE_STATUS_PATH;
assert.ok(statusPath, 'Set IRONLOG_SUPABASE_STATUS_PATH to the JSON output of your local supabase status.');
const config = JSON.parse(readFileSync(statusPath, 'utf8'));
const project = new URL(config.API_URL).origin;
const mailpit = new URL(config.MAILPIT_URL).origin;
for (const origin of [project, mailpit]) {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'The test requires local Supabase and Mailpit.');
}
const app = 'http://127.0.0.1:56310/ironlog-app/';
const key = config.PUBLISHABLE_KEY || config.ANON_KEY;
assert.ok(key, 'Need a local publishable key');
const server = createAppServer({ basePath: '/ironlog-app/' });

async function linkFor(email, subject) {
  for (let i = 0; i < 35; i++) {
    const response = await fetch(mailpit + '/api/v1/messages');
    const { messages } = await response.json();
    const found = messages.find(message => message.To.some(to => to.Address === email) && subject.test(message.Subject));
    if (found) {
      const message = await fetch(mailpit + '/api/v1/message/' + found.ID).then(result => result.json());
      const href = message.HTML.match(/href="([^"]*\/verify\?[^"]+)"/)?.[1];
      assert.ok(href, 'Auth email includes a verification link');
      const url = new URL(href.replaceAll('&amp;', '&'));
      assert.equal(url.origin, project, 'Only use links against the local test service');
      return url.href;
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw new Error('Local SMTP did not capture the expected email.');
}

(async () => {
  await new Promise(resolve => server.listen(56310, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.IRONLOG_CHROME_PATH });
  try {
    const errors = [];
    const unique = randomUUID().slice(0, 8);
    const email = 'ironlog-' + unique + '@example.test';
    const other = 'ironlog-other-' + unique + '@example.test';
    const initial = 'IronLog-local-first-39';
    const resetPassword = 'IronLog-local-next-48';
    async function createPage() {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await context.route('https://fonts.googleapis.com/**', route => route.abort());
      await context.addInitScript(({ project, key }) => {
        if (location.hostname === '127.0.0.1' && location.port === '56310') {
          localStorage.setItem('il_supabase_config', JSON.stringify({ url: project, anonKey: key, projectRef: 'ironloglocal' }));
        }
      }, { project, key });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(app);
      return page;
    }
    async function openSignIn(page) {
      if (!await page.getByLabel('Email address').isVisible()) {
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      }
    }
    async function credentials(page, username, password) {
      await openSignIn(page);
      await page.getByLabel('Email address').fill(username);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.locator('#auth_submit_btn').click();
    }
    async function register(page, username) {
      await openSignIn(page);
      await page.locator('#tab_signup').click();
      await credentials(page, username, initial);
      await page.getByRole('status').filter({ hasText: 'Check your email' }).waitFor();
      const link = await linkFor(username, /confirm/i);
      await page.goto(link);
      await page.getByRole('heading', { name: 'How do you want to train?' }).waitFor();
      assert.equal(new URL(page.url()).hash, '');
      await page.getByRole('button', { name: 'Use my own plan' }).click();
    }

    async function logWorkout(page, plan, exercise, weight) {
      await page.getByRole('button', { name: 'Today', exact: true }).click();
      await page.locator('#workoutPlan').selectOption(plan);
      await page.getByRole('button', { name: 'Start workout' }).click();
      await page.locator('#w_' + exercise).fill(String(weight));
      await page.locator('#r_' + exercise).fill('8');
      await page.locator('#r_' + exercise).press('Enter');
      await page.getByRole('button', { name: 'Finish Workout' }).click();
    }

    const first = await createPage();
    await register(first, email);
    await first.getByRole('button', { name: 'My routines' }).click();
    const routines = first.getByRole('dialog');
    await routines.getByRole('button', { name: 'New routine' }).click();
    await routines.getByLabel('Routine name').fill('My lifting day');
    await routines.getByLabel('Add an exercise').selectOption('bp');
    await routines.getByRole('button', { name: 'Save routine' }).click();
    await routines.getByRole('button', { name: 'Set weekly schedule' }).click();
    const today = await first.evaluate(() => new Date().getDay());
    await routines.locator(`#scheduleDay${today}`).selectOption({ label: 'My lifting day' });
    await routines.getByRole('button', { name: 'Save weekly schedule' }).click();
    await logWorkout(first, '0', 'bp', 60);
    await first.getByRole('button', { name: 'Settings', exact: true }).click();
    await first.getByRole('button', { name: 'Sync now' }).click();
    await first.getByRole('status').filter({ hasText: 'Cloud backup is up to date' }).waitFor();

    const second = await createPage();
    await credentials(second, email, initial);
    await second.getByRole('heading', { name: 'My lifting day' }).waitFor();
    await second.getByRole('button', { name: 'Progress', exact: true }).click();
    await second.locator('.history-item').filter({ hasText: 'Push A' }).waitFor();
    assert.equal(await second.locator('.history-item').count(), 1);
    await Promise.all([first.context().setOffline(true), second.context().setOffline(true)]);
    await Promise.all([logWorkout(first, '1', 'lt', 55), logWorkout(second, '2', 'sq', 75)]);
    await Promise.all([first.context().setOffline(false), second.context().setOffline(false)]);
    for (const page of [first, second]) {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('button', { name: 'Sync now' }).click();
      await page.getByText('Synced', { exact: true }).first().waitFor();
    }
    for (const page of [first, second]) {
      await page.getByRole('button', { name: 'Sync now' }).click();
      await page.getByRole('button', { name: 'Progress', exact: true }).click();
      await page.locator('.history-item').filter({ hasText: 'Legs A' }).waitFor();
      await page.locator('.history-item').filter({ hasText: 'Pull A' }).waitFor();
      assert.equal(await page.locator('.history-item').count(), 3);
    }
    await second.getByRole('button', { name: 'Settings', exact: true }).click();
    await second.getByRole('button', { name: 'Sign out' }).click();
    await openSignIn(second);
    await second.getByRole('button', { name: 'Forgot password?' }).click();
    const dialog = second.getByRole('dialog');
    await dialog.getByLabel('Email address').fill(email);
    await dialog.getByRole('button', { name: 'Send reset link' }).click();
    await dialog.getByText(/Check your email for a password reset link/).waitFor();
    const passwordLink = await linkFor(email, /reset/i);
    await second.goto(passwordLink);
    await dialog.getByRole('heading', { name: /Set New Password/ }).waitFor();
    assert.equal(new URL(second.url()).hash, '');
    await second.reload();
    await dialog.getByRole('heading', { name: /Set New Password/ }).waitFor();
    await dialog.getByLabel('New password', { exact: true }).fill(resetPassword);
    await dialog.getByLabel('Confirm new password').fill(resetPassword);
    await dialog.getByRole('button', { name: 'Update password' }).click();
    await second.getByRole('status').filter({ hasText: 'Password updated' }).waitFor();
    await second.getByRole('button', { name: 'Settings', exact: true }).click();
    await second.getByRole('button', { name: 'Sign out' }).click();
    await credentials(second, email, initial);
    await second.getByRole('alert').filter({ hasText: 'Invalid login credentials' }).waitFor();
    await credentials(second, email, resetPassword);
    await second.getByRole('button', { name: 'Progress', exact: true }).click();
    await second.locator('.history-item').filter({ hasText: 'Push A' }).waitFor();

    const third = await createPage();
    await register(third, other);
    await third.getByRole('button', { name: 'Progress', exact: true }).click();
    await third.getByText('Your completed workouts will appear here.').waitFor();
    assert.equal(await third.locator('.history-item').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS real local Supabase signup, password recovery, separate accounts, and concurrent offline workout backups');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
