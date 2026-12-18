const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const {build}=require('./build.cjs');
process.env.IRONLOG_COACH_SITE='ironlog-app-178a8';
assert.throws(()=>build({hosting:true}),/separate pilot/);
process.env.IRONLOG_COACH_SITE='ironlog-coach-2607';
process.env.IRONLOG_COACH_AUTH='preview';
const preview = build({hosting:true});
assert.equal(JSON.parse(fs.readFileSync(path.join(preview.dir,'firebase.json'))).hosting.public,'preview');
assert.deepEqual(fs.readdirSync(path.join(preview.dir,'preview')).sort(),['coach.html','index.html']);
process.env.IRONLOG_COACH_AUTH='pending';
const pending = build({hosting:true});
assert.match(fs.readFileSync(path.join(pending.output,'_coach/flag.mjs'),'utf8'),/pending = true/);
assert.match(fs.readFileSync(path.join(pending.output,'js/firebase.js'),'utf8'),/supportsCloudAuth: \(\) => false/);
assert.match(fs.readFileSync(path.join(pending.output,'index.html'),'utf8'),/Saved on this device only/);
process.env.IRONLOG_COACH_AUTH='email';
const mail = build({hosting:true});
assert(!fs.readFileSync(path.join(mail.output,'js/app.js'),'utf8').includes('id="googleButton"'));
assert.match(fs.readFileSync(path.join(mail.output,'_coach/flag.mjs'),'utf8'),/googleEnabled = false/);
process.env.IRONLOG_COACH_AUTH='google';
const {dir,output}=build({hosting:true});
const cfg=JSON.parse(fs.readFileSync(path.join(dir,'firebase.json')));
assert.equal(cfg.hosting.site,'ironlog-coach-2607');
assert.deepEqual(cfg.hosting.redirects,[{source:'/',destination:'/coach.html',type:302}]);
assert.equal(cfg.hosting.public,'public');
assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(output,'web-config.json')))).sort(),['apiKey','appId','authDomain','projectId']);
const files=fs.readdirSync(output,{recursive:true});
assert(!files.some(n=>/\.rules$|\.md$|\.cjs$|\.test\.|\.env|firebase\.json|standalone|credentials|service.account/i.test(n)));
for (const n of files.filter(f=>/\.(?:js|mjs)$/.test(f)&&!f.startsWith('js/vendor'))) {
  cp.execFileSync(process.execPath,['--input-type=module','--check'],{input:fs.readFileSync(path.join(output,n))});
}
assert(fs.readFileSync(path.join(output,'js/firebase.js'),'utf8').includes('of [location.host]'));
assert(!fs.readFileSync(path.join(output,'js/chatbot.js'),'utf8').includes('id="ai-settings"'));
assert.match(fs.readFileSync(path.join(output,'js/firebase-config.js'),'utf8'),/ironlog-coach-2607/);
for (const file of files.filter(f=>/\.(?:js|mjs|html|json)$/.test(f))) {
  assert.doesNotMatch(fs.readFileSync(path.join(output,file),'utf8'),/ironlog-app-178a8|795337917491/);
}
const demo=fs.readFileSync(path.join(dir,'IronLog-Coach-Demo.html'));
assert.deepEqual(demo,fs.readFileSync(path.join(build().dir,'IronLog-Coach-Demo.html')));
console.log('PASS Isolated hosting staging, default target rejected, public config allowlist, module syntax, local assistant and demo parity. No deployment.');
