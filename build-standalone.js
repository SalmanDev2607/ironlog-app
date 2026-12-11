// Build script to bundle IronLog into a single self-contained HTML file
// for zero-dependency offline usage (double-clickable via file://)

const fs = require('fs');
const path = require('path');

const rootDir = __dirname;
const cssPath = path.join(rootDir, 'css', 'styles.css');
const iconPath = path.join(rootDir, 'icons', 'icon.svg');

// Read files
const cssContent = fs.readFileSync(cssPath, 'utf8');
const iconContent = fs.readFileSync(iconPath, 'utf8');

// Clean imports and exports
function stripModules(content) {
  return content
    .replace(/^import\s+(?:[^;]*?\s+from\s+)?['"][^'"]+['"][ \t]*;?[ \t]*$/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|class)\b)/gm, '');
}

const exercisesJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'exercises.js'), 'utf8'));
const plannerJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'planner.js'), 'utf8'));
const stateJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'state.js'), 'utf8'));
const timerJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'timer.js'), 'utf8'));
const iconsJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'icons.js'), 'utf8'));
const chatbotJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'chatbot.js'), 'utf8'));
const supabaseJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'supabase.js'), 'utf8'));
const syncJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'sync.js'), 'utf8'));
const appJs = stripModules(fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8'));

const iconDataUri = `data:image/svg+xml;base64,${Buffer.from(iconContent).toString('base64')}`;

const vm = require('node:vm');
const standaloneHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>IronLog – Gym & Hypertrophy Tracker</title>
  
  <meta name="description" content="Adaptive Push-Pull-Legs gym tracker with golden-era proportion targets, muscle recovery tracking, and smart progressive overload.">
  <meta name="theme-color" content="#12151a" media="(prefers-color-scheme: dark)">
  <meta name="theme-color" content="#f4f6f3" media="(prefers-color-scheme: light)">
  
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="IronLog">
  
  <link rel="icon" type="image/svg+xml" href="${iconDataUri}">
  <link rel="apple-touch-icon" href="${iconDataUri}">
  
  <style>
${cssContent}
  </style>
</head>
<body>
  <main id="app"></main>
  <nav id="nv" aria-label="Training navigation"></nav>
  <div id="md" onclick="if(event.target===this)IronLog.closeModal()">
    <div id="mb" role="dialog" aria-modal="true" tabindex="-1"></div>
  </div>

  <script>
// --- exercises.js ---
${exercisesJs}

// --- planner.js ---
${plannerJs}

// --- state.js ---
${stateJs}

// --- timer.js ---
${timerJs}

// --- icons.js ---
${iconsJs}

// --- supabase.js ---
${supabaseJs}

// --- sync.js ---
${syncJs}

// --- chatbot.js ---
${chatbotJs}

// --- app.js ---
${appJs}
  </script>
</body>
</html>
`;

const script = standaloneHtml.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
new vm.Script(script, { filename: 'standalone.html' });
fs.writeFileSync(path.join(rootDir, 'standalone.html'), standaloneHtml.replaceAll('./icons/icon.svg', iconDataUri));
console.log('Successfully generated standalone.html (size: ' + Math.round(standaloneHtml.length / 1024) + ' KB)');
