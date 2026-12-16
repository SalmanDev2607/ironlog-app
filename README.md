# IronLog — Strength Training Log

The existing GitHub Pages address opens the redesigned app and keeps existing logs available on the same device.

An adaptive, progressive hypertrophy workout tracker and body aesthetic engine built with Golden-Era proportion targets, muscle recovery tracking, smart progressive overload, and **offline-first cloud synchronization**.

Log workouts offline and optionally sign in to sync across devices. The app can be hosted as a static site.

Select **Get started** to preview an IronLog plan or choose your own workout. You can start a blank workout and search for exercises as you go. Body details are optional in **Settings**, and **Sign in** enables cloud backup.

🔗 **Live App**: [salmandev2607.github.io/ironlog-app](https://salmandev2607.github.io/ironlog-app)  
📜 **Privacy Policy**: [salmandev2607.github.io/ironlog-app/privacy.html](https://salmandev2607.github.io/ironlog-app/privacy.html)

---

## ✨ Features & Highlights

### ☁️ Cloud Sync & User Accounts
- **Offline-First Architecture**: Log sets, track weights, and view workouts completely offline. When connectivity is restored, changes automatically sync to the cloud in the background.
- **Firebase cloud backup** saves completed workouts, measurements and routines in a private Firestore log per account.
- **Flexible Authentication**:
  - Sign in with **Email & Password** or **Google OAuth 2.0**.
  - **Local mode**: Log workouts and view your history without signing in.
  - **Self-Service Password Recovery**: Secure reset link flow with automatic token exchange and in-app password update dialog.

### 📚 Comprehensive Exercise Library & Routine Splits
- **93 categorized exercises:** Gym, dumbbell, and bodyweight movements across 11 muscle groups.
- **Exercise videos:** Open any built-in exercise guide for a real demonstration. Select **Play video** to stream it or **Watch on YouTube** to open the original. Written form instructions are available offline. Add a YouTube URL when creating a custom exercise, or select **Add video** in its guide later.
- **IronLog plans** — Choose your goal, experience, training days, equipment, session length, and exercises to leave out. Preview a full week, including exercise names, sets, reps, and rest, then select **Use this plan**. Open **Browse training plans** on Today to revisit your choice.
- **15 Pre-Built Training Splits**:
  - Push / Pull / Legs (PPL A & B variations)
  - Upper / Lower (Upper A/B, Lower A/B)
  - Full Body Hypertrophy
  - Body-part templates include Chest & Triceps, Back & Biceps, Shoulders & Arms, and Legs & Abs.
- **My routines** — Follow your own plan by saving exercises with optional sets, reps, and rest. Set a repeating weekly schedule, choose a routine for today, copy a completed workout, or start an empty workout.
- **Workout logging**: See previous working sets, log warm-ups, correct sets, add workout notes, and calculate plates for a target load.

### 🧬 Muscle Recovery Engine & Interactive Body Map
- **Recovery estimate**: Uses the time since a session with three or more working sets for a muscle group. Warm-ups are excluded.
- **Interactive Anatomical Model**: Visual front and back SVG body model displaying muscle recovery states in real time.
- **Smart Workout Generator**: Automatically prioritizes fully recovered muscle groups and adjusts daily training recommendations.

### 🏛️ Golden-Era Aesthetic Target Proportions
- **Classic ratios**: Compares your chest, shoulders, bicep, waist, hips, thigh, and calf measurements with height-based targets.
- **Volume Auto-Regulation**: Automatically adds overload sets to lagging areas (<93% of ratio) and suggests maintenance volume on fully developed muscle groups.
- **Priority Muscle Selector**: Focus growth projections and set volume on target muscle groups.

### ⏱️ Rest Timer & Sound Synthesis
- **Zero-Asset Web Audio Chime**: Built-in harmonic bell chime via Web Audio API (no heavy MP3 audio files to download).
- **Mobile Haptic Feedback**: Vibration alerts when rest interval concludes.
- **Quick Controls**: +30s / -15s adjustments and pause controls.

### 📈 Weight & Body Analytics
- **Training history**: Review workouts by date in the calendar and check exercise records, estimated one-rep maxes, and past sets.
- **Weight history**: Log or correct earlier weigh-ins and see a rolling seven-day average.
- **Body measurements**: Record the measurements you took, choose the date, and see estimates based on your latest values and weight trend.
- **Backups**: Download JSON, merge an IronLog backup into your existing log, or export workouts to CSV.

### 📱 Progressive Web App (PWA)
- **Installable**: Add to home screen on Android, iPhone, iPad, and desktop for an app-like experience.
- **Network-first caching**: The service worker checks for updates online and uses the cached app when offline.

---

## 🚀 Deployment Options

### Option 1: GitHub Pages (Currently Active)
1. Fork or push this repository to GitHub.
2. Go to **Settings** → **Pages** → Source: **Deploy from a branch** (`main` / root).
3. Live instantly with automatic HTTPS.

### Option 2: 1-Click Cloud Hosting (Vercel / Netlify)
- **Vercel**: Import repository on [vercel.com/new](https://vercel.com/new) (uses pre-configured `vercel.json`).
- **Netlify**: Drag and drop the app folder to [app.netlify.com/drop](https://app.netlify.com/drop) or link Git repo (`netlify.toml`).

### Option 3: Local Node.js Server
Zero third-party runtime dependencies required:
```bash
npm start
# or: node server.js
```
Opens automatically on `http://localhost:3000` (or the next available port).

### Option 4: Docker & Docker Compose
Production-ready Nginx Alpine container:
```bash
# Start container in background
docker compose up -d

# Open in browser:
http://localhost:8080

# Stop container:
docker compose down
```

### Option 5: Zero-Server Standalone File
Double-click `standalone.html` in any web browser to run the complete app locally via `file://` with zero internet, server, or build steps required.

To rebuild `standalone.html`:
```bash
npm run build:standalone
```

---

## 🧪 Testing

Run the automated test suite and build verification:
```bash
npm test
```

The suite checks syntax, auth redirects, sync and backup behavior, training calculations, assistant responses, and standalone generation.

### Checking OpenAI replies

Open the training assistant and choose **Assistant settings → OpenAI → Test OpenAI**. Leave the key field blank to test the OpenAI key saved for this account in this browser. The test sends one short request to the selected model and may incur API charges. It excludes workout data, embeddings and previous messages. If you change the model or key, choose **Save settings** to keep the change. Only use personal keys on a trusted device. Never put them in the repository, a screenshot or a support message.

**OpenAI key saved** describes the browser setting. **Answered by OpenAI** identifies a completed cloud reply. Greetings, schedule lookups and other direct answers run on the device. If a request fails, the assistant shows a brief explanation and an on-device answer when available. Check credits and limits for quota errors. Retry temporary rate limits later.

The optional `node tests/browser-smoke.cjs` suite runs with Playwright installed separately. Set `IRONLOG_PLAYWRIGHT_MODULE` to the installed Playwright module path if needed and `IRONLOG_CHROME_PATH` to use an existing Chrome installation. You can select `firefox` or `webkit` with `IRONLOG_BROWSER_ENGINE` after installing that Playwright browser. The suite starts its own loopback server and uses simulated Firebase accounts.

Firebase uses the free Spark project `ironlog-app-178a8` and its default Firestore database in Mumbai. Email/password and Google are enabled. The GitHub Pages domain must stay authorized, with the exact Google callback `https://salmandev2607.github.io/ironlog-app/`. The app requests Firebase modules and public web settings only for cloud features. The offline download omits the Firebase client entirely.

### Public web configuration

GitHub Pages serves the app. Firebase Hosting serves only `/web-config.json` and redirects its home page to IronLog. Use the signed-in Firebase CLI on your PATH and run `firebase deploy --only hosting --project ironlog-app-178a8` if the web key changes. The predeploy script verifies the app ID and writes four public fields to the ignored `.firebase/ironlog-config/` directory. Keep the browser key out of source control. The settings are visible to browsers by design. Never put a private key, OAuth client secret or service account in these settings.

Restrict the browser key to Identity Toolkit, Token Service, and Cloud Firestore. Allow HTTPS referrers from `salmandev2607.github.io`, `ironlog-app-178a8.firebaseapp.com` and `ironlog-app-178a8.web.app` only. The Firebase action handler needs its own origin for password recovery. Use local emulators for development. Referrer restrictions help limit unwanted use. Firebase Auth and the owner checks in `firestore.rules` protect training data.

Run the optional Firebase integration tests with the Firebase CLI, Java, Playwright, firebase and @firebase/rules-unit-testing installed separately. Start `firebase emulators:start --project demo-ironlog --only auth,firestore` and run `node tests/firebase-rules.cjs` and `node tests/firebase-browser.cjs`. The latter accepts the same browser settings as the smoke suite. Both use disposable local test data. Use `firebase deploy --only firestore:rules,firestore:indexes --project ironlog-app-178a8` to apply reviewed policy changes.

Earlier Supabase users and records remain in the old project. No automatic transfer was requested. Download the current local log before switching accounts, then use Settings → Import backup after signing in to Firebase. The SQL under `supabase/` is historical.

---

## 🛠 Project Structure

```
ironlog-app/
├── index.html            # Main PWA entrypoint
├── privacy.html          # Public Privacy Policy page
├── standalone.html       # Self-contained zero-dependency bundle
├── manifest.webmanifest  # Progressive Web App manifest
├── sw.js                 # Service worker with network-first caching strategy
├── css/
│   └── styles.css        # Responsive dark/light theme & athletic UI styles
├── js/
│   ├── app.js            # Main controller, router, auth modals & view renderers
│   ├── state.js          # Persistent state, local storage & cloud save listeners
│   ├── exercises.js      # exercise library and built-in routines
│   ├── firebase.js       # Firebase Authentication and Firestore integration
│   ├── sync.js           # Offline-first sync engine & state merger
│   ├── timer.js          # Audio chime synthesizer, haptics & rest timer
│   └── icons.js          # Vector SVG icon library
├── tests/
│   └── auth-flow.test.js # Automated unit & integration tests
├── icons/
│   └── icon.svg          # Brand vector icon
├── server.js             # Zero-dependency local Node.js development server
├── build-standalone.js   # HTML compiler for standalone.html
├── Dockerfile            # Alpine Nginx container definition
├── docker-compose.yml    # Docker Compose setup
├── nginx.conf            # Nginx production configuration
├── vercel.json           # Vercel deployment configuration
├── netlify.toml          # Netlify configuration
└── package.json          # Project metadata, scripts & test runners
```

---

## 🔒 Security & Privacy

- Firestore rules restrict training backups to the authenticated owner.
- Passwords are never stored in plain text and are managed via Firebase Authentication.
- No tracking cookies, advertisements, or third-party behavioral analytics.
- Guest mode keeps 100% of data locally on your device in `localStorage`.

---

## 📄 License

MIT License. Free to use, modify, and distribute.
