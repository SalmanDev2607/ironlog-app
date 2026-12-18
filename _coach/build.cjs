const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {projectId:pilotProject, validate} = require('./prepare.cjs');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root,name),'utf8');
const onlyOnce = (source, needle, replacement) => {
  if (source.split(needle).length !== 2) throw Error('Recheck pilot integration point: ' + needle);
  return source.replace(needle,()=>replacement);
};

function build({ hosting = false } = {}) {
  if (process.env.IRONLOG_COACHING !== '1') throw Error('Coaching disabled. Set IRONLOG_COACHING=1 explicitly for a separate pilot build.');
  const site = process.env.IRONLOG_COACH_SITE;
  if (hosting && site !== pilotProject) throw Error('Set the separate pilot Hosting site. Never replace the personal app or config site.');
  const providers = hosting ? process.env.IRONLOG_COACH_AUTH : 'google';
  if (!['preview','pending','email','google'].includes(providers)) throw Error('Set IRONLOG_COACH_AUTH to preview, pending, email or google.');
  let web;
  const base = path.join(root,'.firebase');
  fs.mkdirSync(base,{recursive:true});
  const dir = fs.mkdtempSync(path.join(base, hosting ? 'coach-stage-' : 'coach-test-'));
  const output = path.join(dir,'public');
  const write = (name,data) => {
    const target = path.join(dir,name);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,data);
  };
  const publish = (name,body) => write('public/' + name,body);
  const config = JSON.parse(read('firebase.json'));
  if (hosting) {
    // Build output contains four public Firebase Web identifiers, never a CLI
    // login, service account file or operator credential.
    web = validate(JSON.parse(read('.firebase/' + pilotProject + '/web-config.json')));
    if (['email','google'].includes(providers)) publish('web-config.json',JSON.stringify(web));
    config.hosting = { site, public: providers === 'preview' ? 'preview' : 'public',
      redirects:providers === 'preview' ? [] : [{source:'/',destination:'/coach.html',type:302}],
      headers:[{source:'**',headers:[
      {key:'X-Frame-Options',value:'DENY'}, {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
      {key:'Cache-Control',value:'no-cache'}, {key:'X-Robots-Tag',value:'noindex, nofollow'}
    ]},{source:'**/*.mjs',headers:[{key:'Content-Type',value:'text/javascript; charset=utf-8'}]}] };
  } else delete config.hosting;
  write('firebase.json', JSON.stringify(config,null,2));
  write('firestore.indexes.json',read('firestore.indexes.json'));
  const baseRules = read('firestore.rules').trimEnd();
  if (!baseRules.endsWith('\n  }\n}')) throw Error('Recheck Firestore base rules');
  write('firestore.rules',baseRules.slice(0,-5) + '\n    ' + read('_coach/permissions.rules') + '  }\n}\n');
  for (const name of ['manifest.webmanifest','css/styles.css','assets/barbell-hero.jpg','icons/icon.svg','icons/ironlog-192.png','icons/ironlog-512.png',
      '_coach/style.css','_coach/program.mjs','_coach/app.mjs','_coach/demo.mjs','_coach/store.mjs',
      ...['exercises','state','sync','planner','exercise-videos','timer','icons','firebase-backup'].map(n=>'js/'+n+'.js'),
      ...['firebase-app.js','firebase-auth.js','firebase-firestore-lite.js','LICENSE.txt','NOTICE.txt'].map(n=>'js/vendor/firebase-13.5.1/'+n)]) {
    publish(name,fs.readFileSync(path.join(root,name)));
  }
  const pending = providers === 'pending';
  const banner = '<div style="background:#f3c76a;color:#18241f;text-align:center;font:600 14px/1.5 system-ui;padding:8px">Coaching pilot · ' +
    (pending ? 'Saved on this device only' : 'Separate test account') + ' · <a href="./coach.html" style="color:inherit;text-decoration:underline">Coach desk</a></div>';
  publish('index.html',read('index.html').replace(/^.*fonts\.(googleapis|gstatic)\.com.*$/gm,'')
    .replace(/^.*google-site-verification.*$/gm,'').replace(/<body[^>]*>/,tag=>tag + (hosting ? banner : '')));
  publish('_coach/flag.mjs','export const enabled = true, demoOnly = false, localPilot = ' + !hosting + ', googleEnabled = ' + (providers === 'google') + ', pending = ' + pending + ';');
  publish('coach.html',read('_coach/coach.html'));
  publish('js/firebase-config.js', hosting ? 'export const FIREBASE_WEB = ' + JSON.stringify({ projectId:web.projectId, authDomain:web.authDomain, appId:web.appId }) + ';' :
    "export const FIREBASE_WEB = {projectId:'demo-ironlog',apiKey:'fake-emulator-key',authDomain:'demo-ironlog.firebaseapp.com',appId:'1:123:web:abc'};");
  let firebase = read('js/firebase.js');
  if (hosting) {
    if (pending) firebase = onlyOnce(firebase,"supportsCloudAuth: () => typeof window !== 'undefined' && ['http:', 'https:'].includes(window.location.protocol),","supportsCloudAuth: () => false,");
    firebase = onlyOnce(firebase, "[FIREBASE_WEB.authDomain, FIREBASE_WEB.projectId + '.web.app']", "[location.host]");
    firebase = onlyOnce(firebase, "...(emulator ? { popupRedirectResolver: authSDK.browserPopupRedirectResolver } : {})",
      "popupRedirectResolver: authSDK.browserPopupRedirectResolver");
    firebase = onlyOnce(firebase, "if (FIREBASE_WEB.projectId !== 'demo-ironlog') return startGoogleRedirect();", '');
  }
  publish('js/firebase.js',firebase);
  const link = '<a class="welcome-privacy" href="./coach.html?member">My coaches</a>';
  let app = onlyOnce(read('js/app.js'),'<footer class="welcome-footer">','<footer class="welcome-footer">' + link + ' · ');
  if (providers !== 'google') {
    app = app.replace(/<button type="button" id="googleButton"[\s\S]*?class="auth-divider">or use email<\/div>/,'');
    if (app.includes('id="googleButton"')) throw Error('Check pilot email-only sign in');
  }
  if (hosting) app = onlyOnce(app, 'Previously used IronLog? Use Google or create a new email account. Your old cloud history won’t transfer automatically.',
    'This pilot has separate accounts and logs. Use fictional training data for testing.');
  if (pending) app = onlyOnce(app,"if ('serviceWorker' in navigator && cloud.supportsCloudAuth())", "if ('serviceWorker' in navigator && location.protocol === 'https:')");
  app = onlyOnce(app,'<h2>Training plan</h2>\n      ${renderTrainingWeek(state)}',
    '<h2>Training plan</h2><p>' + link + ' · <a href="./coach.html">Coach desk</a></p>\n      ${renderTrainingWeek(state)}');
  publish('js/app.js',app);
  let chat = read('js/chatbot.js');
  // Remove the configuration form and key persistence in the staged copy.
  for (const [signature,body] of [
    ['getAiConfig()', 'return { ...DEFAULT_AI_CONFIG };'],
    ['setAiConfig(config)', 'return getAiConfig();'],
    ['openAiConfigModal()', `window.IronLog.openModal('<h2>On-device assistant</h2><p>Training questions stay on this device. Cloud AI is disabled for the coaching pilot.</p><button class="g" onclick="IronLog.closeModal()">Close</button>');`]
  ]) {
    const entry = 'export function ' + signature + ' {';
    const start = chat.indexOf(entry);
    const end = chat.indexOf('\n}',start);
    if (start < 0 || end < 0) throw Error('Recheck assistant integration: ' + signature);
    chat = onlyOnce(chat, chat.slice(start,end+2),entry + '\n  ' + body + '\n}');
  }
  if (chat.includes('id="ai-settings"') || chat.includes('localStorage.setItem(chatStorageKey(AI_CONFIG_STORAGE_KEY)'))
    throw Error('Refusing to include paid provider settings in the pilot');
  publish('js/chatbot.js',chat);
  const sw = onlyOnce(read('sw.js'),"const CACHE_NAME = 'ironlog-","const CACHE_NAME = 'ironlog-coach-2-")
    .replace("  './',\n","").replace("if (req.method !== 'GET') return;", "if (req.method !== 'GET' || new URL(req.url).pathname === '/') return;");
  publish('sw.js',onlyOnce(sw,'const url = new URL(req.url);',
    "const url = new URL(req.url);\n  if (/^\\/(?:__\\/|web-config\\.json|_coach\\/|coach\\.html)/.test(url.pathname)) return;"));
  const privacy = onlyOnce(read('privacy.html'),'<h1>Privacy Policy</h1>', '<h1>Privacy Policy</h1>' + read('_coach/disclosure.html'))
    .replaceAll('https://salmandev2607.github.io/ironlog-app','./coach.html')
    .replace('available at <a href="./coach.html">./coach.html</a>', 'with a separate coaching pilot')
    .replace(/<h2>5\. Google Sign-In[\s\S]*?<h2>6\./, text => providers === 'google' ? text : '<h2>5. Pilot accounts</h2><p>Sign in with your separate pilot email and password.</p><h2>6.')
    .replace('15 December 2026','18 December 2026')
    .replace('These services support sign-in, cloud backup, and optional exercise video playback.', 'Firebase also stores pilot records. Only the trainer and member involved can open a connected plan through the coaching workspace.')
    .replace(/<p>The assistant runs on your device by default.*?<\/p>/,'<p>The pilot assistant works on this device only. It does not need an AI key.</p>');
  publish('privacy.html',privacy);
  // The optional single-file sales demo has no account adapter or network.
  const js = ['js/exercises.js','js/planner.js','_coach/program.mjs','_coach/demo.mjs','_coach/app.mjs']
    .map(file=>read(file).replace(/^import .*?;$/gm,'').replace(/^export /gm,'')).join('\n')
    .replace("await import('./store.mjs')", 'null');
  const bundle = "(()=>{'use strict';const enabled=true,demoOnly=true,localPilot=false,googleEnabled=false,pending=false;\n" + js + '\n})();';
  new vm.Script(bundle);
  const uri = (name,mime) => 'data:' + mime + ';base64,' + fs.readFileSync(path.join(root,name)).toString('base64');
  const demo = read('_coach/coach.html').replaceAll('./icons/icon.svg',uri('icons/icon.svg','image/svg+xml'))
    .replace('<link rel="stylesheet" href="./_coach/style.css">',()=>'<style>'+read('_coach/style.css').replace('../assets/barbell-hero.jpg',uri('assets/barbell-hero.jpg','image/jpeg'))+'</style>')
    .replace('<script type="module" src="./_coach/app.mjs"></script>',()=>'<script>'+bundle.replace(/<\/script/gi,'<\\/script')+'</script>');
  write('IronLog-Coach-Demo.html',demo);
  if (hosting && providers === 'preview') {
    write('preview/index.html',demo);
    write('preview/coach.html',demo);
  }
  return {dir,output};
}
module.exports = { build };
if (require.main === module) {
  try { console.log(build({hosting:process.argv.includes('--hosting')}).dir); }
  catch (err) { console.error(err.message); process.exitCode = 1; }
}
