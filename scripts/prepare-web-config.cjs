// Publish only the four public Firebase Web settings. Never copy credentials
// or the entire project into the configuration site's deployment directory.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

async function prepare() {
  const { FIREBASE_WEB } = await import('../js/firebase-config.js');
  const { projectId, authDomain, appId } = FIREBASE_WEB;
  if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== projectId) {
    throw new Error('Unexpected Firebase project');
  }
  const output = execFileSync('firebase', [
    'apps:sdkconfig', 'WEB', appId, '--project', projectId, '--non-interactive', '--json'
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const config = JSON.parse(output).result.sdkConfig;
  const { apiKey } = config;
  if (config.projectId !== projectId || config.authDomain !== authDomain || config.appId !== appId ||
      !/^AIza[\w-]{35}$/.test(apiKey)) throw new Error('Unexpected Firebase web configuration');
  const dir = path.join(__dirname, '..', '.firebase', 'ironlog-config');
  fs.mkdirSync(dir, { recursive: true });
  if (fs.readdirSync(dir, { withFileTypes: true }).some(f => f.name !== 'web-config.json' || !f.isFile())) {
    throw new Error('Refusing to publish extra files');
  }
  fs.writeFileSync(path.join(dir, 'web-config.json'), JSON.stringify({ projectId, authDomain, appId, apiKey }));
}
prepare().catch(() => {
  console.error('Cannot prepare the IronLog public config. Check the Firebase CLI login, project and app ID.');
  process.exitCode = 1;
});
