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
- Connecting, applying a schedule, and sharing a check-in are separate choices. Applying replaces the schedule and today's overrides. It updates the routines belonging to that invitation. Active workouts block adoption. Other routines and history remain. A member may need to sign in on the new site to restore an existing Firebase backup. Unsynced browser-only logs on another origin require explicit export and import.
- Check-ins contain the last seven local calendar dates as a range, completed workout and working set counts, an effort rating and an optional message. New submissions replace old ones. A member can withdraw a report or disconnect. A trainer can remove a client. Disconnecting keeps the member's personal routines and the trainer's private roster entry. Remove the private entry separately. The roster export contains aliases, due dates, status and summary metrics. Restrict access to downloads.
- The coach desk needs connectivity. Personal workouts remain available offline. Trainer records are held in memory while the workspace is open. Firebase sign-in persists on the device. Use a private device, protect it with a screen lock and sign out. Never ask staff to share accounts. Do not store API keys for coaching. The staged assistant operates locally.

## Before a live pilot

The local build does not deploy. Use a separate site for commercial service. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) rule out operating a commercial SaaS there. Keep the personal site and current Firebase configuration site intact.

1. Agree on the exact operator, adult pilot audience, gym and trainer responsibilities, support contact, retention and deletion schedule, export handling, incident response and fees before accepting real clients. Have applicable privacy notices, service terms, consent and data-processing arrangements reviewed for the launch jurisdiction. The included disclosure describes product behaviour. It is not legal approval. Review the rights to distribute code, branding and media. Keep existing MIT and Firebase SDK notices. The [barbell photo](https://www.pexels.com/photo/black-barbel-2261481/) is by Victor Freitas under the [Pexels licence](https://www.pexels.com/license/). Exercise guides use external players.
2. Keep billing off. Check [Firebase Hosting allowances](https://firebase.google.com/docs/hosting/usage-quotas-pricing) and [Firestore quotas](https://firebase.google.com/docs/firestore/quotas) before each onboarding wave. Firebase sites and the personal app share project limits. Roster refresh reads the trainer's client and connection lists. There is no continuous polling. Pause onboarding if limits approach. Do not enable Blaze or promise uptime on Spark.
3. Reserve a separate [Firebase Hosting site](https://firebase.google.com/docs/hosting/multisites) on the existing project if the free allowance permits it. Use a unique ID starting with `ironlog-coach-`. Add its exact origin to Auth, Google OAuth and browser-key restrictions as required. Verify the Firebase Auth handler and reset links on that origin. Never loosen the existing key restrictions globally.
4. With the operator CLI session, prepare the public Web configuration using `node scripts/prepare-web-config.cjs`. Stage using `IRONLOG_COACHING=1 IRONLOG_COACH_SITE=ironlog-coach-EXAMPLE node _coach/build.cjs --hosting`, replacing the example with a lowercase reserved site ID. Check the generated site, rules diff, hosting headers and allowlisted public directory. Do not upload the repository, operator credentials, package of evidence or emulator settings. The build does not contact a deployment service.
5. An operator must explicitly approve the release. Deploy only the generated rules and the separate pilot site, keeping the default hosting site intact. Validate against dedicated test accounts before adding a real trainer. Recheck email and Google sign-in, reset, invitation expiry, account isolation, plan updates, disconnect, deletion and the personal installable app. Re-run the rules suite whenever combining future rule changes. The root configuration deliberately omits pilot permissions.
6. For a shutdown, revoke trainer access, close or roll back the dedicated site, and arrange authorised exports and erasure. Redeploy the reviewed personal rules when coaching access should end. Removing a build flag alone cannot unpublish existing files or remove cloud data. Deleting an Auth account does not recursively erase Firestore documents. Verify cleanup of role records, client subcollections, shared links and requested account backups, and coordinate deletion of any authorised downloads.
