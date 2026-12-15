// Run against the demo-ironlog emulators only. No production credentials or writes.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { createAppServer } = require('../server.js');
const engine = process.env.IRONLOG_BROWSER_ENGINE || 'chromium';
const browserType = require(process.env.IRONLOG_PLAYWRIGHT_MODULE || 'playwright')[engine];
const proof = process.env.IRONLOG_EVIDENCE;
const prefix = '/ironlog-app/';
const projectId = 'demo-ironlog';
const project = { projectId, apiKey: 'fake-emulator-key', authDomain: projectId + '.firebaseapp.com', appId: '1:123:web:abc' };
const email = 'test-' + randomUUID().slice(0, 12) + '@example.test';
const password = 'A!' + randomUUID();
const nextPassword = 'B!' + randomUUID();
const server = createAppServer({ basePath: prefix });
const results = [];
const errors = [];
let browser, base, page;
const button = name => page.getByRole('button', { name, exact: true });
async function record(name, screenshot = false) {
  if (proof && screenshot) {
    await page.screenshot({ path: path.join(proof, engine + '-' + (results.length + 1) + '.png'),
      mask: [page.locator('input[type=password]'), page.locator('input[type=email]')] });
  }
  results.push(name);
  console.log('PASS', name);
}
async function newDevice(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.route('**/js/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript',
    body: 'export const FIREBASE_WEB = ' + JSON.stringify(project) + ';' }));
  await context.route('**/*', r => {
    const url = new URL(r.request().url());
    if (url.hostname === 'fonts.googleapis.com') return r.abort();
    if (url.hostname.endsWith('supabase.co') || url.hostname.endsWith('googleapis.com')) {
      errors.push('Unexpected live backend request to ' + url.hostname);
      return r.abort();
    }
    return r.fallback();
  });
  page = await context.newPage();
  page.setDefaultTimeout(16000);
  page.on('pageerror', err => errors.push(err.name + ': ' + err.message.slice(0,120)));
  page.on('console', m => {
    if (m.type()==='warning' && m.text().startsWith('Cloud sync failed:')) console.log(m.text().slice(0,200));
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await button('Sign in').waitFor();
  return page;
}
async function waitSync() {
  await page.evaluate(async () => { window.qaSync = (await import('./js/sync.js')).getSyncStatus; });
  await page.waitForFunction(() => window.qaSync().user && window.qaSync().status === 'synced');
}
async function login(pass, signup = false, address = email) {
  if (!await page.locator('#auth_email').isVisible()) await button('Sign in').click();
  if (signup) await page.locator('#tab_signup').click();
  await page.fill('#auth_email', address);
  await page.fill('#auth_password', pass);
  await page.locator('#auth_submit_btn').click();
}
async function logout() {
  await button('Settings').click();
  await button('Sign out').click();
  await button('Sign in').waitFor();
  assert.equal(await page.evaluate(() => window.IronLog.getCurrentUser()), null);
}
const weights = () => page.evaluate(async () => (await import('./js/state.js')).getState().w);
async function weight(value) {
  await button('Weight').click();
  await page.fill('#weightEntryDate', '2025-11-01');
  await page.fill('#quickWeightInput', String(value));
  await button('Save').click();
}
(async () => {
  if (proof) mkdirSync(proof, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port + prefix;
  browser = await browserType.launch({ executablePath: engine === 'chromium' ? process.env.IRONLOG_CHROME_PATH : undefined });
  const desktop = await newDevice(1280);
  await login(password, true);
  await button('Use my own plan').click();
  await waitSync();
  assert.equal(await page.evaluate(() => window.IronLog.getCurrentUser().email), email);
  await record('New email account reaches onboarding and syncs');
  await weight(71.5);
  await waitSync();
  const saved = await weights();
  assert.equal(saved[0].w, 71.5);
  await record('Save the first private weight entry', true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitSync();
  assert.equal(await page.evaluate(() => window.IronLog.getCurrentUser().email), email);
  await record('Authenticated reload restores the same user');
  await logout();
  assert.deepEqual(await weights(), []);
  await record('Sign-out returns to an empty guest log');
  const phone = await newDevice(390);
  await login('Wrong123!');
  await page.locator('#auth_error').waitFor();
  assert.match(await page.locator('#auth_error').innerText(), /email or password is incorrect/i);
  await record('Wrong password gives a retryable error', true);
  await login(password);
  await waitSync();
  assert.deepEqual(await weights(), saved);
  await button('Weight').click();
  await record('New browser profile restores the entry', true);
  await page.context().setOffline(true);
  await weight(73.25);
  assert.equal((await weights())[0].w, 73.25);
  await page.context().setOffline(false);
  await waitSync();
  await record('Offline edit is saved and synced on reconnect');
  await logout();
  await login(password, true, 'second-' + email);
  await waitSync();
  assert.deepEqual(await weights(), []);
  await button('Use my own plan').click();
  await waitSync();
  await logout();
  await record('Separate account on the same device has no access to the first log');
  page = desktop;
  await login(password);
  await waitSync();
  assert.equal((await weights())[0].w, 73.25);
  await button('Weight').click();
  page.once('dialog', d => d.accept());
  await button('Delete weight for 2025-11-01').click();
  await waitSync();
  await logout();
  page = phone;
  await login(password);
  await waitSync();
  assert.deepEqual(await weights(), []);
  await record('Changes and deletion propagate between both profiles');
  await logout();
  await button('Sign in').click();
  await button('Forgot password?').click();
  await page.fill('#fp_email', email);
  await page.locator('#fp_btn').click();
  await page.locator('#fp_success').waitFor();
  const response = await fetch('http://127.0.0.1:19099/emulator/v1/projects/' + projectId + '/oobCodes');
  const code = (await response.json()).oobCodes.find(o => o.email === email && o.requestType === 'PASSWORD_RESET');
  assert.ok(code);
  const link = base + '?mode=resetPassword&oobCode=' + encodeURIComponent(code.oobCode);
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.locator('#pr_password').waitFor();
  assert.equal(new URL(page.url()).search, '');
  await page.fill('#pr_password', nextPassword);
  await page.fill('#pr_confirm', 'mismatch');
  await page.locator('#pr_btn').click();
  await page.getByText('Passwords do not match.').waitFor();
  await page.fill('#pr_confirm', nextPassword);
  await page.locator('#pr_btn').click();
  await page.locator('#auth_email').waitFor();
  await login(password);
  await page.locator('#auth_error').waitFor();
  await login(nextPassword);
  await waitSync();
  await logout();
  await record('Password reset validates confirmation, rejects old password and accepts new one');
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.locator('#auth_error').waitFor();
  assert.match(await page.locator('#auth_error').innerText(), /expired|already used/i);
  assert.equal(new URL(page.url()).search, '');
  await record('Used reset links are scrubbed and rejected', true);
  await button('Close').click();
  await button('Sign in').click();
  const popupReady = page.waitForEvent('popup');
  await button('Continue with Google').click();
  const popup = await popupReady;
  await popup.waitForLoadState('domcontentloaded');
  assert.equal(new URL(popup.url()).origin, 'http://127.0.0.1:19099');
  await popup.getByText(/add new account/i).first().click();
  await popup.locator('#email-input').fill('google-' + email);
  await popup.getByRole('button', { name: /sign in with google/i }).click();
  await waitSync();
  assert.equal(await page.evaluate(() => window.IronLog.getCurrentUser().email), 'google-' + email);
  await record('Firebase Google provider emulator returns to the app', true);
  assert.deepEqual(errors, []);
  await record('No runtime errors or production database or authentication requests');
})().catch(async e => {
  console.error(e.message.replace(/https?:\S+/g, '[URL]').slice(0, 280), errors.slice(0, 3));
  if (page && !page.isClosed()) console.log('Screen', (await page.locator('body').innerText()).slice(0,300));
  if (page && !page.isClosed()) console.log('Session', await page.evaluate(async () => {
    const { cloud } = await import('./js/firebase.js');
    return [cloud.name, cloud.hasSavedAuthSession(), Object.keys(localStorage).map(s => s.split(':')[0]), window.qaSync?.().status];
  }));
  if (browser) for (const c of browser.contexts()) for(const p of c.pages()) {
    if(p.url().startsWith('http://127.0.0.1:19099/')) console.log('Popup', (await p.locator('body').innerText()).slice(0,330));
  }
  process.exitCode = 1;
}).finally(async () => {
  if (proof) writeFileSync(path.join(proof, engine + '.json'), JSON.stringify({ engine, projectId, results, success: !process.exitCode },null,2));
  await browser?.close();
  server.close();
});
