const {build} = require('./build.cjs');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');
const browsers = require(process.env.IRONLOG_PLAYWRIGHT_MODULE || 'playwright');
const {dir} = build();
const live = process.env.IRONLOG_COACH_LIVE === '1';
const origin = 'https://ironlog-coach-2607.web.app';
(async()=>{
  for(const name of ['chromium','firefox','webkit']) {
    const browser = await browsers[name].launch({executablePath:name==='chromium'?process.env.IRONLOG_CHROME_PATH:undefined});
    try {
      const page=await browser.newPage({viewport:{width:360,height:780},offline:!live});
      const errors=[];
      page.setDefaultTimeout(5000);
      page.on('pageerror',error=>errors.push(error.message));
      page.on('request',req=>{
        if (req.url().startsWith('http') && (!live || new URL(req.url()).origin !== origin || req.method() !== 'GET' ||
            /web-config|store\.mjs|firebase-/.test(req.url()))) errors.push('Unexpected demo network request');
      });
      const response = await page.goto(live ? origin+'/coach.html?demo' : pathToFileURL(path.join(dir,'IronLog-Coach-Demo.html')).href, {timeout:25000});
      if (live) assert.equal(response.status(),200);
      await page.locator('.client').first().waitFor();
      assert.equal(await page.locator('.client').count(),5);
      if(live && process.env.IRONLOG_COACH_PROOF)
        await page.screenshot({path:path.join(process.env.IRONLOG_COACH_PROOF,'live-'+name+'.png'),fullPage:true});
      for (const width of [320,390,768,1280]) {
        await page.setViewportSize({width,height:810});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' roster overflows '+width);
      }
      await page.locator('#search').fill('Riya');
      await page.locator('.client').click();
      await page.locator('[data-go=member-demo]').click();
      await page.locator('[data-go=claim]').click();
      await page.locator('[data-go=preview]').click();
      await page.locator('[name=effort]').selectOption('Easy');
      await page.locator('#report button').click();
      await page.locator('[data-go=cancel]').click();
      await page.getByText('2 workouts · 24 sets').waitFor();
      await page.locator('[data-go=edit]').click();
      await page.locator('#profile button.primary').click();
      await page.setViewportSize({width:320,height:740});
      await page.locator('#week').waitFor();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' plan overflows');
      await page.locator('#week button.primary').click();
      await page.getByText('Sample plan saved',{exact:false}).waitFor();
      assert.deepEqual(errors,[]);
      console.log('PASS',name,live ? 'hosted demo' : 'offline demo','320–1280 px roster, member check-in and plan editing');
    } finally {await browser.close();}
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
