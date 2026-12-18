# IronLog coaching pilot

**Default state is off.** IronLog's main product is the personal offline workout log. Coaching lives entirely under `_coach/`. There is no route in the normal dev server, no link in the personal app, no import in the normal service worker or standalone build, and no access to coaching collections in the root Firestore rules. Changing the URL or local storage cannot enable coaching in a personal build.

## Show the demo

Open `IronLog-Coach-Demo.html` directly in a browser. It runs without a network, Firebase, authentication or AI provider. All example clients are fictional. Changes last until reload. Never use real client data in a demonstration. CSV downloads and printed copies outlive a reset.

1. Choose **Reviews due** and open Daniel Park. Read his check-in about a shorter session.
2. Choose **Edit plan**, change the session time or training days, and review the draft. Swap an exercise or adjust targets. Save it.
3. Choose **View as member**. Preview and accept the plan. Preview a check-in, choose an effort and send a sample message.
4. Return to the coach desk. Check the message, schedule the next review, and print the weekly plan. The private note and check-in stay off the printout.
5. Choose **Reset** to start over.

Offer a supervised pilot to a gym or an independent trainer. Each approved trainer gets an individual roster, a studio label, editable weekly plans and review dates. A member can work with several trainers but uses one active weekly schedule. This version does not provide a shared staff roster, gym-wide reporting, subscriptions, payment collection or automated reminders. No emails or invitations are sent by the app.

## Run a private local preview

Use the repository root and Node.js 24. `IRONLOG_COACHING=1` is a build-time opt-in. Neither `true` nor a query string is an alternative. A new isolated directory is created beneath ignored `.firebase/` each time. The build command prints its name.

```sh
IRONLOG_COACHING=1 node _coach/build.cjs
IRONLOG_COACHING=1 node _coach/serve.cjs
```

Open [the sample roster](http://127.0.0.1:4173/coach.html?demo). Stop the preview with Ctrl+C. Default pilot builds contain only the demo Firebase project's fake settings and work on loopback. No server is necessary for the generated offline demo.

For account testing, use the Firebase CLI, Java and a separate test install of Playwright, Firebase and `@firebase/rules-unit-testing`. The browser runtime still uses the existing vendored Firebase SDK. Set `NODE_PATH` for tools installed outside this checkout. The tests also support `IRONLOG_PLAYWRIGHT_MODULE` and `IRONLOG_CHROME_PATH`. Use an isolated emulator session. The rules tests replace emulator rules during the run.

```sh
npm test
export IRONLOG_COACHING=1
node _coach/program.test.mjs
node _coach/demo.test.cjs
pilot=$(node _coach/build.cjs)
firebase emulators:exec --project demo-ironlog --only auth,firestore --config "$pilot/firebase.json" \
  'node _coach/rules.test.cjs && node _coach/browser.test.cjs'
unset IRONLOG_COACHING
```

Optional screenshot output uses `IRONLOG_COACH_PROOF`. Firebase's Google popup loads a public iframe helper. Tests restrict sign-in and Firestore requests to loopback. The offline demo tests require no network.

## Access and data

- An operator verifies each trainer outside the app, confirms the correct Firebase Auth UID, then creates `coachAccess/{uid}` using the Firebase console. Set `enabled` to a Boolean, `studio` to the gym name and `trainer` to the display name. Only provision a named individual after approval. No public client can assign roles. Setting `enabled` to false cuts off new trainer reads and submissions. A previously displayed page or downloaded file cannot be recalled remotely.
- `coachAccess/{uid}/clients/{id}` contains an alias, private note, review date and version. A second trainer in the same gym cannot read it. Use an alias, obtain permission before adding anyone and avoid medical details.
- `coachLinks/{id}` contains the two Firebase identifiers, trainer and studio labels, programme, revision, accepted revision, invitation expiry and latest optional check-in. The invitation uses 128 random bits in the URL fragment. It is a bearer invitation. Any signed-in recipient with the link can preview the plan while pending and the first eligible account can claim it. Verify the recipient and deliver privately. Remove and reissue a misdirected invitation. Expired invitations can be renewed. No email address, trainer note or personal workout history is in this record.
- Connecting, applying a schedule, and sharing a check-in are separate choices. Applying replaces the schedule and today's overrides. It updates the routines belonging to that invitation. Active workouts block adoption. Other routines and history remain. The pilot uses its own Firebase project, storage origin and accounts. Do not copy personal backups into a testing workspace.
- Check-ins contain the last seven local calendar dates as a range, completed workout and working set counts, an effort rating and an optional message. New submissions replace old ones. A member can withdraw a report or disconnect. A trainer can remove a client. Disconnecting keeps the member's personal routines and the trainer's private roster entry. Remove the private entry separately. The roster export contains aliases, due dates, status and summary metrics. Restrict access to downloads.
- The coach desk needs connectivity. Personal workouts remain available offline. Trainer records are held in memory while the workspace is open. Firebase sign-in persists on the device. Use a private device, protect it with a screen lock and sign out. Never ask staff to share accounts. Do not store API keys for coaching. The staged assistant operates locally.

## Isolated hosting and release

The local build does not deploy. Use a separate site for commercial service. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) rule out operating a commercial SaaS there. Keep the personal site and current Firebase configuration site intact.

