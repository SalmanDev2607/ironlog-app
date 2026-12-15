const assert = require('node:assert/strict');
const { createAppServer } = require('../server.js');
const { join, resolve } = require('node:path');
const { chromium, firefox, webkit } = require(process.env.IRONLOG_PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.IRONLOG_BROWSER_ENGINE || 'chromium';
const browserType = { chromium, firefox, webkit }[engine];
assert.ok(browserType, 'Set IRONLOG_BROWSER_ENGINE to chromium, firefox, or webkit.');
const mobileContextOptions = { viewport: { width: 360, height: 800 }, isMobile: engine !== 'firefox', hasTouch: true };

const root = resolve(__dirname, '..');
const srv = createAppServer({ basePath: '/ironlog-app/' });

const fakeClient = `
window.supabase = {
  createClient() {
    let subscriber;
    let session = null;
    const rows = new Map();
    return {
      auth: {
        onAuthStateChange(fn) {
          subscriber = fn;
          queueMicrotask(() => fn('INITIAL_SESSION', session));
          return { data: { subscription: { unsubscribe() { subscriber = null; } } } };
        },
        async signInWithPassword({ email }) {
          session = { user: { id: email, email, app_metadata: {} } };
          subscriber?.('SIGNED_IN', session);
          return { data: { session } };
        },
        async setSession() {
          session = { user: { id: 'recovery@example.test', email: 'recovery@example.test' } };
          return { data: { session } };
        },
        async getSession() { return { data: { session } }; },
        async updateUser() { return {}; },
        async resetPasswordForEmail() { return {}; },
        async signOut() {
          session = null;
          subscriber?.('SIGNED_OUT', null);
          await new Promise(resolve => setTimeout(resolve, 750));
          return {};
        },
        async stopAutoRefresh() {}
      },
      from() {
        const q = {
          equals: {},
          eq(k, v) { this.equals[k] = v; return this; },
          select() { return this; },
          update(row) { this.row = row; return this; },
          async insert(row) { rows.set(row.user_id, structuredClone(row)); return {}; },
          async maybeSingle() {
            const id = this.equals.user_id;
            if (!this.row) return { data: rows.get(id) || null };
            if (rows.get(id)?.updated_at !== this.equals.updated_at) return { data: null };
            rows.set(id, structuredClone(this.row));
            return { data: { user_id: id } };
          }
        };
        return q;
      }
    };
  }
};
`;

(async () => {
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  const app = 'http://127.0.0.1:' + port + '/ironlog-app/';
  const browser = await browserType.launch({ executablePath: engine === 'chromium' ? process.env.IRONLOG_CHROME_PATH : undefined });
  try {
    const ctx = await browser.newContext(mobileContextOptions);
    await ctx.route('https://cdn.jsdelivr.net/**', route => route.abort());
    await ctx.route('https://fonts.googleapis.com/**', route => route.abort());
    const videoRequests = [];
    await ctx.route('https://www.youtube-nocookie.com/embed/**', route => {
      videoRequests.push(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: '<p>Exercise video player</p>' });
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const guestAuthRequests = [];
    page.on('request', request => {
      if (request.url().includes('/@supabase/supabase-js')) guestAuthRequests.push(request.url());
    });
    const asset = await ctx.request.head(app + 'js/app.js');
    assert.equal(asset.status(), 200);
    assert.match(asset.headers()['content-type'], /javascript/);
    const undisclosed = await ctx.request.get(app + '.git/config');
    assert.equal(undisclosed.status(), 404);
    await page.goto(app + '?tab=today');
    assert.match(await page.title(), /IronLog/);
    await page.locator('.welcome-photo').evaluate(image => image.decode());
    assert.deepEqual(guestAuthRequests, []);
    assert.equal(await page.getByLabel('Email address').count(), 0);
    await page.getByRole('button', { name: 'Get started' }).click();
    assert.equal(await page.getByRole('button', { name: 'Settings', exact: true }).count(), 0);
    assert.equal(await page.locator('.onboarding-card input, .onboarding-card select').count(), 0);
    await page.getByRole('button', { name: 'Use my own plan' }).click();
    await page.getByRole('heading', { name: 'Choose a workout' }).waitFor();
    await page.getByText('No weight logged yet').waitFor();
    assert.equal(await page.locator('#quickWeightInput').inputValue(), '');
    await page.locator('#workoutPlan').selectOption({ label: 'Legs B' });
    await page.getByRole('heading', { name: 'Legs B' }).waitFor();
    const assistantButton = page.getByRole('button', { name: 'Training assistant', exact: true });
    const assistant = page.getByRole('region', { name: 'Training assistant' });
    const question = assistant.getByRole('textbox', { name: 'Ask about training' });
    await assistantButton.click();
    await question.fill('Wassup');
    await question.press('Enter');
    await assistant.getByRole('log').getByText('Hey! How’s training going?').waitFor();
    await question.fill('wht is todays workout');
    await question.press('Enter');
    await assistant.getByRole('log').getByText(/Today's Scheduled Routine: Legs B/).waitFor();
    await assistant.getByRole('log').getByText(/Leg Press.*3 sets of 6–12/).waitFor();
    await assistant.getByRole('button', { name: 'Tomorrow', exact: true }).click();
    await assistant.getByRole('log').getByText(/scheduled for tomorrow|tomorrow.*(?:rest day|scheduled routine)/i).last().waitFor();
    await assistant.getByRole('button', { name: 'Close assistant' }).click();
    await page.locator('#workoutPlan').selectOption('4');
    await page.getByRole('button', { name: 'Start workout' }).click();
    await page.getByRole('button', { name: 'Guide', exact: true }).first().click();
    await page.getByRole('dialog').getByRole('heading', { name: 'Video instructions' }).waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Got it' }).click();
    const weight = page.locator('input[id^="w_"]').first();
    const reps = page.locator('input[id^="r_"]').first();
    const [weightBox, repsBox] = await Promise.all([weight.boundingBox(), reps.boundingBox()]);
    assert.ok(weightBox.width >= 42 && repsBox.width >= 42 && weightBox.x + weightBox.width < repsBox.x);
    await weight.fill('0');
    await reps.fill('8');
    await page.getByRole('button', { name: 'Exercises', exact: true }).click();
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    assert.equal(await weight.inputValue(), '0');
    assert.equal(await reps.inputValue(), '8');
    await reps.press('Enter');
    await page.getByText('× 8 reps').first().waitFor();
    await page.getByRole('button', { name: 'Pause rest timer' }).click();
    await page.getByRole('button', { name: 'Resume rest timer' }).waitFor();
    await assistantButton.click();
    await assistant.getByRole('button', { name: 'Close assistant' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);

    await page.reload();
    await page.getByRole('button', { name: 'Resume rest timer' }).waitFor();
    await page.getByRole('button', { name: 'Finish Workout' }).click();
    await page.getByRole('button', { name: 'Progress', exact: true }).click();
    await page.locator('.history-item').filter({ hasText: 'Pull B' }).getByText(/\b1 set$/).waitFor();
    await page.getByRole('button', { name: 'Show back' }).click();
    await page.getByText('Back view', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Exercises', exact: true }).click();
    const search = page.locator('#exerciseSearch');
    await search.pressSequentially('bench');
    assert.equal(await search.inputValue(), 'bench');
    assert.equal(await search.evaluate(el => document.activeElement === el), true);
    const exerciseResults = page.locator('#exerciseResults');
    await page.getByRole('button', { name: 'triceps', exact: true }).click();
    await exerciseResults.getByRole('button').filter({ has: page.getByText('Barbell Bench Press', { exact: true }) })
      .getByText('Also works triceps').waitFor();
    await page.getByRole('button', { name: 'calves', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'No exercises match your filters.' }).waitFor();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    assert.equal(await search.inputValue(), '');
    assert.equal(await page.getByRole('button', { name: 'all', exact: true }).getAttribute('aria-pressed'), 'true');
    await search.fill('push ups');
    await exerciseResults.getByText('Push-Ups', { exact: true }).waitFor();
    await search.fill('chin ups');
    await exerciseResults.getByText('Pull-Ups / Chin-Ups', { exact: true }).click();
    const exerciseGuide = page.getByRole('dialog');
    await exerciseGuide.getByRole('heading', { name: 'Video instructions' }).waitFor();
    assert.deepEqual(videoRequests, []);
    const player = exerciseGuide.locator('iframe.exercise-video-player');
    assert.equal(await player.count(), 0);
    await exerciseGuide.getByRole('button', { name: 'Play video for Overhand pull-up' }).click();
    await page.frameLocator('iframe.exercise-video-player').getByText('Exercise video player').waitFor();
    assert.match(await player.getAttribute('src'), /eGo4IYlbE5g/);
    await exerciseGuide.getByRole('button', { name: 'Play video for Underhand chin-up' }).click();
    await page.frameLocator('iframe.exercise-video-player').getByText('Exercise video player').waitFor();
    assert.equal(await player.count(), 1);
    assert.match(await player.getAttribute('src'), /e1YSApl-QcM/);
    assert.match(await exerciseGuide.getByRole('link', { name: 'Watch on YouTube for Underhand chin-up' })
      .getAttribute('href'), /e1YSApl-QcM$/);
    assert.ok(await player.evaluate(element => element.offsetHeight) >= 200);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
    await exerciseGuide.getByRole('button', { name: 'Got it' }).click();
    assert.equal(await page.locator('iframe.exercise-video-player').count(), 0);
    await page.getByRole('button', { name: 'Add exercise' }).click();
    await page.getByLabel('Exercise Name').fill('<b>Custom lift</b>');
    await page.getByLabel('YouTube video URL').fill('https://youtu.be/lWFknlOTbyM');
    await page.getByRole('button', { name: 'Save Exercise' }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Exercises', exact: true }).click();
    await search.fill('custom lift');
    await page.getByText('<b>Custom lift</b>', { exact: true }).waitFor();
    assert.equal(await page.locator('#exerciseResults b b').count(), 0);
    await exerciseResults.getByText('<b>Custom lift</b>', { exact: true }).click();
    assert.match(await exerciseGuide.getByRole('link', { name: 'Watch on YouTube' }).getAttribute('href'), /lWFknlOTbyM$/);
    await exerciseGuide.getByRole('button', { name: 'Edit video' }).click();
    await exerciseGuide.getByLabel('YouTube video URL').clear();
    await exerciseGuide.getByRole('button', { name: 'Save video' }).click();
    await exerciseGuide.getByRole('button', { name: 'Add video' }).waitFor();
    assert.equal(await exerciseGuide.getByRole('link', { name: 'Watch on YouTube' }).count(), 0);
    await exerciseGuide.getByRole('button', { name: 'Got it' }).click();

    const send = assistant.getByRole('button', { name: 'Send question' });
    await assistantButton.click();
    await question.fill('Hi, how do I do a Romanian deadlift?');
    await question.press('Enter');
    await assistant.getByRole('log').getByText(/Romanian Deadlift.*primarily trains/).waitFor();
    await assistant.getByRole('button', { name: 'Open exercise guide' }).click();
    await exerciseGuide.getByRole('heading', { name: /Romanian Deadlift/ }).waitFor();
    await exerciseGuide.getByRole('button', { name: 'Got it' }).click();
    await assistant.getByRole('button', { name: 'Show video', exact: true }).click();
    await assistant.getByRole('log').getByText(/You’ll find the Romanian Deadlift.*demonstration/).waitFor();
    await question.fill('A draft');
    await question.press('End');
    await question.press('Shift+Enter');
    assert.ok((await question.inputValue()).endsWith('\n'));
    await question.fill('What was my last workout?');
    await send.click();
    await assistant.getByText(/Your last completed workout was/).waitFor();

    let finishCloudResponse;
    const cloudResponse = new Promise(resolve => { finishCloudResponse = resolve; });
    let releaseStoppedResponse;
    const stoppedResponse = new Promise(resolve => { releaseStoppedResponse = resolve; });
    let cloudMode = 'unavailable';
    const cloudPayloads = [];
    await page.exposeFunction('mockCoachRequest', async payload => {
      cloudPayloads.push(payload);
      if (cloudMode === 'unavailable') {
        await cloudResponse;
        return { status: 503, body: JSON.stringify({ error: { message: 'Provider unavailable in test' } }) };
      }
      if (cloudMode === 'hold') await stoppedResponse;
      const parts = ['**Cloud coach**', '\n\n1. A practical next step.'];
      const body = parts.map(content => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`).join('') + 'data: [DONE]\n\n';
      return { status: 200, body };
    });
    await page.evaluate(() => {
      const originalFetch = window.fetch;
      window.coachRequests = 0;
      window.fetch = async (url, options) => {
        if (new URL(url, location.href).hostname !== 'api.openai.com') return originalFetch(url, options);
        if (url !== 'https://api.openai.com/v1/chat/completions' || options.method !== 'POST' ||
            options.headers.Authorization !== 'Bearer mock-provider-key') {
          throw new Error('Unexpected provider request');
        }
        window.coachRequests++;
        const aborted = new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
        });
        const reply = await Promise.race([window.mockCoachRequest(JSON.parse(options.body)), aborted]);
        return new Response(reply.body, { status: reply.status, headers: { 'Content-Type': 'text/event-stream' } });
      };
    });
    await assistant.getByRole('button', { name: 'Assistant settings' }).click();
    await exerciseGuide.getByLabel('AI provider').selectOption('openai');
    await exerciseGuide.getByLabel('Personal API key').fill('mock-provider-key');
    await exerciseGuide.getByRole('button', { name: 'Save settings' }).click();
    await question.fill('How does progressive overload work?');
    await send.click();
    const busy = assistant.getByRole('status').filter({ hasText: 'Working on your answer' });
    await busy.waitFor();
    assert.equal(await send.isDisabled(), true);
    await assistant.getByRole('button', { name: 'Close assistant' }).click();
    await assistantButton.click();
    await busy.waitFor();
    finishCloudResponse();
    await assistant.getByText('Cloud answer unavailable. Showing an offline answer.').waitFor();
    await assistant.getByRole('log').getByText(/Use double progression/).waitFor();
    assert.equal(await send.isDisabled(), false);
    assert.equal(cloudPayloads[0].messages.length, 2);
    assert.equal(cloudPayloads[0].stream, true);

    cloudMode = 'success';
    await assistant.getByRole('button', { name: 'Assistant settings' }).click();
    await exerciseGuide.getByLabel('Include recent chat messages in cloud requests').check();
    await exerciseGuide.getByRole('button', { name: 'Save settings' }).click();
    await question.fill('Why?');
    await question.press('Enter');
    await assistant.getByRole('log').getByText('A practical next step.', { exact: true }).waitFor();
    assert.ok(cloudPayloads[1].messages.length > 2);
    assert.equal(cloudPayloads[1].messages[1].role, 'user');
    assert.equal(cloudPayloads[1].messages[2].role, 'assistant');
    assert.match(cloudPayloads[1].messages.at(-1).content, /Why\?$/);

    cloudMode = 'hold';
    await question.fill('How does cloud backup work?');
    await question.press('Enter');
    await page.waitForFunction(() => window.coachRequests === 3);
    await busy.waitFor();
    await assistant.getByRole('button', { name: 'Stop reply' }).click();
    await assistant.getByRole('log').getByText('Reply stopped.', { exact: true }).waitFor();
    releaseStoppedResponse();
    cloudMode = 'success';
    await assistant.getByRole('button', { name: 'Try again' }).click();
    await assistant.getByRole('log').getByText('A practical next step.', { exact: true }).nth(1).waitFor();
    assert.equal(await assistant.getByRole('log').getByText('How does cloud backup work?', { exact: true }).count(), 1);

    await assistant.getByRole('button', { name: 'New chat' }).click();
    await exerciseGuide.getByRole('button', { name: 'Start new chat' }).click();
    await assistant.getByRole('button', { name: 'My week in training' }).click();
    await assistant.getByRole('log').getByText('Your training this week', { exact: true }).waitFor();
    assert.equal(await assistant.getByRole('log').getByText('A practical next step.', { exact: true }).count(), 0);
    await question.press('Escape');
    assert.ok(await assistantButton.evaluate(el => el === document.activeElement));

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.getByLabel('Display theme').selectOption('system');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    const backup = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download backup' }).click();
    assert.match((await backup).suggestedFilename(), /^ironlog-backup-/);
    const csv = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export workouts (CSV)' }).click();
    assert.match((await csv).suggestedFilename(), /^ironlog-workouts-/);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    if (engine === 'chromium') await ctx.setOffline(true);
    else await new Promise(resolve => srv.close(resolve));
    await page.goto(app + 'index.html?tab=progress');
    await page.getByRole('heading', { name: 'Workout History' }).waitFor();
    await page.getByRole('button', { name: 'Exercises', exact: true }).click();
    await search.fill('push ups');
    await exerciseResults.getByText('Push-Ups', { exact: true }).click();
    await exerciseGuide.getByRole('heading', { name: 'Execution Steps' }).waitFor();
    // Browser network emulation does not always update the page's navigator.onLine.
    await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
    await exerciseGuide.getByRole('button', { name: 'Play video' }).click();
    await exerciseGuide.getByText('Connect to the internet to watch.').waitFor();
    assert.equal(await player.count(), 0);
    await exerciseGuide.getByRole('button', { name: 'Got it' }).click();
    await assistantButton.click();
    await question.fill('Where are the exercise videos?');
    await question.press('Enter');
    await assistant.getByRole('log').getByText(/Written form steps are available offline/).waitFor();
    assert.deepEqual(errors, []);
    await ctx.close();
    if (!srv.listening) await new Promise(resolve => srv.listen(port, '127.0.0.1', resolve));
    console.log('PASS mobile workout, rest timer, exercise videos, assistant answers, cloud fallback, exports, and offline startup');

    const workoutContext = await browser.newContext(mobileContextOptions);
    await workoutContext.route('https://cdn.jsdelivr.net/**', route => route.abort());
    await workoutContext.route('https://fonts.googleapis.com/**', route => route.abort());
    const training = await workoutContext.newPage();
    const trainingErrors = [];
    training.on('pageerror', err => trainingErrors.push(err.message));
    await training.goto(app);
    await training.getByRole('button', { name: 'Get started' }).click();
    await training.getByRole('button', { name: 'Use my own plan' }).click();
    await training.getByRole('button', { name: 'My routines' }).click();
    const workoutDialog = training.getByRole('dialog');
    await workoutDialog.getByRole('button', { name: 'New routine' }).click();
    await workoutDialog.getByLabel('Routine name').fill('Gym strength');
    await workoutDialog.getByLabel('Add an exercise').selectOption('bp');
    await workoutDialog.getByLabel('Add an exercise').selectOption('lt');
    const pulldownTargets = workoutDialog.getByRole('group', { name: 'Lat Pulldown' });
    await pulldownTargets.getByLabel('Sets').fill('4');
    await pulldownTargets.getByLabel('Reps').fill('8-10');
    await pulldownTargets.getByLabel('Rest (sec)').fill('120');
    await workoutDialog.getByRole('button', { name: 'Move exercise 2 up' }).click();
    await workoutDialog.getByRole('button', { name: 'Save routine' }).click();
    await workoutDialog.getByRole('button', { name: 'Set weekly schedule' }).click();
    const routineDay = await training.evaluate(() => new Date().getDay());
    await workoutDialog.locator(`#scheduleDay${routineDay}`).selectOption({ label: 'Gym strength' });
    await workoutDialog.getByRole('button', { name: 'Save weekly schedule' }).click();
    await training.reload();
    await training.getByRole('heading', { name: 'Gym strength' }).waitFor();
    const lifts = training.locator('#app .c h3');
    assert.match(await lifts.first().textContent(), /Lat Pulldown/i);
    await training.getByText('4 working sets', { exact: true }).waitFor();
    await training.getByText('8–10 reps', { exact: true }).waitFor();
    await training.getByRole('button', { name: 'Start workout' }).click();
    assert.equal(await training.locator('#r_lt').inputValue(), '8');
    await training.getByRole('button', { name: 'Plate calculator' }).click();
    await workoutDialog.getByLabel('Total weight (kg)').fill('101');
    await workoutDialog.getByText('100 kg total', { exact: true }).waitFor();
    await workoutDialog.getByRole('button', { name: 'Close' }).click();
    await training.getByLabel('Workout notes').fill('Controlled tempo');
    await training.getByLabel('Workout notes').press('Tab');

    const bench = training.locator('.c').filter({ has: training.locator('#w_bp') });
    await bench.locator('#w_bp').fill('100');
    await bench.locator('#r_bp').fill('2');
    await bench.getByRole('button', { name: 'Log warm-up' }).click();
    await bench.getByText('0 / 3 working sets', { exact: true }).waitFor();
    await bench.locator('#w_bp').fill('65');
    await bench.locator('#r_bp').fill('8');
    await bench.getByRole('button', { name: 'Log set', exact: true }).click();
    await bench.getByRole('button', { name: 'Edit set 2' }).click();
    await workoutDialog.getByLabel('Weight (kg)').fill('70');
    await workoutDialog.getByRole('button', { name: 'Save set' }).click();
    assert.equal(await training.evaluate(() => document.documentElement.scrollWidth), 360);
    await training.reload();
    await training.getByRole('button', { name: 'Finish Workout' }).click();
    await training.getByRole('button', { name: 'Progress', exact: true }).click();
    const calendar = training.getByRole('region', { name: 'Training calendar' });
    const workoutDay = calendar.getByRole('button', { name: /, 1 workout$/ });
    const workoutDate = await workoutDay.getAttribute('data-history-date');
    const historyInput = training.getByLabel('Filter by date');
    await historyInput.evaluate(input => { input.dataset.keepField = 'true'; });
    await historyInput.fill('2020-01-15');
    await training.getByText('No workout logged on this date.').waitFor();
    assert.equal(await historyInput.getAttribute('data-keep-field'), 'true');
    await calendar.getByRole('button', { name: 'Next month' }).click();
    assert.equal(await historyInput.inputValue(), '2020-01-15');
    await training.getByRole('button', { name: 'Show all', exact: true }).click();
    await training.locator('.history-item').getByText(/Gym strength/).waitFor();
    await historyInput.fill(workoutDate);
    assert.equal(await workoutDay.getAttribute('aria-pressed'), 'true');
    await workoutDay.click();
    assert.equal(await historyInput.inputValue(), '');
    await workoutDay.click();
    await training.locator('.history-item').filter({ hasText: 'Gym strength' }).click();
    await workoutDialog.getByText('Controlled tempo').waitFor();
    await workoutDialog.getByText('Warm-up', { exact: true }).waitFor();
    await workoutDialog.getByRole('button', { name: 'Edit workout' }).click();
    await workoutDialog.getByLabel('Workout name').fill('Gym strength corrected');
    const benchFields = workoutDialog.getByRole('group').filter({ hasText: /Bench Press · Set 2/i });
    await benchFields.getByLabel('Weight (kg)').fill('72.5');
    await workoutDialog.getByRole('button', { name: 'Save changes' }).click();
    await workoutDialog.getByRole('heading', { name: 'Gym strength corrected' }).waitFor();
    await workoutDialog.getByRole('button', { name: 'Close' }).click();
    await training.getByLabel('View records and past sets').selectOption('bp');
    await workoutDialog.getByText('Heaviest working set').waitFor();
    await workoutDialog.locator('.exercise-records').getByText('72.5 kg × 8', { exact: true }).waitFor();
    assert.equal(await workoutDialog.getByText('100 kg × 2', { exact: true }).count(), 0);
    await workoutDialog.getByRole('button', { name: 'Close' }).click();
    await training.getByRole('button', { name: 'Today', exact: true }).click();
    await training.getByRole('button', { name: 'Start workout' }).click();
    assert.equal(await training.locator('#w_bp').inputValue(), '72.5');
    assert.equal(await training.locator('#r_bp').inputValue(), '8');
    await training.getByRole('button', { name: 'Weight', exact: true }).click();
    const past = '2020-01-15';
    await training.getByLabel('Date', { exact: true }).fill(past);
    await training.getByLabel('Body weight in kg').fill('72');
    await training.getByRole('button', { name: 'Save', exact: true }).click();
    await training.getByRole('button', { name: `Edit weight for ${past}` }).click();
    assert.equal(await training.getByLabel('Date', { exact: true }).inputValue(), past);
    await training.getByLabel('Body weight in kg').fill('71.5');
    await training.getByRole('button', { name: 'Save', exact: true }).click();
    await training.getByRole('row').filter({ hasText: past }).getByText('71.5 kg', { exact: true }).waitFor();
    await training.getByRole('button', { name: 'Body', exact: true }).click();
    await training.getByLabel('Measurement date').fill(past);
    await training.getByLabel('chest (cm)', { exact: true }).fill('92');
    await training.getByRole('button', { name: 'Save measurements' }).click();
    await training.getByRole('button', { name: 'Body', exact: true }).click();
    await training.getByLabel('waist (cm)', { exact: true }).fill('81');
    await training.getByRole('button', { name: 'in', exact: true }).click();
    assert.equal(await training.getByLabel('waist (in)', { exact: true }).inputValue(), '31.89');
    await training.getByRole('button', { name: 'Save measurements' }).click();
    const measurements = await training.evaluate(() => JSON.parse(localStorage.getItem('il')).m);
    assert.deepEqual(measurements[0], { d: past, v: { chest: 92 } });
    assert.deepEqual(measurements[1].v, { waist: 81 });
    await training.getByRole('heading', { name: '1-Month Growth Forecast' }).waitFor();
    assert.deepEqual(trainingErrors, []);
    await workoutContext.close();
    console.log('PASS routines, set editing, records, calendar, dated weight entries, and partial measurements');

    const personalContext = await browser.newContext(mobileContextOptions);
    await personalContext.route('https://cdn.jsdelivr.net/**', route => route.abort());
    const personal = await personalContext.newPage();
    await personal.goto(app);
    await personal.getByRole('button', { name: 'Get started' }).click();
    await personal.getByRole('button', { name: 'Get a workout plan' }).click();
    const planDialog = personal.getByRole('dialog');
    await planDialog.getByRole('heading', { name: 'Your week at a glance' }).waitFor();
    await planDialog.getByLabel('What do you want to build?').selectOption('arms');
    await planDialog.getByLabel('How do you like to train?').selectOption('machines');
    await planDialog.getByText('Focus: biceps, triceps.', { exact: true }).waitFor();
    assert.ok(await planDialog.locator('#planPreviewDays').getByText('Triceps Cable Pushdown', { exact: true }).count());
    await planDialog.getByLabel('What do you want to build?').selectOption('balanced');
    await planDialog.getByLabel('How do you like to train?').selectOption('balanced');
    const weekday = await personal.evaluate(() => new Date().getDay());
    assert.equal(await planDialog.locator(`input[name="trainingDay"][value="${weekday}"]`).isChecked(), true);
    await planDialog.getByLabel('Training goal').selectOption('lose');
    const secondWorkout = planDialog.locator('#planPreviewDays details').nth(1);
    if (await secondWorkout.getAttribute('open') === null) await secondWorkout.locator('summary').click();
    await planDialog.getByLabel('Equipment').selectOption('bodyweight');
    await secondWorkout.getByText('Bodyweight Squat', { exact: true }).waitFor();
    assert.notEqual(await secondWorkout.getAttribute('open'), null);
    await planDialog.getByRole('button', { name: 'Cancel' }).click();
    await personal.getByRole('heading', { name: 'How do you want to train?' }).waitFor();
    await personal.getByRole('button', { name: 'Get a workout plan' }).click();
    await planDialog.getByLabel('Training goal').selectOption('lose');
    await planDialog.getByLabel('Equipment').selectOption('bodyweight');
    await planDialog.getByLabel('Time per workout').selectOption('30');
    for (let value = 0; value < 7; value++) {
      const input = planDialog.locator(`input[name="trainingDay"][value="${value}"]`);
      if (await input.isChecked() !== (value === weekday)) await input.locator('..').click();
    }
    await planDialog.getByText('Lose fat · 1 workout per week').waitFor();
    await planDialog.getByText('Bodyweight Squat', { exact: true }).filter({ visible: true }).waitFor();
    await planDialog.getByText(/2 × .* reps · \d+s rest/).first().waitFor();
    await planDialog.getByText('Optional activity · 10 min').waitFor();
    await planDialog.getByRole('button', { name: 'Use this plan' }).click();
    await personal.getByRole('heading', { name: /Full body/ }).waitFor();
    await personal.getByRole('heading', { name: 'Optional activity' }).waitFor();
    await personal.getByRole('button', { name: 'Browse training plans' }).click();
    await planDialog.getByRole('button', { name: 'Preview IronLog plan' }).click();
    await planDialog.getByText('Exercises to leave out', { exact: true }).click();
    await planDialog.getByRole('checkbox', { name: 'Bodyweight Squat', exact: true }).check();
    await planDialog.getByRole('button', { name: 'Use this plan' }).click();
    await personal.getByRole('heading', { name: 'Bodyweight Reverse Lunge' }).waitFor();
    assert.equal(await personal.getByRole('heading', { name: 'Bodyweight Squat', exact: true }).count(), 0);
    assert.equal(await personal.evaluate(() => document.documentElement.scrollWidth), 360);
    await personal.getByRole('button', { name: 'Start workout' }).click();
    assert.equal(await personal.locator('#w_reverse_lunge').inputValue(), '0');
    await personal.locator('#r_reverse_lunge').press('Enter');
    await personal.getByRole('button', { name: 'Settings', exact: true }).click();
    await personal.getByRole('button', { name: 'Browse training plans' }).click();
    await planDialog.getByRole('button', { name: 'Use my own plan' }).click();
    await personal.getByRole('button', { name: 'Browse training plans' }).click();
    await planDialog.getByRole('button', { name: 'Preview IronLog plan' }).click();
    assert.equal(await planDialog.getByLabel('Equipment').inputValue(), 'bodyweight');
    await planDialog.getByLabel('Equipment').selectOption('dumbbells');
    await planDialog.getByLabel('How do you like to train?').selectOption('free');
    await planDialog.getByLabel('Training goal').selectOption('gain');
    await planDialog.getByRole('button', { name: 'Use this plan' }).click();
    await personal.reload();
    await personal.getByRole('heading', { name: 'Bodyweight Reverse Lunge' }).waitFor();
    await personal.getByRole('heading', { name: 'Optional activity' }).waitFor();
    await personal.getByRole('button', { name: 'Finish Workout' }).click();
    await personal.getByRole('heading', { name: 'Goblet Squat' }).waitFor();
    assert.equal(await personal.getByRole('heading', { name: 'Optional activity' }).count(), 0);
    await personal.getByRole('button', { name: 'Start workout' }).click();
    assert.equal(await personal.locator('#w_goblet').inputValue(), '');
    await personalContext.close();
    console.log('PASS goal-based workouts, equipment, scheduled days, exercise exclusions, and active plan preservation');

    const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await desktop.addInitScript({ content: fakeClient });
    await desktop.route('https://fonts.googleapis.com/**', route => route.abort());
    const auth = await desktop.newPage();
    const authErrors = [];
    auth.on('pageerror', err => authErrors.push(err.message));
    await auth.goto(app);
    await auth.getByRole('button', { name: 'Sign in', exact: true }).click();
    await auth.evaluate(() => {
      const fetchOriginal = window.fetch;
      window.fetch = (url, options) => {
        if (String(url).endsWith('/auth/v1/settings')) return Promise.reject(new TypeError('Failed to fetch'));
        return fetchOriginal(url, options);
      };
    });
    await auth.getByRole('button', { name: 'Continue with Google' }).click();
    await auth.getByRole('alert').filter({ hasText: 'Try another network' }).waitFor();
    await auth.getByRole('button', { name: 'Continue on this device' }).click();
    await auth.getByRole('heading', { name: 'How do you want to train?' }).waitFor();
    await auth.evaluate(() => sessionStorage.clear());
    await auth.goto(app + 'index.html#error=access_denied&error_description=User+denied+access');
    await auth.getByRole('alert').filter({ hasText: 'Sign-in was declined' }).waitFor();
    assert.equal(new URL(auth.url()).hash, '');

    const invalidEmail = auth.getByLabel('Email address');
    await invalidEmail.fill('75.0');
    await auth.getByLabel('Password', { exact: true }).fill('test-password');
    await auth.locator('#auth_submit_btn').click();
    await auth.getByRole('alert').filter({ hasText: 'Enter a valid email address.' }).waitFor();
    assert.equal(await invalidEmail.getAttribute('aria-invalid'), 'true');
    assert.equal(await invalidEmail.getAttribute('autocomplete'), 'section-ironlog-auth username');
    assert.equal(await invalidEmail.evaluate(el => document.activeElement === el), true);
    await auth.getByRole('button', { name: 'Forgot password?' }).click();
    const resetEmail = auth.locator('#fp_email');
    await resetEmail.fill('75.0');
    await auth.getByRole('button', { name: 'Send reset link' }).click();
    await auth.getByRole('dialog').getByRole('alert').filter({ hasText: 'Enter a valid email address.' }).waitFor();
    await auth.getByRole('button', { name: /Back to Sign In/ }).click();
    console.log('PASS numeric autofill values are rejected by sign-in and password reset without calling Supabase');
    async function openSignIn() {
      if (!await auth.getByLabel('Email address').isVisible()) {
        await auth.getByRole('button', { name: 'Sign in', exact: true }).click();
      }
    }
    async function signIn(email) {
      await openSignIn();
      await auth.getByLabel('Email address').fill(email);
      await auth.getByLabel('Password', { exact: true }).fill('smoke-test');
      await auth.getByLabel('Password', { exact: true }).press('Enter');
    }
    await signIn('one@example.test');
    await auth.getByRole('button', { name: 'Use my own plan' }).click();
    await auth.locator('#workoutPlan').selectOption('0');
    await auth.getByRole('button', { name: 'Start workout' }).click();
    await auth.getByRole('button', { name: 'Settings', exact: true }).click();
    await auth.getByRole('button', { name: 'Sync now' }).click();
    await auth.getByRole('button', { name: 'Sign out' }).click();
    await openSignIn();
    await auth.getByRole('button', { name: 'Forgot password?' }).click();
    const resetDialog = auth.getByRole('dialog');
    await resetDialog.getByLabel('Email address').fill('one@example.test');
    await resetDialog.getByRole('button', { name: 'Send reset link' }).click();
    await resetDialog.getByText(/Check your email for a password reset link/).waitFor();
    await resetDialog.getByRole('button', { name: /Back to Sign In/ }).click();
    await signIn('two@example.test');
    await auth.getByRole('heading', { name: 'How do you want to train?' }).waitFor();
    await auth.getByRole('button', { name: 'Use my own plan' }).click();
    await auth.getByRole('button', { name: 'Settings', exact: true }).click();
    await auth.getByRole('button', { name: 'Sign out' }).click();
    await signIn('one@example.test');
    await auth.getByRole('button', { name: 'Today', exact: true }).click();
    await auth.getByRole('button', { name: 'Finish Workout' }).waitFor();
    await auth.goto(app + '?tab=today#access_token=test-access&refresh_token=test-refresh&type=recovery');
    await auth.getByRole('heading', { name: /Set New Password/ }).waitFor();
    assert.equal(new URL(auth.url()).hash, '');
    await auth.getByLabel('New password', { exact: true }).fill('smoke-test-2');
    await auth.getByLabel('Confirm new password').fill('smoke-test-2');
    await auth.getByRole('button', { name: 'Update password' }).click();
    await auth.getByRole('status').filter({ hasText: 'Password updated' }).waitFor();
    assert.deepEqual(authErrors, []);
    await desktop.close();
    console.log('PASS desktop email sign-in, account isolation, active-workout preservation, manual sync, and password recovery with simulated Supabase');

    const standalone = await browser.newContext({ offline: true });
    const file = await standalone.newPage();
    const fileErrors = [];
    file.on('pageerror', err => fileErrors.push(err.message));
    await file.goto('file://' + join(root, 'standalone.html'));
    await file.locator('.welcome-photo').evaluate(image => image.decode());
    await file.getByRole('button', { name: 'Get started' }).click();
    await file.getByRole('button', { name: 'Use my own plan' }).click();
    await file.getByRole('button', { name: 'Start empty workout' }).click();
    await file.getByRole('heading', { name: 'Add your first exercise' }).waitFor();
    await file.getByRole('button', { name: 'Add exercise' }).click();
    const fileGuide = file.getByRole('dialog');
    const liftSearch = fileGuide.getByLabel('Search by name or muscle');
    await liftSearch.fill('not-an-exercise');
    await fileGuide.getByRole('status').getByText(/No exercises found/).waitFor();
    await liftSearch.fill('bench press');
    await fileGuide.getByText('Barbell Bench Press', { exact: true }).click();
    await file.getByRole('heading', { name: 'Barbell Bench Press' }).waitFor();
    assert.equal(await file.locator('#w_bp').inputValue(), '');
    await file.getByRole('button', { name: 'Finish Workout' }).waitFor();
    await file.getByRole('button', { name: 'Guide', exact: true }).click();
    await fileGuide.getByRole('heading', { name: 'Execution Steps' }).waitFor();
    assert.match(await fileGuide.getByRole('link', { name: 'Watch on YouTube' }).getAttribute('href'), /lWFknlOTbyM$/);
    assert.equal(await fileGuide.getByRole('button', { name: 'Play video' }).count(), 0);
    assert.deepEqual(fileErrors, []);
    await standalone.close();
    console.log('PASS offline standalone file opens and starts a workout');

    const beginners = await browser.newContext({ ...mobileContextOptions, viewport: { width: 320, height: 790 } });
    await beginners.route('https://fonts.googleapis.com/**', route => route.abort());
    const firstGym = await beginners.newPage();
    const firstGymErrors = [];
    firstGym.on('pageerror', error => firstGymErrors.push(error.message));
    await firstGym.goto(app);
    await firstGym.getByRole('button', { name: 'Get started' }).click();
    await firstGym.getByRole('button', { name: 'First gym workout', exact: true }).click();
    const intro = firstGym.getByRole('dialog', { name: 'First gym workout' });
    assert.equal(await intro.getByRole('listitem').count(), 3);
    await intro.getByLabel('Weight shown on your machines').selectOption('lbs');
    await intro.getByRole('button', { name: 'Start first workout' }).click();
    const skipMachine = firstGym.getByRole('button', { name: 'Skip', exact: true });
    for (let count = 0; count < 3; count++) await skipMachine.first().click();
    await firstGym.reload();
    await firstGym.getByRole('button', { name: 'Restore skipped machines' }).click();
    assert.equal(await skipMachine.count(), 3);
    assert.equal(await firstGym.getByText('0 / 1 working set', { exact: true }).count(), 3);
    const firstLift = firstGym.locator('.today-exercises .c').filter({ has: firstGym.getByRole('heading', { name: 'Leg Extension Machine' }) });
    assert.equal(await firstGym.getByRole('button', { name: 'Training assistant', exact: true }).isVisible(), true);
    assert.equal(await firstGym.locator('#chat-fab').isVisible(), false);
    await firstLift.getByRole('button', { name: 'Guide', exact: true }).click();
    const setupGuide = firstGym.getByRole('dialog', { name: 'Leg Extension Machine' });
    await setupGuide.getByRole('heading', { name: 'Video instructions' }).waitFor();
    await setupGuide.getByRole('heading', { name: 'Execution Steps' }).waitFor();
    await setupGuide.getByText(/Start with the lightest setting you can control/).waitFor();
    await setupGuide.getByRole('button', { name: 'Got it' }).click();
    assert.equal(await firstLift.getByLabel('Weight (lbs)').inputValue(), '');
    assert.equal(await firstLift.getByLabel('Reps', { exact: true }).inputValue(), '');
    await firstLift.getByLabel('Weight (lbs)').fill('10');
    await firstLift.getByLabel('Reps', { exact: true }).fill('8');
    await firstLift.getByRole('button', { name: 'Log set', exact: true }).click();
    await firstLift.getByText('Set saved', { exact: true }).waitFor();
    await firstGym.getByRole('button', { name: 'Pause rest timer' }).click();
    await firstGym.reload();
    const next = firstLift.getByRole('button', { name: 'Next exercise', exact: true });
    await next.click();
    const nextLift = firstGym.getByRole('heading', { name: 'Chest Press Machine' });
    assert.equal(await nextLift.evaluate(heading => heading === document.activeElement), true);
    await firstGym.getByRole('button', { name: 'Dismiss rest timer' }).click();
    const secondLift = firstGym.locator('.today-exercises .c').filter({ has: nextLift });
    await secondLift.getByRole('button', { name: 'Skip', exact: true }).click();
    assert.equal(await nextLift.count(), 0);
    const lastLift = firstGym.locator('.today-exercises .c').filter({ has: firstGym.getByRole('heading', { name: 'Seated Cable Row' }) });
    await lastLift.getByLabel('Weight (lbs)').fill('15');
    await lastLift.getByLabel('Reps', { exact: true }).fill('9');
    await lastLift.getByRole('button', { name: 'Log set', exact: true }).click();
    await lastLift.getByRole('button', { name: 'Save first workout' }).click();
    await firstGym.getByRole('button', { name: 'Get a workout plan', exact: true }).waitFor();
    await firstGym.getByRole('button', { name: 'Progress', exact: true }).click();
    await firstGym.getByRole('heading', { name: 'Workout History', exact: true }).waitFor();
    await firstGym.locator('.history-item').getByText(/First gym workout/).waitFor();
    const firstWorkout = await firstGym.evaluate(() => JSON.parse(localStorage.getItem('il')));
    assert.equal(firstWorkout.s[0].sets.length, 2);
    assert.equal(firstWorkout.s[0].n, 'First gym workout');
    assert.equal(firstWorkout.wu, 'lbs');
    assert.deepEqual(firstWorkout.w, []);
    assert.equal(await firstGym.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.deepEqual(firstGymErrors, []);
    await beginners.close();
    console.log('PASS first-ever gym workout, no account or profile inputs, written and video guides, rest, resume, skip, and history');
  } finally {
    await browser.close();
    srv.close();
  }
})().catch(err => {
  console.error(err);
  srv.close();
  process.exitCode = 1;
});
