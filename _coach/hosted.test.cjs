const {chromium} = require(process.env.IRONLOG_PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const {projectId} = require('./prepare.cjs');
const origin = 'https://' + projectId + '.web.app';
const proof = process.env.IRONLOG_COACH_PROOF;
if (process.env.IRONLOG_COACH_LIVE !== '1') throw Error('Explicit live pilot check required.');
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.IRONLOG_CHROME_PATH});
  try {
    const context = await browser.newContext({viewport:{width:390,height:844}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',e=>errors.push(e.name));
    page.on('request',r=>{
      if (r.method()!=='GET' || (r.url().startsWith('http') && new URL(r.url()).origin!==origin)) errors.push(new URL(r.url()).hostname);
    });
    page.setDefaultTimeout(12000);
    const button = name=>page.getByRole('button',{name,exact:true});
    const capture = async name=>{
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if (proof) await page.screenshot({path:path.join(proof,name+'.png')});
    };
    await page.goto(origin+'/');
    await page.getByText('Try both sides').waitFor();
    await capture('pilot-home');
    await page.getByRole('link',{name:'Open workout log'}).click();
    await button('Get started').waitFor();
    assert.equal(await button('Sign in').count(),0);
    await capture('pilot-log');
    await button('Get started').click();
    await button('Use my own plan').click();
    await page.locator('#workoutPlan').selectOption('4');
    await button('Start workout').click();
    await page.locator('input[id^="w_"]').first().fill('0');
    const reps = page.locator('input[id^="r_"]').first();
    await reps.fill('8'); await reps.press('Enter');
    await page.getByText('× 8 reps').first().waitFor();
    await button('Pause rest timer').click();
    await button('Resume rest timer').waitFor();
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await context.setOffline(true);
    await page.reload();
    await button('Resume rest timer').waitFor();
    await page.getByText('× 8 reps').first().waitFor();
    await capture('pilot-offline');
    assert.deepEqual(errors,[]);
    console.log('PASS Isolated live pilot, workout start, eight reps, paused timer, offline reload, mobile fit and zero external requests');
  } finally {await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
