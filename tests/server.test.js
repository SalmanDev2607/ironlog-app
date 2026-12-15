const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolvePublicAsset } = require('../server.js');

test('the development server routes only public site assets and preserves the privacy link', () => {
  assert.equal(resolvePublicAsset('/'), '/index.html');
  assert.equal(resolvePublicAsset('/privacy'), '/privacy.html');
  assert.equal(resolvePublicAsset('/sw.js'), '/sw.js');
  assert.equal(resolvePublicAsset('/js/app.js'), '/js/app.js');
  const sdk = '/js/vendor/firebase-13.5.1/firebase-auth.js';
  assert.equal(resolvePublicAsset(sdk), sdk);
  assert.equal(resolvePublicAsset('/js/vendor/firebase-13.5.1/anything.js'), null);
  assert.equal(resolvePublicAsset('/firestore.rules'), null);
  assert.equal(resolvePublicAsset('/ironlog-app/css/styles.css', '/ironlog-app/'), '/css/styles.css');
  assert.equal(resolvePublicAsset('/assets/barbell-hero.jpg'), '/assets/barbell-hero.jpg');
  assert.equal(resolvePublicAsset('/icons/ironlog-192.png'), '/icons/ironlog-192.png');
  assert.equal(resolvePublicAsset('/assets/private.jpg'), null);
  assert.equal(resolvePublicAsset('/.git/config'), null);
  assert.equal(resolvePublicAsset('/.codex/config.toml'), null);
  assert.equal(resolvePublicAsset('/package.json'), null);
  assert.equal(resolvePublicAsset('/js/package.json'), null);
  assert.equal(resolvePublicAsset('/supabase/user-data-setup.sql'), null);
  assert.equal(resolvePublicAsset('/tests/auth-flow.test.js'), null);
});