1. Agree on the exact operator, adult pilot audience, gym and trainer responsibilities, support contact, retention and deletion schedule, export handling, incident response and fees before accepting real clients. Have applicable privacy notices, service terms, consent and data-processing arrangements reviewed for the launch jurisdiction. The included disclosure describes product behaviour. It is not legal approval. Review the rights to distribute code, branding and media. Keep existing MIT and Firebase SDK notices. The [barbell photo](https://www.pexels.com/photo/black-barbel-2261481/) is by Victor Freitas under the [Pexels licence](https://www.pexels.com/license/). Exercise guides use external players.
2. The dedicated [pilot site](https://ironlog-coach-2607.web.app/) uses Firebase project `ironlog-coach-2607`, a separate Auth namespace, and its own default Firestore database in Mumbai. Billing must stay disabled. Monitor [Hosting usage](https://firebase.google.com/docs/hosting/usage-quotas-pricing) and [Firestore quotas](https://firebase.google.com/docs/firestore/quotas). Do not deploy the generated rules to the personal project.
3. The [sample walkthrough](https://ironlog-coach-2607.web.app/coach.html?demo) works without an account. In the pending release, the [workout log](https://ironlog-coach-2607.web.app/index.html) saves locally. No cloud sign-in is offered. The two sample experiences are separate. A demo plan never modifies the workout log.
4. For account testing, initialize standard [Firebase Authentication](https://console.firebase.google.com/project/ironlog-coach-2607/authentication) in the dedicated project. Enable email/password, and optionally Google with a support email. Keep key restrictions on the two pilot Firebase domains and the Identity Toolkit, Secure Token and Firestore APIs. Confirm the web and auth domains are authorized. Never attach billing to initialize Identity Platform. Confirm the trainer UID before setting the operator-managed access document described above.
5. Use the existing CLI owner session and the steps below. The build accepts only the dedicated project and app ID. The preparation script checks billing, then writes the public configuration to ignored staging. Never publish a credential, source checkout or test artifact. Choose `preview` for the standalone sample only, `pending` for the sample plus local workout log, `email` for email/password or `google` for both sign-in methods. Activate an account mode only after its providers are ready.
6. For shutdown, revoke trainer access, roll back or disable this specific hosting site and handle authorised data erasure. Unsetting the local flag cannot unpublish files. Deleting an Auth user does not recursively remove their Firestore data. Remove private subcollections, links and backups separately.

### Reproduce the pending release

Run from the repository root with Firebase CLI and gcloud available. Review the generated `firebase.json` site and public directory before deploying. Use only `--only hosting` if the pilot rules have not changed.

```sh
export IRONLOG_COACHING=1 IRONLOG_COACH_SITE=ironlog-coach-2607 IRONLOG_COACH_AUTH=pending
node _coach/prepare.cjs
node _coach/stage.test.cjs
pilot=$(node _coach/build.cjs --hosting)
firebase deploy --config "$pilot/firebase.json" --project ironlog-coach-2607 --only hosting,firestore:rules
IRONLOG_COACH_LIVE=1 node _coach/demo.test.cjs
IRONLOG_COACH_LIVE=1 node _coach/hosted.test.cjs
unset IRONLOG_COACHING IRONLOG_COACH_SITE IRONLOG_COACH_AUTH
```

The hosted workout test uses a fresh browser profile and checks the pending release specifically. Run account tests against the local emulators first. Use dedicated, fictional accounts for any live acceptance checks.
