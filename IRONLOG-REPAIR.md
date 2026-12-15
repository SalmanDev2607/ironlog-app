# IronLog maintenance report

December 10–15, 2026

The production site is [IronLog on GitHub Pages](https://salmandev2607.github.io/ironlog-app/). The repository is [SalmanDev2607/ironlog-app](https://github.com/SalmanDev2607/ironlog-app). The configured personal SSH key authenticated as `SalmanDev2607`.

## December 15 Firebase release

- IronLog now uses Firebase Authentication and the free default Firestore database in Mumbai. The earlier Supabase project remains untouched. Its account list and cloud records were not imported.
- Returning users can download a local backup before switching, then sign in with Google or create an email account and import that file from Settings. A separate storage key keeps each Firebase profile apart from old logs.
- The published Google sign-in flow uses Firebase to request an authorization URL for the exact GitHub Pages callback. IronLog verifies the return against the initiating tab and passes the credential to Firebase. The browser removes callback information from its address bar before verification.
- Private backups use revision checks and atomic transactions. Stored JSON can span several documents. The assistant keeps its offline library and can search an administrator-published Firestore collection.
- The earlier sections below describe previous releases and test runs.

## December 15 QA and repairs

- Reproduced 12 issues in fresh guest sessions on GitHub Pages and in the local baseline. The corrected build passed the same 12 checks in Chrome, Firefox and WebKit.
- Restoring a backup keeps unfinished exercise changes, combines same-day measurements and avoids reopening a finished workout. Existing active sessions take precedence. Switching plans keeps the active workout separate from the next schedule.
- First-time lifters can restore skipped machines. Set entries survive tab changes and convert when the weight unit changes. Weight history now exposes older entries, and editing measurements in inches preserves the stored centimeter values.
- Failed saves roll back settings, exercise edits, muscle priorities, timers and sync metadata. A cloud scheduling exception leaves a successful local write intact. The assistant uses the active exercise list, and planned progression uses the requested date.
- On phones the assistant opens from the header, leaving workout controls clear. Preferences and numeric fields have more room. The sign-in error offers a network retry suggestion and a direct route into guest training.
- The local suite passed 74 automated tests, 12 additional browser recovery checks, 14 isolated PostgreSQL checks and 60,480 plan combinations. The library audit covered 93 guides, 12 filter choices and public metadata for 104 videos. Automated accessibility checks covered 28 screen and viewport combinations.
- The test network resolved the Supabase hostname to an address that closed the connection. Using public DNS in an isolated Chrome session reached Google sign-in. The check stopped before account selection. Email delivery, signed-in production sync and full video playback remain unverified.

## Workout personalization

- IronLog plans use the training goal, physique priorities, training style, favorite exercises, equipment, experience, and available time. You can select a group such as glutes and legs, or choose individual muscles. The preview identifies priorities when equipment or time limits direct work.
- The exercise pool includes distinct machine, free-weight, and bodyweight options. Favorites are used where they fit the movement, and excluded exercises stay out. The strength goal uses lower rep ranges on loaded main lifts.
- Recent working sets guide the next workout. Sustained performance at the top of a rep range can prompt a small increase or harder variation. Two sessions below the range prompt an easier target. Suggestions use logged performance and keep the current workout prescription in place once you start. [ACSM resistance training position stand](https://pubmed.ncbi.nlm.nih.gov/41843416/)

## Getting started and logging a workout

- **First gym workout** gives someone new to lifting a short session on three machines. It explains sets and reps, opens the exercise guides, lets the user choose kg or lb, and shows how to log, rest, continue, or skip a machine. It can be saved without an account or body details and offers a personalized plan afterward. [NHS guide to strength and flexibility](https://www.nhs.uk/live-well/exercise/how-to-improve-strength-flexibility/)
- Chrome checks covered saving and resuming the first session, the written and video guides, the rest timer, skipping equipment, and finding the saved workout in history. The flow passed automated accessibility checks at 320 px and desktop width.
- New users can also preview an IronLog plan or choose their own workout from Today. Sign-in is available from the welcome screen and in the app.
- Workout planning uses goal, experience, equipment, time, and training days. The suggested schedule for a new plan includes today, and users can change its days before saving. Age, height, and reference weight are optional profile details in Settings. A new account starts with an empty body-weight log.
- Today keeps workout selection alongside the start button. An empty workout offers a searchable exercise picker, and the active workout puts set logging ahead of notes. Bodyweight exercises show added weight separately from the rep count.
- Chrome checks covered both paths through saving a workout, account and recovery screens with a simulated auth service, and offline startup. The new screens passed automated accessibility checks at 320 px and desktop width.

## Training assistant

- The assistant remembers the current exercise or workout during the conversation. Follow-ups can open the exercise video, show today's targets, look up the last sets and records, or check another day's schedule. The weekly recap uses this week's logged working sets.
- The chat uses a full-height mobile view, offers suggested follow-ups, and can copy answers. Supported Gemini and OpenAI cloud replies stream with controls to stop and retry. Cloud chat history is shared only when enabled in **Assistant settings**. [OpenAI chat completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)
- The assistant answers common exercise, plan, password reset, and video questions from IronLog’s own data. Exercise answers link to the guide. Questions about past workouts and body weight use the current training log and selected units.
- Local answers work without an account or API key. If a configured cloud provider fails, the assistant shows the local answer and identifies the fallback. Chat history survives the update, and outdated cached answers are ignored.
- The mobile launcher remains available during the rest timer. Automated checks cover question routing, log updates, malformed chat history, and the provider request format. Chrome checks cover the exercise guide, chat while resting, and recovery after a simulated provider error.
- Casual greetings such as “Wassup” get a short reply. Informal questions such as “wht is todays workout” read the current routine and its training targets. Scrolling the conversation stays inside the assistant.

## Exercise video instructions

- Every built-in exercise has a real demonstration in its guide. The library covers 93 exercises with 104 clips, including distinct instructions for pull-ups and chin-ups, lying and seated leg curls, and other equipment variations. Each clip credits the original creator and links to the original video. [Video catalog](js/exercise-videos.js)
- Open a movement in **Exercises** or select **Guide** while training. YouTube loads when you choose to play a clip. Written instructions remain available offline, and the standalone HTML links directly to the original videos. [YouTube’s privacy-enhanced player](https://support.google.com/youtube/answer/171780)
- Custom exercises can store a YouTube link. You can add, change, or remove it from the guide, and the link follows your custom exercise in backups and account sync.
- Checks covered the 104 source links and their demonstration frames, catalog coverage, mobile Chrome, custom link persistence, offline guides, and playback of the bench press, push-up, and thigh-braced row clips.

## IronLog name and Google sign-in

- The website, installed app, privacy page, standalone build, and export filenames use IronLog. The app uses the existing site address and storage keys so installed apps, saved logs, and cloud sessions can carry over.
- The Google account chooser uses the hostname of the Supabase OAuth callback. Browser policy blocked access to both dashboards. To publish IronLog as the verified app identity, set the app name to **IronLog** in Google Auth Platform → Branding. Use the IronLog homepage, privacy policy, and app logo, then verify and publish the branding. [Google OAuth branding](https://support.google.com/cloud/answer/15549049) · [IronLog privacy policy](https://salmandev2607.github.io/ironlog-app/privacy.html) · [IronLog logo](icons/ironlog-512.png)
- A branded callback hostname such as `ironlog.supabase.co` would require an available vanity subdomain on a paid Supabase plan and a corresponding authorized callback in Google. [Supabase vanity subdomains](https://supabase.com/docs/guides/platform/custom-domains#vanity-subdomains)

## Interface redesign
- The landing page gives device-only training and account backup their own entry points. Today puts the workout and set entry in the main column and the plan and weight controls alongside them on desktop. Active workouts show the workout name, elapsed time, and working sets logged.
- Guest visits defer the cloud SDK until sign-in or an existing session needs it. A declined Google sign-in shows a retry message. The theme button switches from the theme on screen, including when it follows the system. The assistant clears keyboard focus when closed and returns focus to the opening control.
- The hosted Supabase project reported email and Google as enabled, and its authorization request redirected to Google during the redesign verification.
- The browser suite passed in Chrome, Firefox, and WebKit. The desktop and 320 px views passed automated accessibility checks covering the landing page, profile setup, Today, an active workout, and light theme. An isolated Supabase project passed real email signup, password recovery, account isolation, and concurrent offline backup.
- The landing photograph is by Victor Freitas. [Photo on Pexels](https://www.pexels.com/photo/black-barbel-2261481/) · [Pexels license](https://www.pexels.com/license/)

## Filter repairs

- Exercise search handles punctuation and spacing in names such as Push-Ups. Muscle filters list primary matches first and explain when a movement works the selected muscle secondarily. The library shows the result count and offers **Clear filters**.
- Workout History refreshes without replacing the date field. Browsing calendar months keeps the selected date, tapping the selected day again clears it, and **Show all** restores the full history.
- The workout plan preview keeps expanded days open when equipment, time, goal, or exercise exclusions change.
- The browser regression suite passed in Chrome, Firefox, and WebKit. The filter screens also passed automated accessibility checks at 320 px.

## Personalized workouts

- Onboarding offers a preview of an IronLog plan and a separate option to use your own plan. **Today → Browse training plans** opens both choices for existing profiles. The preview updates as you change your goal, experience, days, equipment, time, or excluded exercises. It shows each day’s exercises, working sets, reps, rest, and estimated time before you select **Use this plan**.
- **My routines** supports reusable exercise lists with your own sets, reps, and rest times. Assign routines to weekdays, pick a routine or a preset for today, or start an empty workout on a day without a scheduled routine. Switching plans preserves saved routines and their weekday assignments. Both choices work offline, and signed-in accounts can sync their plans and schedules using the existing backup table.
- The generator fits working sets, rest, warm-up time, and any optional activity into the estimated session. Muscle gain can add lifting volume. Fat loss keeps strength work and offers optional activity where time allows. New loaded exercises start with an empty weight field. Active sessions keep their original workout targets. [ACSM resistance-training guidance](https://acsm.org/resistance-training-guidelines-update-2026/) · [CDC physical activity and weight](https://www.cdc.gov/healthy-weight-growth/physical-activity/)
- Verified 52 automated tests, the browser suite in Chrome, Firefox, and WebKit, and six screens at 320 px with automated accessibility scans. Checks covered previewing and canceling before adoption, changing plans during a workout, equipment and exclusions, custom exercise targets, repeating routines after reload, and starting a workout in the offline standalone build.
- GitHub Pages served the new release files. A fresh mobile browser previewed and adopted an IronLog plan, switched to its own routine with custom targets, and found the scheduled workout again after reload.
- An isolated Supabase test verified that a recurring routine set in one browser appeared on Today in a second browser after sign-in. The same run covered account isolation, password recovery, and concurrent offline workouts.
- Routine names up to the 60-character limit wrap on Today and in the weekly schedule. The layout was checked at 320 px.

## Training and storage upgrade

- Create a reusable routine, reorder its exercises, or save a completed session as a routine. The Today view shows the matching set from the last session. You can log warm-ups, edit sets, add workout notes, and calculate barbell plates in kilograms or pounds.
- The Progress tab includes a calendar, per-workout details, exercise history, heaviest sets, and estimated one-rep maxes. Warm-ups are excluded from personal records, working-set counts, and recovery estimates.
- Completed workouts support corrections to their dates, names, notes, loads, and reps. Edits keep the workout’s sync identity, so changing its date does not produce a duplicate.
- Backup imports merge with the current log. Sync tracks routine edits and deletions, and browser tabs merge independent writes while protecting a workout edited in another tab. Changes within an active workout are saved locally without scheduling cloud requests for each set.
- Supabase is responding after the owner resumed it. The live Auth endpoints reported email and Google as enabled, an invalid email sign-in was rejected, and the OAuth authorization endpoint redirected to Google. The owner chose to keep the current plan and address. A future hostname change can preserve the same browser session storage key. [Supabase domains](https://supabase.com/docs/guides/platform/custom-domains)
- The [backup schema update](supabase/user-data-setup.sql) passed isolated PostgreSQL tests for separate users, anonymous access, stale revisions, invalid JSON, and reruns. Applying it to the hosted database requires an authenticated project owner. The web release is compatible with the existing table.
- The rest timer survives reload, including when paused. A verified password reset can be reopened in the same browser tab after reload. Signing out no longer clears a new login form while it is being filled.
- An isolated Supabase and Mailpit stack passed real signup confirmation, password reset after reload, rejection of the old password, sign-in with the new password, cross-browser backup, and account isolation. Google was checked through the production OAuth redirect. Production Google consent, email delivery, and a real user’s account were outside the isolated tests.
- An automated WCAG scan at 320 px passed the landing page, profile setup, workout screen with and without the rest timer, training history in both themes, and light settings. Fixes included meaningful calendar button names, labeled controls, and higher-contrast text in light mode.
- The development server and Docker image serve public app files only. The built container was checked for the public pages, app script, service worker, and responses denying access to private workspace files.
- A real local Supabase test also checked concurrent reconnect. Two browsers saved different offline workouts and both saw all three sessions after syncing without duplicate records.

## December 11 follow-up

- Weight entries can be added or corrected for earlier dates. Body measurements accept partial check-ins, retain the latest value for each measurement, and preserve edits when switching units. Independent same-day measurements merge by field during sync.
- The overnight runner recorded 30 passing unit and Chrome cycles over about two and a half hours. Eight of ten local Supabase cycles passed. The two timeouts led to fixes for a pending sign-out closing the reset dialog and a refresh request attaching to an older in-flight sync.
- Cloud backup now refreshes when you return to an open tab. If you request a refresh during an existing sync, IronLog queues one more read and waits for it before reporting the result.
- After the fixes, 47 automated tests passed. The full browser suite passed in Chrome, Firefox, and WebKit. Ten consecutive local Supabase runs passed signup, password recovery, account isolation, and concurrent offline sync. Nine screens passed the mobile accessibility scan at 320 px, and the state and assistant tests passed in four time zones.
- GitHub Pages served the release files and saved both a dated weigh-in and a partial measurement in the live browser test. The hosted Supabase Auth endpoint returned HTTP 200 with email and Google enabled. A production account is still needed to verify live email delivery and Google consent. The backup SQL update requires project-owner access to apply.

Research focused on fast logging and repeatable workouts in [Strong’s workout templates](https://help.strongapp.io/article/105-about-templates), previous performance and records in [Hevy’s feature guide](https://help.hevyapp.com/hc/en-us/articles/33106320824727-Everything-You-Need-to-Know-About-the-Hevy-App-2026-Features-Guide), and date-based workout review in [FitNotes](https://www.fitnotesapp.com/progress_tracking/).

## What changed

| Area | Changes |
| --- | --- |
| Home and workout | Made local training the primary option. Simplified onboarding, workout selection, and set entry. Bodyweight sets accept zero added weight, additional sets can be edited before logging, and active workouts stay linked to their original workout plan. |
| Offline PWA and standalone | Separated the app shell from optional CDN assets. The PWA opens offline after an initial online visit, including direct links to specific tabs. The standalone build embeds its icon, loads without external scripts or fonts, and validates the bundled JavaScript during compilation. |
| Sign-in and account access | Handled email confirmation and recovery callbacks once, verified that a recovery session was established, removed callback credentials from the URL, and kept local training available while cloud auth was unavailable. Google sign-in checks availability before redirecting. |
| Cloud backups | Isolated saved logs by account on a shared device. The first account can adopt an existing guest or legacy log on that device. Sync merges new logs, preserves dated edits and deletions, retries concurrent updates, and avoids uploading an in-progress session. Signing out preserves the account’s active workout on the device. |
| Progress, exercises, and settings | Fixed exercise search focus, keyboard controls, and the recovery view toggle. Weight trends use calendar days. Rest timing uses the elapsed wall clock. Settings provide JSON backup and restore and CSV workout export. Older backups with legacy set and measurement fields are supported. |
| Optional assistant | Fixed schedule answers around rest days and overrides. Scoped chat and AI settings to the current local account. Removed the public client-side admin passcode. The optional Supabase vector migration gates corpus writes on a trusted admin role and keeps embeddings tied to their model. Previously saved browser AI configuration must be re-entered in the new Assistant settings. |

## Verification

- A follow-up to the live sign-in screenshot separates account autofill from training inputs, gives invalid email addresses an inline error, and adds a clear way back to the local log from the sign-in dialog. Chrome checks covered entering `75.0` in both sign-in and password reset.
- `npm test` passes the state and sync regressions, authentication callback regressions, assistant tests, and standalone JavaScript compilation.
- Chrome tests at mobile and desktop widths covered guest logging, zero-weight sets, rest timer pause, reload and finish, exercise filtering and focus, safe custom exercise names, JSON and CSV downloads, standalone startup, and offline reload of the installed PWA.
- The browser tests used a simulated Supabase backend to cover email sign-in, manual sync, switching accounts on one device, retaining an active workout on sign-out, and the password recovery callback. Real email delivery, Google OAuth, and database policies still require the production Supabase project.

## Original outage and recovery checklist

The public hostname `meioyarhiguhjlbjjlkx.supabase.co` returned DNS NXDOMAIN. That is consistent with a paused project. A signed-in project owner must confirm the project state. The existing project was left in place to preserve its authentication and training data. [Supabase DNS troubleshooting](https://supabase.com/kb/troubleshooting/nxdomain-error-connecting-to-a-supabase-project)

1. Open the [IronLog project dashboard](https://supabase.com/dashboard/project/meioyarhiguhjlbjjlkx). If it is paused, select **Resume project**. [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
2. When the hostname resolves, confirm the production Site URL and redirect allowlist include `https://salmandev2607.github.io/ironlog-app/`. Verify that the Google provider is enabled and that Google’s authorized redirect URI matches the callback shown by Supabase. [Supabase Google sign-in setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
3. Test email signup and confirmation, password reset, Google sign-in, and sync using an owner-controlled test account. For sync, confirm that a workout created in one session appears in a second session for the same account.
4. If Supabase already hosts the optional shared assistant index, review and apply [the vector SQL update](supabase/rag-vector-setup.sql). This requires dashboard access and preserves the existing tables. The assistant runs locally while that index is unavailable.

## Release files

- [Web entry](index.html), [styles](css/styles.css), and [app, authentication, and sync modules](js/)
- [Service worker](sw.js) and [standalone build](standalone.html)
- [Regression tests](tests/) and [Supabase SQL](supabase/)
