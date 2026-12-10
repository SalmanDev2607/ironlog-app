// IronLog Main Application Controller

import { 
  DEFAULT_EXERCISES, 
  MUSCLE_GROUPS, 
  MUSCLE_TO_MEASUREMENT, 
  GOLDEN_RATIOS, 
  MEASUREMENT_KEYS, 
  WORKOUT_SPLITS,
  getMuscleScore,
  getMuscleRecovery,
  getTargetSets,
  getSuggestedWeight,
  getScheduledWorkout
} from './exercises.js';

import {
  loadState,
  saveState,
  getState,
  getTodayDate,
  getLatestWeight,
  getLocalAccount,
  formatWeight,
  parseWeightInput,
  formatLength,
  parseLengthInput,
  updateProjection,
  exportStateJson,
  importStateJson,
  exportWorkoutsCsv
} from './state.js';

import {
  startRestTimer,
  togglePauseRestTimer,
  adjustRestTimer,
  stopRestTimer,
  isRestTimerRunning,
  isRestTimerPaused,
  getRestTimeRemaining,
  formatTime,
  triggerHaptic
} from './timer.js';

import { ICONS } from './icons.js';

import {
  signUpWithEmail,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  resetPasswordForEmail,
  updatePassword,
  handleRecoveryRedirect,
  supportsCloudAuth,
  authErrorMessage
} from './supabase.js';

import {
  initSync,
  pullFromCloud,
  connectSync,
  disconnectSync,
  onSyncStatusChange,
  getSyncStatus,
  SYNC_STATUS
} from './sync.js';

import {
  mountChatWidget,
  toggleChat,
  clearChatCache,
  getAiConfig,
  openAiConfigModal,
  refreshChatForAccount
} from './chatbot.js';

// DOM Element shortcuts
const $ = (id) => document.getElementById(id);

const tabs = ['today', 'weight', 'body', 'progress', 'exercises', 'settings'];
const initialTab = new URLSearchParams(window.location.search).get('tab');
let currentTab = tabs.includes(initialTab) ? initialTab : 'today';
let modalReturnFocus;
let lastRenderedWorkout;
let bodyView = 'f'; // 'f' for front, 'b' for back
let bodyPointerX = 0;
let exerciseSearchQuery = '';
let exerciseFilterMuscle = 'all';

// Initialize App
export async function initApp() {
  loadState();
  applyTheme();

  renderApp();
  $('static-landing')?.setAttribute('hidden', '');
  mountChatWidget();
  setupTimerInterval();
  let localOwner = getLocalAccount();
  initSync(() => {
    const nextOwner = getLocalAccount();
    if (nextOwner !== localOwner) {
      localOwner = nextOwner;
      stopRestTimer();
      refreshChatForAccount();
      applyTheme();
      renderApp();
    } else if (!document.activeElement?.matches('#app input, #app select, #app textarea')) {
      applyTheme();
      renderApp();
    }
  });
  onSyncStatusChange(updateSyncIndicators);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  if (!supportsCloudAuth()) return;
  const recovery = await handleRecoveryRedirect();
  if (recovery.error) {
    showToast(recovery.error);
  } else if (recovery.isRecovery) {
    IronLog.showPasswordResetForm();
    return;
  }
  connectSync();
}

function escapeMarkup(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, ch => entities[ch]);
}

function saveLocalChanges() {
  if (saveState()) return true;
  showToast('This device could not save your changes. Free up storage or download a backup.');
  return false;
}

/**
 * Apply theme to document
 */
function applyTheme() {
  const state = getState();
  const theme = state.theme || 'dark';
  const root = document.documentElement;

  if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  } else {
    root.setAttribute('data-theme', theme);
  }
}

/**
 * Toast Notification
 */
export function showToast(message) {
  const existing = document.querySelector('.toast-notice');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast-notice';
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

/**
 * Open Modal
 */
export function openModal(htmlContent) {
  const md = $('md');
  const mb = $('mb');
  if (!md.classList.contains('show')) modalReturnFocus = document.activeElement;
  mb.innerHTML = htmlContent;
  md.style.display = 'flex';
  md.classList.add('show');
  mb.setAttribute('aria-label', mb.querySelector('h2')?.textContent || 'IronLog dialog');
  mb.focus();
}

export function closeModal() {
  const md = $('md');
  if (!md.classList.contains('show')) return;
  md.classList.remove('show');
  md.style.display = 'none';
  $('mb').replaceChildren();
  if (modalReturnFocus?.isConnected) modalReturnFocus.focus();
}

document.addEventListener('keydown', event => {
  const modal = $('mb');
  if (!$('md')?.classList.contains('show')) return;
  if (event.key === 'Escape') closeModal();
  if (event.key !== 'Tab') return;
  const controls = [...modal.querySelectorAll('button, a[href], input, select, textarea')]
    .filter(control => !control.disabled && control.getClientRects().length);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || (event.shiftKey && [first, modal].includes(document.activeElement)) ||
      (!event.shiftKey && document.activeElement === last)) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
});

/**
 * Format date for header
 */
function getFormattedHeaderDate() {
  return new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
}

/**
 * Get active workout today
 */
function getTodayWorkout() {
  const state = getState();
  if (state.a?.exerciseIds) return [state.a.n || 'Workout', state.a.exerciseIds];
  return getScheduledWorkout(state, new Date(state.a?.start || Date.now()));
}

/**
 * Daily exercise modifications list
 */
function getDailyMods() {
  const state = getState();
  const todayStr = getTodayDate(new Date(state.a?.start || Date.now()));
  if (!state.x || state.x.d !== todayStr) {
    state.x = { d: todayStr, rm: [], add: [], fo: [] };
  }
  return state.x;
}

/**
 * Helper to get combined exercises dict (default + custom)
 */
function getAllExercises() {
  const state = getState();
  return { ...DEFAULT_EXERCISES, ...(state.customExercises || {}) };
}

/**
 * Renders Top Header
 */
function renderHeader() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const status = syncPresentation();

  return `
    <header class="app-header">
      <div class="app-brand">
        <img src="./icons/icon.svg" alt="" class="app-logo">
        <div>
          <h1 style="font-size:24px;letter-spacing:1px">IRONLOG</h1>
          <div class="mu-sm">${getFormattedHeaderDate()}</div>
        </div>
      </div>
      <div class="app-actions">
        <button ${supportsCloudAuth() ? '' : 'hidden'} class="sync-pill" data-sync-button onclick="IronLog.openAuthModal()" title="${status.description}">
          <span class="sync-dot ${status.dot}"></span>
          <span>${status.label}</span>
        </button>
        <button class="icon-btn" onclick="IronLog.toggleChat()" title="IronLog Assistant" aria-label="IronLog Assistant">
          ${ICONS.bot}
        </button>
        <button class="icon-btn" onclick="IronLog.toggleTheme()" title="Toggle theme" aria-label="Toggle theme">
          ${isDark ? ICONS.sun : ICONS.moon}
        </button>
        <button class="icon-btn" onclick="IronLog.setTab('settings')" title="Settings" aria-label="Settings">
          ${ICONS.settings}
        </button>
      </div>
    </header>
  `;
}

function syncPresentation() {
  const { user, status } = getSyncStatus();
  if (status === SYNC_STATUS.OFFLINE) return { label: 'Offline', dot: 'offline', description: 'Changes are saved on this device.' };
  if (status === SYNC_STATUS.ERROR) return { label: 'Sync issue', dot: 'offline', description: 'Cloud sync is unavailable. Changes are saved on this device.' };
  if (status === SYNC_STATUS.SYNCING) return { label: 'Syncing…', dot: 'syncing', description: 'Checking for cloud changes.' };
  if (status === SYNC_STATUS.SYNCED) return { label: 'Synced', dot: 'synced', description: 'Changes are backed up to the cloud.' };
  if (user) return { label: 'Saved locally', dot: 'guest', description: 'Waiting to sync changes.' };
  return { label: 'Sign in', dot: 'guest', description: 'Sign in to back up your training.' };
}

function updateSyncIndicators() {
  const status = syncPresentation();
  for (const button of document.querySelectorAll('[data-sync-button]')) {
    button.title = status.description;
    button.firstElementChild.className = `sync-dot ${status.dot}`;
    button.lastElementChild.textContent = status.label;
  }
  for (const text of document.querySelectorAll('[data-sync-description]')) text.textContent = status.description;
}

/**
 * Renders Bottom Navigation
 */
function renderNavigation() {
  const state = getState();
  if (!state.p) return '';

  const tabs = [
    { id: 'today', label: 'Today', icon: ICONS.today },
    { id: 'weight', label: 'Weight', icon: ICONS.weight },
    { id: 'body', label: 'Body', icon: ICONS.body },
    { id: 'progress', label: 'Progress', icon: ICONS.progress },
    { id: 'exercises', label: 'Exercises', icon: ICONS.exercises }
  ];

  return tabs.map(t => `
    <button class="${currentTab === t.id ? 'on' : ''}" ${currentTab === t.id ? 'aria-current="page"' : ''} onclick="IronLog.setTab('${t.id}')">
      ${t.icon}
      <span>${t.label}</span>
    </button>
  `).join('');
}

/**
 * Render Rest Timer Floating Bar if active
 */
function renderRestTimerBar() {
  if (!isRestTimerRunning()) return '';
  const remaining = getRestTimeRemaining();
  
  return `
    <div class="rest-timer-bar">
      <span style="display:flex;align-items:center;color:var(--ac)">${ICONS.timer}</span>
      <div style="flex:1">
        <div class="mu-sm" style="font-weight:700;text-transform:uppercase">Resting</div>
        <div class="rest-timer-time" id="restTimerDisplay">${formatTime(remaining)}</div>
      </div>
      <button class="icon-btn sm" onclick="IronLog.adjustRest(-15)" title="Minus 15s">-15s</button>
      <button class="icon-btn sm" onclick="IronLog.adjustRest(30)" title="Plus 30s">+30s</button>
      <button class="icon-btn sm" onclick="IronLog.toggleRestPause()" id="restPauseBtn" aria-label="${isRestTimerPaused() ? 'Resume rest timer' : 'Pause rest timer'}">
        ${isRestTimerPaused() ? ICONS.play : ICONS.pause}
      </button>
      <button class="icon-btn sm" onclick="IronLog.dismissRest()" aria-label="Dismiss rest timer" style="color:var(--rd)">
        ${ICONS.close}
      </button>
    </div>
  `;
}

/**
 * Quick Weight Input Widget
 */
function renderQuickWeightWidget() {
  const state = getState();
  const currentKg = getLatestWeight();
  const unit = state.wu;
  const displayVal = formatWeight(currentKg, unit);

  return `
    <div class="c">
      <div class="r sb">
        <div>
          <b>Today’s Weight (${unit})</b>
          <div class="mu-sm">Last: ${displayVal} ${unit}</div>
        </div>
      </div>
      <form class="r" style="margin-top:10px" autocomplete="off" onsubmit="event.preventDefault(); IronLog.saveQuickWeight()">
        <input id="quickWeightInput" aria-label="Today’s weight in ${unit}" type="number" min="0.01" step="any" inputmode="decimal" required
               placeholder="${displayVal}" value="${displayVal}" style="flex:1">
        <button type="submit">Save</button>
      </form>
    </div>
  `;
}

/**
 * VIEW: Authentication Landing (Initial Website Open)
 */
function renderAuthFields() {
  const signingUp = IronLog.currentAuthTab === 'signup';
  return `
    <div class="auth-tabs">
      <button type="button" id="tab_signin" class="auth-tab ${!signingUp ? 'active' : ''}" aria-pressed="${!signingUp}" onclick="IronLog.switchAuthTab('signin')">Sign in</button>
      <button type="button" id="tab_signup" class="auth-tab ${signingUp ? 'active' : ''}" aria-pressed="${signingUp}" onclick="IronLog.switchAuthTab('signup')">Create account</button>
    </div>
    <p id="auth_error" class="form-error" role="alert" hidden></p>
    <form name="ironlog-auth" novalidate oninput="IronLog.clearAuthError()" onsubmit="event.preventDefault(); IronLog.submitAuth()">
      <label for="auth_email">Email address</label>
      <input id="auth_email" name="username" type="email" placeholder="you@example.com" autocomplete="section-ironlog-auth username"
             autocapitalize="none" spellcheck="false" aria-describedby="auth_error" required>
      <label for="auth_password">Password</label>
      <input id="auth_password" name="password" type="password" autocomplete="section-ironlog-auth ${signingUp ? 'new-password' : 'current-password'}"
             aria-describedby="auth_error" required>
      <button id="auth_submit_btn" class="w" type="submit">${signingUp ? 'Create account' : 'Sign in'}</button>
    </form>
    <button type="button" id="forgotButton" class="link-btn" ${signingUp ? 'hidden' : ''} onclick="IronLog.handleForgotPassword()">Forgot password?</button>
    <button type="button" id="googleButton" class="btn-google" onclick="IronLog.handleGoogleSignIn()">
      ${ICONS.google}<span>Continue with Google</span>
    </button>
  `;
}

function showFormError(box, message, field) {
  box.textContent = message;
  box.hidden = false;
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }
}

function renderAuthLandingView() {
  return `
    <section class="welcome">
      <header class="welcome-brand">
        <img src="./icons/icon.svg" alt="">
        <div><h1>IronLog</h1><p>Log workouts, track progress, and pick up where you left off.</p></div>
      </header>
      <section class="c welcome-local">
        <div><h2>Start training</h2><p>Save workouts and measurements on this device. An account is optional.</p></div>
        <button class="w" onclick="IronLog.enterAsGuest()">Continue on this device</button>
      </section>
      ${supportsCloudAuth() ? `<section class="c auth-card" id="landingAuth">
        <h2>Cloud backup</h2>
        <p class="mu">Sign in to sync your training across devices.</p>
        ${renderAuthFields()}
      </section>` : ''}
      ${supportsCloudAuth() ? '<a class="welcome-privacy" href="./privacy.html">Privacy policy</a>' : ''}
    </section>
  `;
}

/**
 * VIEW: Onboarding / Profile Setup
 */
function renderOnboardingView() {
  return `
    ${renderHeader()}
    <div class="c c-highlight">
      <h2>Set up your training profile</h2>
      <p class="mu">Your profile helps IronLog suggest starting weights and track your progress.</p>
      
      <label for="ob_gender">Gender</label>
      <select id="ob_gender">
        <option value="m">Male (Target Golden Ratios)</option>
        <option value="f">Female (Target Golden Ratios)</option>
        <option value="o">Other</option>
      </select>

      <div class="gr">
        <div>
          <label for="ob_age">Age</label>
          <input id="ob_age" type="number" value="26">
        </div>
        <div>
          <label for="ob_height">Height (cm)</label>
          <input id="ob_height" type="number" value="178">
        </div>
      </div>

      <div class="gr">
        <div>
          <label for="ob_weight">Weight (kg)</label>
          <input id="ob_weight" type="number" step="0.1" value="75">
        </div>
        <div>
          <label for="ob_goal">Primary Goal</label>
          <select id="ob_goal">
            <option value="gain">Build Muscle</option>
            <option value="lose">Lose Fat</option>
            <option value="both">Recomposition</option>
          </select>
        </div>
      </div>

      <label for="ob_level">Experience Level</label>
      <select id="ob_level">
        <option value="b">Beginner (&lt; 1 year lifting)</option>
        <option value="i" selected>Intermediate (1–3 years lifting)</option>
        <option value="a">Advanced (3+ years lifting)</option>
      </select>

      <div class="mu-sm" style="margin-top:12px">
        Schedule: 6-day Push-Pull-Legs split (Monday to Saturday), Sunday Rest. You can customize daily workouts anytime.
      </div>

      <button class="w" style="margin-top:16px" onclick="IronLog.saveOnboarding()">
        Go to Today
      </button>
    </div>
  `;
}

/**
 * VIEW: Today's Workout
 */
function renderTodayView() {
  const state = getState();
  const allEx = getAllExercises();
  const todayWorkout = getTodayWorkout();
  const todayStr = getTodayDate();
  const mods = getDailyMods();
  const unit = state.wu;

  let html = renderHeader();

  // Active workout or Check-in status
  if (state.a) {
    const elapsedSecs = Math.floor((Date.now() - state.a.start) / 1000);
    html += `
      <div class="c workout-hero c-highlight">
        <div class="r sb">
          <div>
            <div class="workout-kicker">In progress · ${escapeMarkup(state.a.n || todayWorkout?.[0] || 'Workout')}</div>
            <h2 id="activeTimer" style="font-size:32px;letter-spacing:1px">${formatTime(elapsedSecs)}</h2>
          </div>
          <button class="finish-workout" onclick="IronLog.checkoutWorkout()">
            Finish Workout
          </button>
        </div>
      </div>
    `;
  } else {
    html += `
      <div class="c workout-hero">
        <div class="r sb">
          <div>
            <div class="workout-kicker">Today’s plan</div>
            <h2>${todayWorkout ? todayWorkout[0] : 'Rest Day'}</h2>
          </div>
          ${todayWorkout ? `
            <div style="text-align:right">
              <button onclick="IronLog.checkinWorkout()">${ICONS.play} Start workout</button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  // Day selector override
  const currentOverrideVal = state.ov && state.ov.d === todayStr ? state.ov.i : 'auto';
  if (!state.a) html += `
    <div class="c" style="padding:12px 16px">
      <div class="r sb">
        <label for="workoutPlan" style="margin:0">Workout plan</label>
        <select id="workoutPlan" onchange="IronLog.setDayOverride(this.value)" style="width:auto;min-width:180px;padding:6px 10px">
          <option value="auto" ${currentOverrideVal === 'auto' ? 'selected' : ''}>Automatic (by weekday)</option>
          ${WORKOUT_SPLITS.map((s, idx) => `
            <option value="${idx}" ${currentOverrideVal === idx ? 'selected' : ''}>${s[0]}</option>
          `).join('')}
          <option value="-1" ${currentOverrideVal === -1 ? 'selected' : ''}>Rest Day</option>
        </select>
      </div>
    </div>
  `;

  if (todayWorkout) {
    let exerciseIds = [...todayWorkout[1]];
    // Auto-add hip thrust for female legs A
    if (!state.a?.exerciseIds && state.p.g === 'f' && todayWorkout[0] === 'Legs A' && !exerciseIds.includes('ht')) {
      exerciseIds.push('ht');
    }
    // Add custom additions
    exerciseIds = [...new Set([...exerciseIds, ...mods.add, ...(state.a?.sets.map(set => set.ex) || [])])]
      .filter(id => !mods.rm.includes(id));

    const readyExercises = [];
    const recoveringExercises = [];

    const recoveryByMuscle = new Map();
    const scoreByMuscle = new Map();
    exerciseIds.forEach(id => {
      const ex = allEx[id];
      if (!ex) return;
      if (!recoveryByMuscle.has(ex.primary)) recoveryByMuscle.set(ex.primary, getMuscleRecovery(ex.primary, state, allEx));
      if (!scoreByMuscle.has(ex.primary)) scoreByMuscle.set(ex.primary, getMuscleScore(ex.primary, state) ?? 1);
      const rec = recoveryByMuscle.get(ex.primary);
      if (rec.status === 'red' && !mods.fo.includes(id) && !state.a?.sets.some(set => set.ex === id)) {
        recoveringExercises.push(id);
      } else {
        readyExercises.push(id);
      }
    });

    // Prioritize lagging muscles
    readyExercises.sort((a, b) => {
      const scoreA = scoreByMuscle.get(allEx[a].primary);
      const scoreB = scoreByMuscle.get(allEx[b].primary);
      return scoreA - scoreB;
    });

    // Render Ready Exercises
    readyExercises.forEach(id => {
      const ex = allEx[id];
      const targetSetsCount = getTargetSets(ex.primary, state);
      const loggedSets = state.a ? state.a.sets.filter(s => s.ex === id) : [];
      const score = getMuscleScore(ex.primary, state);
      const isPriority = (state.p.pri || []).includes(ex.primary);
      const repRange = state.p.g === 'f' ? '8–15' : '6–12';

      // Suggested weight
      const lastSuggestedKg = loggedSets.length ? loggedSets[loggedSets.length - 1].w : getSuggestedWeight(id, state, allEx);
      const suggestedDisplayVal = +(unit === 'lbs' ? lastSuggestedKg * 2.20462 : lastSuggestedKg).toFixed(2);
      const stepVal = unit === 'lbs' ? '5' : '1.25';
      const suggestedReps = loggedSets.at(-1)?.r ?? 10;

      html += `
        <div class="c">
          <div class="r sb">
            <h3>${escapeMarkup(ex.name)}</h3>
            <div class="r">
              <button class="g sm" onclick="IronLog.showExerciseGuide('${id}')">Guide</button>
              <button class="g sm" onclick="IronLog.skipExercise('${id}')" title="Skip this exercise">Skip</button>
            </div>
          </div>

          <div class="r" style="margin:6px 0;flex-wrap:wrap">
            <span class="t">${ex.primary}</span>
            ${score && score < 0.93 ? '<span class="t t-ac">Below Target (+1 set)</span>' : ''}
            ${score && score >= 1.02 ? '<span class="t">At Target (2 sets)</span>' : ''}
            ${isPriority ? '<span class="t t-ac">Priority Focus (+1 set)</span>' : ''}
          </div>

          <div class="mu-sm" style="margin-bottom:8px">
            Target: <b>${targetSetsCount} sets</b> · <b>${repRange} reps</b>
          </div>

          <!-- Logged Sets Chips -->
          <div>
            ${loggedSets.map((s, sIdx) => `
              <span class="ch">
                <b>${s.w === 0 ? 'Bodyweight' : `${formatWeight(s.w, unit)} ${unit}`}</b> × ${s.r} reps
                ${state.a ? `<button class="del-set" onclick="IronLog.deleteSet('${id}', ${sIdx})" aria-label="Remove set ${sIdx + 1}">×</button>` : ''}
              </span>
            `).join('')}
          </div>

          <!-- Active Set Logger -->
          ${state.a ? (
            `
              <form class="set-form" onsubmit="event.preventDefault(); IronLog.logSet('${id}')">
                <div style="flex:1">
                  <label for="w_${id}">Weight (${unit})</label>
                  <div class="input-stepper">
                    <button type="button" onclick="IronLog.stepInput('w_${id}', -${stepVal})" aria-label="Decrease weight">−</button>
                    <input id="w_${id}" type="number" inputmode="decimal" min="0" step="any" value="${suggestedDisplayVal}" required>
                    <button type="button" onclick="IronLog.stepInput('w_${id}', ${stepVal})" aria-label="Increase weight">+</button>
                  </div>
                </div>
                <div style="flex:1">
                  <label for="r_${id}">Reps</label>
                  <div class="input-stepper">
                    <button type="button" onclick="IronLog.stepInput('r_${id}', -1)" aria-label="Decrease reps">−</button>
                    <input id="r_${id}" type="number" inputmode="numeric" min="1" step="1" value="${suggestedReps}" required>
                    <button type="button" onclick="IronLog.stepInput('r_${id}', 1)" aria-label="Increase reps">+</button>
                  </div>
                </div>
                <button type="submit">${loggedSets.length < targetSetsCount ? 'Log set' : 'Log extra set'}</button>
              </form>
              ${loggedSets.length >= targetSetsCount ? '<div class="set-complete">Target sets logged</div>' : ''}
            `
          ) : `
            <div class="mu-sm" style="margin-top:8px">Start workout above to log sets.</div>
          `}
        </div>
      `;
    });

    // Recovering Exercises Card
    if (recoveringExercises.length > 0) {
      html += `
        <div class="c" style="border-left:3px solid var(--rd)">
          <b>Omitted: Muscle Still Recovering</b>
          <div class="mu-sm">These exercises were filtered to allow adequate muscle protein synthesis & recovery (&lt; 36h).</div>
          <div style="margin-top:8px">
            ${recoveringExercises.map(id => {
              const ex = allEx[id];
              const rec = recoveryByMuscle.get(ex.primary);
              return `
                <div class="r sb" style="margin:6px 0;padding:6px 0;border-bottom:1px solid var(--bd)">
                  <span class="mu">${escapeMarkup(ex.name)} (${ex.primary}, ${rec.hours}h ago)</span>
                  <button class="g sm" onclick="IronLog.forceExercise('${id}')">Do Anyway</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    // Add Any Exercise dropdown
    const availableToAdd = Object.keys(allEx).filter(i => !exerciseIds.includes(i));
    availableToAdd.sort((a, b) => (allEx[a]?.name || '').localeCompare(allEx[b]?.name || ''));
    html += `
      <div class="c">
        <b>Customize Workout</b>
        <div class="mu-sm">Want to perform another movement? Select any exercise from your library:</div>
        <select aria-label="Add an exercise" onchange="IronLog.addExerciseToToday(this.value); this.value='';" style="margin-top:8px">
          <option value="">+ Add Exercise to Today...</option>
          ${availableToAdd.map(i => `<option value="${i}">${escapeMarkup(allEx[i].name)} (${allEx[i].primary})</option>`).join('')}
        </select>
      </div>
    `;
  }

  html += renderQuickWeightWidget();
  return html;
}

/**
 * VIEW: Weight Tracking & SVG Chart
 */
function renderWeightView() {
  const state = getState();
  const unit = state.wu;
  const weights = state.w || [];
  
  const recentWeights = weights.slice(-30);
  const dayMs = 86400000;
  const days = weights.map(entry => Date.parse(entry.d));
  const recentDays = days.slice(-30);
  let firstInWeek = Math.max(0, weights.length - 36);
  let sumInWeek = weights.slice(firstInWeek, weights.length - recentWeights.length)
    .reduce((sum, entry) => sum + entry.w, 0);
  const recentAverages = recentWeights.map((entry, index) => {
    const i = weights.length - recentWeights.length + index;
    sumInWeek += entry.w;
    while (days[i] - days[firstInWeek] >= 7 * dayMs) sumInWeek -= weights[firstInWeek++].w;
    return sumInWeek / (i - firstInWeek + 1);
  });

  let html = renderHeader();
  html += renderQuickWeightWidget();

  if (recentWeights.length > 1) {
    const vals = recentWeights.map(x => unit === 'lbs' ? x.w * 2.20462 : x.w);
    const avgVals = recentAverages.map(x => unit === 'lbs' ? x * 2.20462 : x);
    const allVals = vals.concat(avgVals);
    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const chartMin = minVal - 1;
    const chartMax = maxVal + 1;

    const getX = (idx) => 15 + (recentDays[idx] - recentDays[0]) * 290 / (recentDays.at(-1) - recentDays[0]);
    const getY = (val) => 110 - ((val - chartMin) / (chartMax - chartMin)) * 95;
    const pointsStr = (arr) => arr.map((y, i) => `${getX(i).toFixed(1)},${getY(y).toFixed(1)}`).join(' ');

    const weekAgo = [...weights].reverse().find(entry => Date.parse(entry.d) <= days.at(-1) - 7 * dayMs);
    const weekChange = weekAgo ? weights.at(-1).w - weekAgo.w : null;
    const diff7Display = weekChange === null ? '—' : `${weekChange > 0 ? '+' : ''}${formatWeight(weekChange, unit)} ${unit}`;

    html += `
      <div class="c">
        <h3>Weight Trend (Past ${vals.length} Entries)</h3>
        <div style="margin:12px 0">
          <svg viewBox="0 0 320 120" role="img" aria-label="Weight and seven-day average from ${recentWeights[0].d} to ${recentWeights.at(-1).d}" style="width:100%;height:auto;overflow:visible">
            <!-- Grid lines -->
            <line x1="15" y1="15" x2="305" y2="15" stroke="var(--bd)" stroke-dasharray="2 2"/>
            <line x1="15" y1="62" x2="305" y2="62" stroke="var(--bd)" stroke-dasharray="2 2"/>
            <line x1="15" y1="110" x2="305" y2="110" stroke="var(--bd)" stroke-dasharray="2 2"/>

            <!-- Daily Line -->
            <polyline points="${pointsStr(vals)}" fill="none" stroke="var(--mu)" stroke-width="1.5" stroke-dasharray="3 3"/>
            <!-- 7-Day Moving Avg Line -->
            <polyline points="${pointsStr(avgVals)}" fill="none" stroke="var(--ac)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
            <!-- Latest Point Dot -->
            <circle cx="${getX(vals.length - 1)}" cy="${getY(vals[vals.length - 1])}" r="4" fill="var(--ac)"/>
          </svg>
        </div>
        <div class="r sb mu-sm">
          <span>Min: ${minVal.toFixed(1)} ${unit}</span>
          <span>Solid line = 7-day average</span>
          <span>Max: ${maxVal.toFixed(1)} ${unit}</span>
        </div>
      </div>

      <div class="c">
        <div class="gr">
          <div>
            <div class="mu-sm">Current Weight</div>
            <h2>${formatWeight(getLatestWeight(), unit)} ${unit}</h2>
          </div>
          <div>
            <div class="mu-sm">Change from last week</div>
            <h2>${diff7Display}</h2>
          </div>
        </div>
      </div>
    `;
  } else {
    html += `
      <div class="c">
        <p class="mu">Log your weight on two or more days to generate your rolling 7-day trend chart.</p>
      </div>
    `;
  }

  // Weight History Table
  if (weights.length > 0) {
    html += `
      <div class="c">
        <div class="r sb">
          <h3>Weight History</h3>
          <span class="mu-sm">${weights.length} entries</span>
        </div>
        <table>
          <tr>
            <th>Date</th>
            <th>Weight (${unit})</th>
            <th>Action</th>
          </tr>
          ${weights.slice(-10).reverse().map((entry, idx) => `
            <tr>
              <td>${entry.d}</td>
              <td><b>${formatWeight(entry.w, unit)} ${unit}</b></td>
              <td>
                <button class="g sm" style="color:var(--rd);padding:2px 8px" onclick="IronLog.deleteWeightEntry('${entry.d}')">
                  Delete
                </button>
              </td>
            </tr>
          `).join('')}
        </table>
      </div>
    `;
  }

  return html;
}

/**
 * VIEW: Body Measurements & Golden Ratios
 */
function renderBodyView() {
  const state = getState();
  const unit = state.u;
  const lastEntry = state.m.length ? state.m[state.m.length - 1] : null;
  const daysSinceLast = lastEntry ? (Date.parse(getTodayDate()) - Date.parse(lastEntry.d)) / 86400000 : 999;
  const isDue = !lastEntry || daysSinceLast >= 28;

  let html = renderHeader();

  html += `
    <div class="c c-highlight">
      <div class="r sb">
        <h2>Monthly Body Check</h2>
        <div class="r">
          <button class="${unit === 'cm' ? '' : 'g'} sm" onclick="IronLog.setLengthUnit('cm')">cm</button>
          <button class="${unit === 'in' ? '' : 'g'} sm" onclick="IronLog.setLengthUnit('in')">in</button>
        </div>
      </div>

      <div class="mu" style="margin:8px 0">
        ${lastEntry 
          ? (isDue 
              ? `<b style="color:var(--ac)">Measurements Due Now.</b> Last recorded ${lastEntry.d}.`
              : `Last recorded ${lastEntry.d}. Next check in ~${Math.max(1, Math.ceil(28 - daysSinceLast))} days.`)
          : 'Record your baseline measurements to calculate Golden Ratio proportions and next-month projections.'}
      </div>

      <div class="gr" style="margin-top:12px">
        ${MEASUREMENT_KEYS.map(k => `
          <div>
            <label for="bm_${k}">${k} (${unit})</label>
            <input id="bm_${k}" type="number" step="0.1" 
                   value="${lastEntry && lastEntry.v[k] ? formatLength(lastEntry.v[k], unit) : ''}" 
                   placeholder="0.0">
          </div>
        `).join('')}
      </div>

      <div class="r sb" style="margin-top:12px">
        <button class="g sm" onclick="IronLog.showMeasureGuide()">How to Measure</button>
        <span class="mu-sm">Measure relaxed in morning</span>
      </div>

      <button class="w" style="margin-top:14px" onclick="IronLog.saveMeasurements()">
        Save & Update Plan
      </button>
    </div>
  `;

  // Priority Muscles Selector
  const currentPri = state.p?.pri || [];
  html += `
    <div class="c">
      <h3>Target Muscle Focus</h3>
      <div class="mu-sm" style="margin-bottom:8px">
        Tap to toggle priority muscles. Selected muscles receive <b>+1 extra set</b> in every workout and accelerated monthly growth projections:
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${MUSCLE_GROUPS.map(m => `
          <button class="${currentPri.includes(m) ? '' : 'g'} sm" onclick="IronLog.toggleMusclePriority('${m}')">
            ${currentPri.includes(m) ? '★ ' : ''}${m}
          </button>
        `).join('')}
      </div>
    </div>
  `;

  // Golden Ratios vs Actual
  if (lastEntry) {
    const gender = state.p.g === 'f' ? 'f' : 'm';
    const ratios = GOLDEN_RATIOS[gender];
    const userH = state.p.h;

    html += `
      <div class="c">
        <h3>Golden-Era Proportion Analysis</h3>
        <div class="mu-sm" style="margin-bottom:12px">
          Compares your measurements against classic bodybuilding aesthetic proportions based on height (${userH} cm).
          Tap any bar to expand details.
        </div>

        ${MUSCLE_GROUPS.filter(m => getMuscleScore(m, state) !== null).map(m => {
          const score = getMuscleScore(m, state);
          const barColor = score < 0.93 ? 'var(--ac)' : 'var(--gn)';
          const key = MUSCLE_TO_MEASUREMENT[m];
          const ratioVal = ratios[key];
          const targetCm = userH * ratioVal;
          const userMeasureCm = lastEntry.v[key];
          const pct = Math.round(score * 100);

          let statusText = 'Close to Target (3 sets)';
          if (score < 0.93) statusText = 'Below Target (+1 set volume)';
          else if (score >= 1.02) statusText = 'At Target (2 sets maintenance)';

          return `
            <details class="rw" style="margin-top:10px">
              <summary class="r sb">
                <span style="text-transform:capitalize;font-weight:600">${m}</span>
                <span class="mu-sm">${pct}% · ${statusText}</span>
              </summary>
              <div class="bar">
                <i style="width:${Math.min(100, pct)}%;background:${barColor}"></i>
              </div>
              <div class="cl">
                <b>Formula breakdown:</b><br>
                Your ${key}: ${formatLength(userMeasureCm, unit)} ${unit}<br>
                Target: ${formatLength(targetCm, unit)} ${unit} (${ratioVal} × height ${formatLength(userH, unit)} ${unit}) = <b>${pct}%</b><br>
                &bull; &lt;93%: 4 sets (lagging)<br>
                &bull; 93–102%: 3 sets (optimal)<br>
                &bull; &ge;102%: 2 sets (maintenance)
              </div>
            </details>
          `;
        }).join('')}
      </div>
    `;
  }

  return html;
}

/**
 * VIEW: Progress & Interactive 3D SVG Recovery Body
 */
function renderProgressView() {
  const state = getState();
  const sessions = state.s || [];
  const currentMonthStr = getTodayDate().slice(0, 7);
  const thisMonthSessions = sessions.filter(s => s.d.slice(0, 7) === currentMonthStr);
  const timedSessions = thisMonthSessions.filter(s => s.start && s.end >= s.start);
  const avgDurationMin = timedSessions.length
    ? Math.round(timedSessions.reduce((acc, s) => acc + (s.end - s.start) / 60000, 0) / timedSessions.length)
    : null;

  let html = renderHeader();

  // Summary Metrics
  html += `
    <div class="c">
      <div class="gr">
        <div>
          <div class="mu-sm">Sessions This Month</div>
          <h2>${thisMonthSessions.length}</h2>
        </div>
        <div>
          <div class="mu-sm">Avg Workout Time</div>
          <h2>${avgDurationMin == null ? '—' : avgDurationMin + ' min'}</h2>
        </div>
      </div>
    </div>
  `;

  // Interactive Muscle Recovery Model
  html += `
    <div class="c">
      <div class="r sb">
        <h3>Muscle Recovery Map</h3>
        <button class="g sm" id="rotateBodyButton" onclick="IronLog.rotateBodyView()">Show ${bodyView === 'f' ? 'back' : 'front'}</button>
      </div>

      <div id="bodyFigureContainer" 
           onpointerdown="IronLog.onBodyPointerDown(event)" 
           onpointerup="IronLog.onBodyPointerUp(event)"
           style="touch-action:pan-y;transition:transform 0.2s;margin:12px 0">
        ${renderBodySvg()}
      </div>

      <div class="r" style="justify-content:center;gap:12px;margin:8px 0">
        <span class="mu-sm" id="bodyViewLabel">${bodyView === 'f' ? 'Front view' : 'Back view'}</span>
      </div>

      <!-- Recovery Status Pills -->
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">
        ${MUSCLE_GROUPS.map(m => {
          const rec = getMuscleRecovery(m, state, getAllExercises());
          const colorVar = rec.status === 'red' ? 'var(--rd)' : rec.status === 'yellow' ? 'var(--yl)' : 'var(--gn)';
          return `
            <span class="ch" style="font-size:13px">
              <span class="dot" style="background:${colorVar}"></span>
              <b>${m}:</b>&nbsp;${rec.label} ${rec.hours < 100 ? `(${rec.hours}h)` : ''}
            </span>
          `;
        }).join('')}
      </div>
      <div class="mu-sm" style="margin-top:8px">
        <span style="color:var(--rd)">● Red:</span> Recovering (&lt;36h). 
        <span style="color:var(--yl)">● Yellow:</span> Near ready (36–56h). 
        <span style="color:var(--gn)">● Green:</span> Ready (&gt;56h).
      </div>
    </div>
  `;

  // Next Month Projection Card
  if (state.pr) {
    const unit = state.u;
    const wUnit = state.wu;
    const lastM = state.m.length ? state.m[state.m.length - 1].v : {};

    html += `
      <div class="c">
        <h3>1-Month Growth Forecast</h3>
        <div class="mu-sm" style="margin-bottom:8px">
          Based on your measurements from ${escapeMarkup(state.pr.d)} and your current goal:
        </div>
        <table>
          <tr>
            <th>Measurement</th>
            <th>Current → Projected</th>
          </tr>
          ${MEASUREMENT_KEYS.filter(k => lastM[k] && state.pr.e[k]).map(k => {
            const currentVal = lastM[k];
            const projectedVal = state.pr.e[k] || currentVal;
            const diff = +(projectedVal - currentVal).toFixed(2);
            const diffSign = diff >= 0 ? '+' : '';
            return `
              <tr>
                <td style="text-transform:capitalize">${k}</td>
                <td>
                  ${formatLength(currentVal, unit)} → <b>${formatLength(projectedVal, unit)} ${unit}</b>
                  <span class="mu-sm">(${diffSign}${formatLength(diff, unit)})</span>
                </td>
              </tr>
            `;
          }).join('')}
          <tr>
            <td>Body Weight</td>
            <td>${formatWeight(getLatestWeight(), wUnit)} → <b>${formatWeight(state.pr.wt, wUnit)} ${wUnit}</b></td>
          </tr>
        </table>
      </div>
    `;
  }

  // Previous Month Comparison Card (Predicted vs Actual)
  if (state.c) {
    const unit = state.u;
    const wUnit = state.wu;
    html += `
      <div class="c">
        <h3>Last Month: Predicted vs Actual</h3>
        <table>
          <tr>
            <th>Metric</th>
            <th>Predicted</th>
            <th>Actual</th>
          </tr>
          ${MEASUREMENT_KEYS.map(k => `
            <tr>
              <td style="text-transform:capitalize">${k}</td>
              <td>${formatLength(state.c.pred[k], unit)} ${unit}</td>
              <td><b>${formatLength(state.c.act[k], unit)} ${unit}</b></td>
            </tr>
          `).join('')}
          <tr>
            <td>Weight</td>
            <td>${formatWeight(state.c.wp, wUnit)} ${wUnit}</td>
            <td><b>${formatWeight(state.c.wa, wUnit)} ${wUnit}</b></td>
          </tr>
        </table>
      </div>
    `;
  }

  // Recent Workouts Log
  html += `
    <div class="c">
      <h3>Workout History</h3>
      ${sessions.length > 0 ? (
        sessions.slice(-8).reverse().map(session => {
          const duration = session.start && session.end >= session.start ? Math.round((session.end - session.start) / 60000) : null;
          return `
            <div style="padding:8px 0;border-bottom:1px solid var(--bd)">
              <div class="r sb">
                <b>${session.d} · ${escapeMarkup(session.n)}</b>
                <span class="mu-sm">${duration == null ? '' : duration + ' min · '}${session.sets.length} sets</span>
              </div>
              <div class="mu-sm" style="margin-top:4px">
                ${session.sets.map(s => {
                  const ex = getAllExercises()[s.ex];
                  return `${escapeMarkup(ex ? ex.name : s.ex)} (${formatWeight(s.w, state.wu)}${state.wu}×${s.r})`;
                }).slice(0, 4).join(', ')}${session.sets.length > 4 ? '...' : ''}
              </div>
            </div>
          `;
        }).join('')
      ) : `
        <div class="mu-sm" style="margin-top:8px">Your completed workouts will appear here.</div>
      `}
    </div>
  `;

  return html;
}

/**
 * VIEW: Exercise Library Browser
 */
function renderExercisesView() {
  return `
    ${renderHeader()}
    <div class="c">
      <div class="r sb">
        <h2>Exercise library</h2>
        <button class="g sm" onclick="IronLog.showAddCustomExerciseModal()">Add exercise</button>
      </div>
      <label for="exerciseSearch">Search by name or muscle</label>
      <input type="search" id="exerciseSearch" placeholder="Search exercises" value="${escapeMarkup(exerciseSearchQuery)}"
             oninput="IronLog.onSearchExercise(this.value)">
      <div class="exercise-filters">
        ${['all', ...MUSCLE_GROUPS].map(m => `
          <button class="${exerciseFilterMuscle === m ? '' : 'g'} sm" data-muscle="${m}"
                  aria-pressed="${exerciseFilterMuscle === m}" onclick="IronLog.setExerciseFilter('${m}')">${m}</button>
        `).join('')}
      </div>
    </div>
    <div id="exerciseResults">${renderExerciseResults()}</div>
  `;
}

function renderExerciseResults() {
  const query = exerciseSearchQuery.trim().toLowerCase();
  const matches = Object.entries(getAllExercises()).filter(([, ex]) => {
    const muscles = [ex.primary, ...ex.secondary];
    return (ex.name.toLowerCase().includes(query) || muscles.some(m => m.includes(query))) &&
      (exerciseFilterMuscle === 'all' || muscles.includes(exerciseFilterMuscle));
  });
  matches.sort(([, a], [, b]) => a.name.localeCompare(b.name));
  if (!matches.length) return '<p class="c mu" role="status">No exercises match your search.</p>';
  return matches.map(([id, ex]) => `
    <button class="ex-card" type="button" onclick="IronLog.showExerciseGuide('${id}')">
      <span class="r sb"><b>${escapeMarkup(ex.name)}</b><span class="t">${ex.primary}</span></span>
      ${ex.steps[0] ? `<span class="mu-sm">${escapeMarkup(ex.steps[0])}</span>` : ''}
    </button>
  `).join('');
}

/**
 * VIEW: Settings & Data Management
 */
function renderSettingsView() {
  const state = getState();
  const syncInfo = getSyncStatus();
  const status = syncPresentation();
  const ai = getAiConfig();
  let html = renderHeader();

  html += `
    <div class="c">
      <h2>Preferences</h2>

      <label>Display Theme</label>
      <select onchange="IronLog.updateSetting('theme', this.value)">
        <option value="dark" ${state.theme === 'dark' ? 'selected' : ''}>Dark</option>
        <option value="light" ${state.theme === 'light' ? 'selected' : ''}>Light</option>
        <option value="system" ${state.theme === 'system' ? 'selected' : ''}>Match device</option>
      </select>

      <div class="gr">
        <div>
          <label>Weight Unit</label>
          <select onchange="IronLog.updateSetting('wu', this.value)">
            <option value="kg" ${state.wu === 'kg' ? 'selected' : ''}>Kilograms (kg)</option>
            <option value="lbs" ${state.wu === 'lbs' ? 'selected' : ''}>Pounds (lbs)</option>
          </select>
        </div>
        <div>
          <label>Length Unit</label>
          <select onchange="IronLog.updateSetting('u', this.value)">
            <option value="cm" ${state.u === 'cm' ? 'selected' : ''}>Centimeters (cm)</option>
            <option value="in" ${state.u === 'in' ? 'selected' : ''}>Inches (in)</option>
          </select>
        </div>
      </div>

      <div class="gr">
        <div>
          <label>Rest Timer (sec)</label>
          <input type="number" min="5" max="900" step="1" value="${state.restTimerDuration}"
                 onchange="IronLog.updateSetting('restTimerDuration', +this.value)">
        </div>
        <div>
          <label>Sound & Chimes</label>
          <select onchange="IronLog.updateSetting('soundEnabled', this.value === 'true')">
            <option value="true" ${state.soundEnabled ? 'selected' : ''}>Enabled</option>
            <option value="false" ${!state.soundEnabled ? 'selected' : ''}>Muted</option>
          </select>
        </div>
      </div>
    </div>

    ${supportsCloudAuth() ? `<div class="c">
      <div class="r sb">
        <h3>Cloud backup</h3>
        <button class="sync-pill" data-sync-button title="${status.description}" onclick="IronLog.openAuthModal()">
          <span class="sync-dot ${status.dot}"></span><span>${status.label}</span>
        </button>
      </div>
      <p class="mu-sm" data-sync-description>${status.description}</p>
      ${syncInfo.user ? `
        <p class="mu">Signed in as <b>${escapeMarkup(syncInfo.user.email)}</b></p>
        <div class="r">
          <button class="g" onclick="IronLog.handleManualSync()">${ICONS.sync} Sync now</button>
          <button class="g danger-outline" onclick="IronLog.handleSignOut()">Sign out</button>
        </div>
      ` : `<button class="g" onclick="IronLog.openAuthModal()">Sign in or create an account</button>
        ${getLocalAccount() ? '<button class="g" onclick="IronLog.handleSignOut()">Close local account</button>' : ''}`}
    </div>` : ''}

    <div class="c">
      <h3>Training data</h3>
      <p class="mu-sm">Download a backup, restore from an IronLog backup, or export your workout history.</p>
      <div class="data-actions">
        <button class="g" onclick="IronLog.exportBackup()">Download backup</button>
        <button class="g" onclick="IronLog.triggerImport()">Restore backup</button>
        <button class="g" onclick="IronLog.exportCsv()">Export workouts (CSV)</button>
      </div>
      <input type="file" id="importFileInput" accept=".json,application/json" onchange="IronLog.handleFileImport(event)" hidden>
    </div>

    <!-- Profile Editor Card -->
    ${state.p ? `
      <div class="c">
        <h3>Edit Profile</h3>
        <div class="gr">
          <div>
            <label for="ed_gender">Gender</label>
            <select id="ed_gender">
              <option value="m" ${state.p.g === 'm' ? 'selected' : ''}>Male</option>
              <option value="f" ${state.p.g === 'f' ? 'selected' : ''}>Female</option>
              <option value="o" ${state.p.g === 'o' ? 'selected' : ''}>Other</option>
            </select>
          </div>
          <div>
            <label for="ed_age">Age</label>
            <input id="ed_age" type="number" value="${escapeMarkup(state.p.a)}">
          </div>
        </div>

        <div class="gr">
          <div>
            <label for="ed_height">Height (cm)</label>
            <input id="ed_height" type="number" value="${escapeMarkup(state.p.h)}">
          </div>
          <div>
            <label for="ed_weight">Weight (kg)</label>
            <input id="ed_weight" type="number" step="0.1" value="${escapeMarkup(state.p.w)}">
          </div>
        </div>

        <div class="gr">
          <div>
            <label for="ed_goal">Primary Goal</label>
            <select id="ed_goal">
              <option value="gain" ${state.p.o === 'gain' ? 'selected' : ''}>Build Muscle</option>
              <option value="lose" ${state.p.o === 'lose' ? 'selected' : ''}>Lose Fat</option>
              <option value="both" ${['both', 'maintain'].includes(state.p.o) ? 'selected' : ''}>Recomposition</option>
            </select>
          </div>
          <div>
            <label for="ed_level">Experience</label>
            <select id="ed_level">
              <option value="b" ${state.p.l === 'b' ? 'selected' : ''}>Beginner</option>
              <option value="i" ${state.p.l === 'i' ? 'selected' : ''}>Intermediate</option>
              <option value="a" ${state.p.l === 'a' ? 'selected' : ''}>Advanced</option>
            </select>
          </div>
        </div>

        <button class="g" style="margin-top:14px;width:100%" onclick="IronLog.saveProfileEdit()">
          Save Profile Updates
        </button>
      </div>
    ` : ''}

    <div class="c">
      <h3>Training assistant</h3>
      <p class="mu-sm">${ai.apiKey ? 'Cloud AI configured for this device.' : 'Ask about your routine or browse training guidance offline.'}</p>
      <div class="data-actions">
        <button class="g" onclick="IronLog.toggleChat()">Open assistant</button>
        <button class="g" onclick="IronLog.openAiSettings()">Assistant settings</button>
        <button class="g" onclick="IronLog.handleClearChatCache()">Clear answer cache</button>
      </div>
    </div>

  `;

  return html;
}

/**
 * Interactive SVG Recovery Body Model Builder
 */
function renderBodySvg() {
  const state = getState();
  const allEx = getAllExercises();

  const getMuscleColor = (muscle) => {
    const rec = getMuscleRecovery(muscle, state, allEx);
    if (rec.status === 'red') return 'var(--rd)';
    if (rec.status === 'yellow') return 'var(--yl)';
    return 'var(--gn)';
  };

  const createPath = (d, fill) => 
    `<path d="${d}" fill="${fill}" stroke="var(--cd)" stroke-width="1.3" stroke-linejoin="round"/>`;

  const mirrorPath = (d) => 
    d.replace(/(-?\d+(\.\d+)?),(-?\d+(\.\d+)?)/g, (match, x, a, y) => `${200 - parseFloat(x)},${y}`);

  const createMirroredMuscle = (d, muscle) => {
    const color = muscle ? getMuscleColor(muscle) : 'var(--bd)';
    return createPath(d, color) + createPath(mirrorPath(d), color);
  };

  const createStaticBone = (d) => 
    createPath(d, '#2b3038') + createPath(mirrorPath(d), '#2b3038');

  const arm = createMirroredMuscle(
    'M56,82Q66,80 70,90Q68,106 62,116Q52,112 52,98Q52,88 56,82Z', 
    bodyView === 'f' ? 'biceps' : 'triceps'
  );

  const legs = createMirroredMuscle(
    'M76,148Q92,150 99,150L97,206Q86,222 76,208Q68,176 76,148Z', 
    bodyView === 'f' ? 'quads' : 'hamstrings'
  );

  const calf = createMirroredMuscle(
    'M78,228Q92,230 96,230Q96,258 90,282Q80,282 76,256Q74,240 78,228Z', 
    'calves'
  );

  const shoulders = createMirroredMuscle(
    'M74,52Q56,54 52,72Q54,80 62,82Q70,66 82,60Z', 
    'shoulders'
  );

  let svgContent = `
    <svg viewBox="0 0 200 316" style="max-width:240px;display:block;margin:auto">
      <ellipse cx="100" cy="22" rx="11" ry="14" fill="var(--mu)"/>
      <path d="M93,34L93,46L107,46L107,34Z" fill="var(--mu)"/>
  `;

  if (bodyView === 'f') {
    // Front View
    svgContent += legs;
    svgContent += createStaticBone('M82,212Q90,222 97,210L97,224Q88,230 82,224Z');
    svgContent += calf;
    svgContent += createStaticBone('M82,284Q92,284 94,284L96,300Q86,306 80,300Z');
    svgContent += createMirroredMuscle('M74,128Q88,140 99,140L99,150Q84,150 76,144Z');
    svgContent += createMirroredMuscle('M72,88Q80,96 86,92L86,132Q78,130 74,120Q70,104 72,88Z', 'abs');
    svgContent += [
      'M88,92L99,92L99,102L88,102Z',
      'M88,104L99,104L99,114L88,114Z',
      'M89,116L99,116L99,126L89,126Z',
      'M90,128L99,128L99,138L90,138Z'
    ].map(d => createMirroredMuscle(d, 'abs')).join('');
    svgContent += createMirroredMuscle('M82,60Q92,56 99,62L99,88Q84,94 72,84Q70,68 82,60Z', 'chest');
    svgContent += createMirroredMuscle('M94,44L74,52L84,58L97,52Z', 'back');
  } else {
    // Back View
    svgContent += createMirroredMuscle('M76,138Q90,132 99,138L99,166Q84,172 74,160Q72,148 76,138Z', 'glutes');
    svgContent += legs;
    svgContent += createStaticBone('M82,212Q90,222 97,210L97,224Q88,230 82,224Z');
    svgContent += calf;
    svgContent += createStaticBone('M82,284Q92,284 94,284L96,300Q86,306 80,300Z');
    svgContent += createMirroredMuscle('M76,62Q72,88 80,114Q90,126 99,128L99,98Q86,82 76,62Z', 'back');
    svgContent += createMirroredMuscle('M100,44L74,54Q84,64 100,96Q116,64 126,54Z', 'back');
  }

  svgContent += arm;
  svgContent += createMirroredMuscle('M50,118Q60,116 62,122Q58,150 46,172Q36,160 40,140Q44,126 50,118Z', 'forearms');
  svgContent += createStaticBone('M46,172Q36,174 30,186Q34,196 40,190Q44,200 50,192Q52,184 48,174Z');
  svgContent += shoulders;
  svgContent += '</svg>';

  return svgContent;
}

/**
 * Main Render Dispatcher
 */
export function renderApp() {
  const state = getState();
  const appContainer = $('app');
  const navContainer = $('nv');
  if (!appContainer) return;

  const syncInfo = getSyncStatus();
  const hasGuestPass = Boolean(state.p || getLocalAccount()) || sessionStorage.getItem('il_guest_pass') === 'true';
  document.body.classList.toggle('show-training-assistant', Boolean(state.p));

  // 1. Initial website open: show Auth Landing view if not logged in and hasn't chosen guest pass
  if (!syncInfo.user && !hasGuestPass) {
    if (navContainer) navContainer.style.display = 'none';
    appContainer.innerHTML = renderAuthLandingView();
    return;
  }

  // 2. Initial profile setup if not completed
  if (!state.p) {
    if (navContainer) navContainer.style.display = 'none';
    appContainer.innerHTML = renderOnboardingView();
    return;
  }

  if (navContainer) {
    navContainer.style.display = 'flex';
    navContainer.innerHTML = renderNavigation();
  }

  const viewRenderers = {
    today: renderTodayView,
    weight: renderWeightView,
    body: renderBodyView,
    progress: renderProgressView,
    exercises: renderExercisesView,
    settings: renderSettingsView
  };

  const renderer = viewRenderers[currentTab] || renderTodayView;
  const workoutStart = state.a?.start;
  const drafts = currentTab === 'today' && workoutStart && workoutStart === lastRenderedWorkout
    ? [...appContainer.querySelectorAll('.set-form input')].filter(input => input.value !== input.defaultValue)
    : [];
  appContainer.innerHTML = renderer() + renderRestTimerBar();
  for (const draft of drafts) {
    const input = $(draft.id);
    if (input) input.value = draft.value;
  }
  lastRenderedWorkout = currentTab === 'today' ? workoutStart : undefined;
}

/**
 * Active Workout Timer Interval
 */
function setupTimerInterval() {
  setInterval(() => {
    const state = getState();
    const activeTimerEl = $('activeTimer');
    if (activeTimerEl && state.a) {
      const elapsed = Math.floor((Date.now() - state.a.start) / 1000);
      activeTimerEl.textContent = formatTime(elapsed);
    }
  }, 1000);
}

function validProfileNumbers(age, height, weight) {
  if (Number.isInteger(age) && age >= 1 && age <= 120 &&
      Number.isFinite(height) && height > 0 && height <= 300 &&
      Number.isFinite(weight) && weight > 0 && weight <= 700) return true;
  showToast('Enter a valid age, height in centimeters, and weight in kilograms.');
  return false;
}

// Global actions namespace
window.IronLog = {
  toggleChat() {
    toggleChat();
  },

  openAiSettings() {
    openAiConfigModal();
  },

  getCurrentUser() {
    return getSyncStatus().user;
  },

  handleClearChatCache() {
    clearChatCache();
    showToast('Assistant cache cleared.');
    renderApp();
  },

  setTab(tabId) {
    if (!tabs.includes(tabId)) return;
    currentTab = tabId;
    renderApp();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  toggleTheme() {
    const state = getState();
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    state.theme = nextTheme;
    saveState();
    applyTheme();
    renderApp();
  },

  updateSetting(key, val) {
    const state = getState();
    if (key === 'restTimerDuration' && (!Number.isInteger(val) || val < 5 || val > 900)) {
      showToast('Choose a rest time between 5 and 900 seconds.');
      renderApp();
      return;
    }
    state[key] = val;
    saveState();
    if (key === 'theme') applyTheme();
    renderApp();
  },

  setLengthUnit(unit) {
    const state = getState();
    state.u = unit;
    saveState();
    renderApp();
  },

  stepInput(inputId, delta) {
    const el = $(inputId);
    if (!el) return;
    const current = parseFloat(el.value) || 0;
    const step = delta;
    const updated = Math.max(0, current + step);
    el.value = updated % 1 === 0 ? updated : updated.toFixed(2).replace(/\.00$/, '');
  },

  saveOnboarding() {
    const g = $('ob_gender').value;
    const a = +$('ob_age').value;
    const h = +$('ob_height').value;
    const w = +$('ob_weight').value;
    const o = $('ob_goal').value;
    const l = $('ob_level').value;

    if (!validProfileNumbers(a, h, w)) return;

    const state = getState();
    state.p = { g, a, h, w, o, l, pri: [] };
    if (!state.w.length) state.w = [{ d: getTodayDate(), w }];
    if (!saveLocalChanges()) return;
    renderApp();
    showToast('Your profile is ready.');
  },

  saveProfileEdit() {
    const age = Number($('ed_age').value);
    const height = Number($('ed_height').value);
    const weight = Number($('ed_weight').value);
    if (!validProfileNumbers(age, height, weight)) return;
    const state = getState();
    Object.assign(state.p, { g: $('ed_gender').value, a: age, h: height, w: weight, o: $('ed_goal').value, l: $('ed_level').value });
    updateProjection();
    if (!saveLocalChanges()) return;
    showToast('Profile saved.');
    renderApp();
  },

  saveQuickWeight() {
    const input = $('quickWeightInput');
    if (!input) return;
    const state = getState();
    const parsedKg = parseWeightInput(input.value, state.wu);
    if (!parsedKg) return showToast('Please enter a valid weight.');

    const todayStr = getTodayDate();
    state.w = state.w.filter(entry => entry.d !== todayStr);
    state.w.push({ d: todayStr, w: parsedKg });
    state.w.sort((a, b) => a.d.localeCompare(b.d));
    updateProjection();
    if (!saveLocalChanges()) return;
    showToast('Weight recorded.');
    renderApp();
  },

  deleteWeightEntry(dateStr) {
    const state = getState();
    state.w = state.w.filter(e => e.d !== dateStr);
    updateProjection();
    if (!saveLocalChanges()) return;
    showToast('Weight entry removed.');
    renderApp();
  },

  checkinWorkout() {
    const state = getState();
    const workout = getTodayWorkout();
    if (state.a || !workout) return;
    const [name, exerciseIds] = workout;
    const ids = [...exerciseIds];
    if (state.p.g === 'f' && name === 'Legs A' && !ids.includes('ht')) ids.push('ht');
    state.a = { d: getTodayDate(), n: name, start: Date.now(), exerciseIds: ids, sets: [] };
    if (!saveLocalChanges()) { state.a = null; return; }
    triggerHaptic([100]);
    renderApp();
  },

  checkoutWorkout() {
    const state = getState();
    if (!state.a) return;

    const active = state.a;
    const hasSets = active.sets.length > 0;
    if (!hasSets && !confirm('End this workout without logging any sets?')) return;
    if (hasSets) state.s.push({
      d: active.d || getTodayDate(new Date(active.start)),
      n: active.n || getTodayWorkout()?.[0] || 'Workout',
      start: active.start,
      end: Date.now(),
      sets: active.sets
    });

    state.a = null;
    if (!saveLocalChanges()) {
      state.a = active;
      if (hasSets) state.s.pop();
      return;
    }
    stopRestTimer();
    triggerHaptic([150, 100, 250]);
    renderApp();
    showToast(hasSets ? 'Workout saved.' : 'Workout ended.');
  },

  setDayOverride(val) {
    const state = getState();
    const todayStr = getTodayDate();
    const index = Number(val);
    if (state.a || (val !== 'auto' && !(index === -1 || WORKOUT_SPLITS[index]))) return;
    state.ov = val === 'auto' ? null : { d: todayStr, i: index };
    state.x = null; // reset daily mods on schedule switch
    saveState();
    renderApp();
  },

  skipExercise(id) {
    const mods = getDailyMods();
    mods.rm.push(id);
    saveState();
    renderApp();
    showToast('Exercise skipped for today.');
  },

  forceExercise(id) {
    const mods = getDailyMods();
    mods.fo.push(id);
    saveState();
    renderApp();
  },

  addExerciseToToday(id) {
    if (!id || !Object.hasOwn(getAllExercises(), id)) return;
    const mods = getDailyMods();
    mods.add.push(id);
    mods.rm = mods.rm.filter(x => x !== id);
    saveState();
    renderApp();
    showToast('Exercise added to today’s workout.');
  },

  logSet(exId) {
    const state = getState();
    if (!state.a) return;

    const wInput = $('w_' + exId);
    const rInput = $('r_' + exId);
    if (!wInput || !rInput) return;

    const wVal = parseWeightInput(wInput.value, state.wu, true);
    const rVal = Number(rInput.value);

    if (wVal == null || !Number.isInteger(rVal) || rVal <= 0) {
      return showToast('Please enter valid weight and reps.');
    }

    state.a.sets.push({ ex: exId, w: wVal, r: rVal });
    if (!saveLocalChanges()) { state.a.sets.pop(); return; }
    wInput.defaultValue = wInput.value;
    rInput.defaultValue = rInput.value;
    triggerHaptic([80]);

    // Kick off rest timer
    const restSecs = state.restTimerDuration || 90;
    startRestTimer(
      restSecs,
      (remaining) => {
        const displayEl = $('restTimerDisplay');
        if (displayEl) displayEl.textContent = formatTime(remaining);
      },
      () => document.querySelector('.rest-timer-bar')?.remove()
    );

    renderApp();
    showToast(`Set logged: ${wVal === 0 ? 'Bodyweight' : `${formatWeight(wVal, state.wu)} ${state.wu}`} × ${rVal} reps`);
  },

  deleteSet(exId, setIdx) {
    const state = getState();
    if (!state.a) return;
    let matchCount = 0;
    const previous = state.a.sets;
    state.a.sets = state.a.sets.filter(s => {
      if (s.ex === exId) {
        if (matchCount === setIdx) {
          matchCount++;
          return false;
        }
        matchCount++;
      }
      return true;
    });
    if (!saveLocalChanges()) { state.a.sets = previous; return; }
    renderApp();
    showToast('Set removed.');
  },

  adjustRest(delta) {
    adjustRestTimer(delta);
    const displayEl = $('restTimerDisplay');
    if (displayEl) displayEl.textContent = formatTime(getRestTimeRemaining());
  },

  toggleRestPause() {
    const isPaused = togglePauseRestTimer();
    const btn = $('restPauseBtn');
    if (btn) {
      btn.innerHTML = isPaused ? ICONS.play : ICONS.pause;
      btn.setAttribute('aria-label', isPaused ? 'Resume rest timer' : 'Pause rest timer');
    }
  },

  dismissRest() {
    stopRestTimer();
    renderApp();
  },

  saveMeasurements() {
    const state = getState();
    const unit = state.u;
    const values = {};
    let hasError = false;

    MEASUREMENT_KEYS.forEach(k => {
      const input = $('bm_' + k);
      const parsedCm = input ? parseLengthInput(input.value, unit) : null;
      if (!parsedCm) hasError = true;
      values[k] = parsedCm;
    });

    if (hasError) {
      return showToast('Please enter all measurements before saving.');
    }

    const today = getTodayDate();
    if (state.pr && Date.parse(today) - Date.parse(state.pr.d) >= 28 * 86400000) {
      state.c = {
        pred: state.pr.e,
        act: values,
        wp: state.pr.wt,
        wa: getLatestWeight(),
        d: state.pr.d
      };
    }

    state.m = state.m.filter(entry => entry.d !== today);
    state.m.push({ d: today, v: values });
    state.m.sort((a, b) => a.d.localeCompare(b.d));
    updateProjection({ renewDate: true });
    if (!saveLocalChanges()) return;
    showToast('Measurements saved! Target plans and projections updated.');
    IronLog.setTab('progress');
  },

  toggleMusclePriority(muscle) {
    const state = getState();
    const pri = state.p.pri || (state.p.pri = []);
    const idx = pri.indexOf(muscle);
    if (idx < 0) {
      pri.push(muscle);
      showToast(`${muscle} marked as priority focus (+1 set).`);
    } else {
      pri.splice(idx, 1);
      showToast(`${muscle} removed from priority.`);
    }
    updateProjection();
    saveState();
    renderApp();
  },

  showMeasureGuide() {
    const guideItems = [
      ['Chest', 'Wrap tape under armpits and across fullest part of chest. Keep arms relaxed at sides after normal exhale.'],
      ['Shoulders', 'Tape around widest point of shoulders over deltoids, feet together and arms relaxed.'],
      ['Bicep', 'Arm hanging relaxed at side. Measure midway between shoulder tip and elbow joint.'],
      ['Waist', 'Measure at navel level or narrowest point. Relax abs and breathe out normally without sucking in.'],
      ['Hips', 'Feet together. Wrap tape around fullest part of hips and glutes, parallel to floor.'],
      ['Thigh', 'Weight distributed evenly on both feet. Measure upper thigh right below gluteal crease.'],
      ['Calf', 'Weight on both feet. Measure around fullest circumference of calf.']
    ];

    const content = `
      <h2>How to Measure Accurately</h2>
      <p class="mu">Use a soft flexible tape measure. Take measurements in the morning before eating or training, with muscles relaxed (unflexed). Keep tape snug but not indenting skin.</p>
      <div style="margin:14px 0">
        ${guideItems.map(g => `<p><b>${g[0]}</b><br><span class="mu-sm">${g[1]}</span></p>`).join('')}
      </div>
      <button class="w" onclick="IronLog.closeModal()">Close</button>
    `;
    openModal(content);
  },

  showExerciseGuide(exId) {
    const ex = getAllExercises()[exId];
    if (!ex) return;
    const state = getState();
    const repRange = state.p?.g === 'f' ? '8–15' : '6–12';

    const content = `
      <h2>${escapeMarkup(ex.name)}</h2>
      <div class="r" style="margin:8px 0">
        <span class="t t-ac">Primary: ${ex.primary}</span>
        ${ex.secondary.length ? `<span class="t">Secondary: ${ex.secondary.join(', ')}</span>` : ''}
      </div>

      <h3 style="margin-top:14px">Execution Steps</h3>
      <ol style="padding-left:20px;line-height:1.6">
        ${ex.steps.map(s => `<li>${escapeMarkup(s)}</li>`).join('')}
      </ol>

      <h3 style="margin-top:14px;color:var(--rd)">Common Mistakes to Avoid</h3>
      <p class="mu" style="color:var(--rd)">${escapeMarkup(ex.mistakes)}</p>

      <div class="mu-sm" style="margin-top:12px;padding:10px;background:var(--bg);border-radius:6px">
        <b>Target Reps:</b> ${repRange} controlled repetitions. Pick a weight where the last 1–2 reps are challenging while maintaining clean form.
      </div>

      <button class="w" style="margin-top:16px" onclick="IronLog.closeModal()">Got it</button>
    `;
    openModal(content);
  },

  showAddCustomExerciseModal() {
    const content = `
      <h2>Add Custom Exercise</h2>
      <label for="ce_name">Exercise Name</label>
      <input id="ce_name" placeholder="e.g. Incline Cable Flye">

      <label for="ce_primary">Primary Muscle Target</label>
      <select id="ce_primary">
        ${MUSCLE_GROUPS.map(m => `<option value="${m}">${m}</option>`).join('')}
      </select>

      <label for="ce_factor">Starting Weight Scaling Factor</label>
      <input id="ce_factor" type="number" step="0.05" value="0.3" placeholder="0.3">
      <div class="mu-sm">Fraction of bodyweight used for initial weight suggestion (e.g. 0.3 = 30% of bodyweight).</div>

      <label for="ce_steps">Form Steps (separated by semicolon)</label>
      <textarea id="ce_steps" rows="3" placeholder="Step 1; Step 2; Step 3"></textarea>

      <label for="ce_mistakes">Common Mistakes</label>
      <input id="ce_mistakes" placeholder="e.g. Swinging torso, cutting depth">

      <button class="w" style="margin-top:16px" onclick="IronLog.saveCustomExercise()">
        Save Exercise
      </button>
    `;
    openModal(content);
  },

  saveCustomExercise() {
    const name = $('ce_name').value.trim();
    const primary = $('ce_primary').value;
    const factor = Number($('ce_factor').value);
    const stepsRaw = $('ce_steps').value.trim();
    const mistakes = $('ce_mistakes').value.trim() || 'Rushing the reps.';

    if (!name) return showToast('Please enter an exercise name.');
    if (!Number.isFinite(factor) || factor < 0 || factor > 5) return showToast('Enter a starting weight multiplier between 0 and 5.');

    const steps = stepsRaw ? stepsRaw.split(';').map(s => s.trim()).filter(Boolean) : ['Perform reps under full control.'];
    const exId = 'custom_' + crypto.randomUUID().replaceAll('-', '_');

    const state = getState();
    if (!state.customExercises) state.customExercises = {};
    state.customExercises[exId] = {
      name,
      primary,
      secondary: [],
      weightFactor: factor,
      steps,
      mistakes
    };

    if (!saveLocalChanges()) return;
    closeModal();
    showToast(`"${name}" added to exercise library.`);
    renderApp();
  },

  rotateBodyView() {
    const container = $('bodyFigureContainer');
    if (!container) return;
    bodyView = bodyView === 'f' ? 'b' : 'f';
    container.innerHTML = renderBodySvg();
    $('rotateBodyButton').textContent = bodyView === 'f' ? 'Show back' : 'Show front';
    $('bodyViewLabel').textContent = bodyView === 'f' ? 'Front view' : 'Back view';
  },

  onBodyPointerDown(e) {
    bodyPointerX = e.clientX;
  },

  onBodyPointerUp(e) {
    if (Math.abs(e.clientX - bodyPointerX) > 30) {
      IronLog.rotateBodyView();
    }
  },

  onSearchExercise(query) {
    exerciseSearchQuery = query;
    $('exerciseResults').innerHTML = renderExerciseResults();
  },

  setExerciseFilter(muscle) {
    exerciseFilterMuscle = muscle;
    for (const button of document.querySelectorAll('.exercise-filters button')) {
      button.classList.toggle('g', button.dataset.muscle !== muscle);
      button.setAttribute('aria-pressed', String(button.dataset.muscle === muscle));
    }
    $('exerciseResults').innerHTML = renderExerciseResults();
  },

  exportBackup() {
    exportStateJson();
    showToast('Backup downloaded.');
  },

  triggerImport() {
    $('importFileInput').click();
  },

  handleFileImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (!confirm('Restore this backup and replace the training log on this device?')) {
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const res = importStateJson(e.target.result);
      if (res.success) {
        stopRestTimer();
        showToast('Backup restored.');
        applyTheme();
        renderApp();
      } else {
        showToast(`Import failed: ${res.error}`);
      }
    };
    reader.onerror = () => showToast('This file could not be read.');
    reader.readAsText(file);
    event.target.value = '';
  },

  exportCsv() {
    const success = exportWorkoutsCsv(getAllExercises());
    if (success) {
      showToast('Workout history exported to CSV.');
    } else {
      showToast('No workouts to export yet.');
    }
  },

  currentAuthTab: 'signin',

  openAuthModal(initialTab = 'signin') {
    if (!supportsCloudAuth()) return;
    if ($('landingAuth')) {
      IronLog.switchAuthTab(initialTab);
      closeModal();
      $('auth_email')?.focus();
      return;
    }
    const { user, lastSynced } = getSyncStatus();
    if (user) {
      openModal(`
        <h2>Cloud backup</h2>
        <p class="mu">${escapeMarkup(user.email)}</p>
        <p data-sync-description>${syncPresentation().description}</p>
        ${lastSynced ? `<p class="mu-sm">Last sync ${lastSynced.toLocaleTimeString()}</p>` : ''}
        <div class="data-actions">
          <button class="g" onclick="IronLog.handleManualSync()">Sync now</button>
          <button class="g" onclick="IronLog.handleSignOut()">Sign out</button>
          <button class="g" onclick="IronLog.closeModal()">Close</button>
        </div>
      `);
      return;
    }
    IronLog.currentAuthTab = initialTab;
    openModal(`<h2>Cloud backup</h2><p class="mu">Sign in to access your training across devices.</p>
      <div class="auth-card">${renderAuthFields()}</div>
      <button class="g w" style="margin-top:12px" onclick="IronLog.closeModal()">Continue on this device</button>`);
  },

  enterAsGuest() {
    sessionStorage.setItem('il_guest_pass', 'true');
    renderApp();
  },

  switchAuthTab(tab) {
    if ($('auth_submit_btn')?.disabled) return;
    IronLog.currentAuthTab = tab;
    const signingUp = tab === 'signup';
    for (const [id, active] of [['tab_signin', !signingUp], ['tab_signup', signingUp]]) {
      $(id)?.classList.toggle('active', active);
      $(id)?.setAttribute('aria-pressed', String(active));
    }
    $('auth_password')?.setAttribute('autocomplete', `section-ironlog-auth ${signingUp ? 'new-password' : 'current-password'}`);
    if ($('auth_submit_btn')) $('auth_submit_btn').textContent = signingUp ? 'Create account' : 'Sign in';
    if ($('forgotButton')) $('forgotButton').hidden = signingUp;
    IronLog.clearAuthError();
  },

  clearAuthError() {
    if ($('auth_error')) $('auth_error').hidden = true;
    $('auth_email')?.removeAttribute('aria-invalid');
    $('auth_password')?.removeAttribute('aria-invalid');
  },

  async submitAuth() {
    const emailField = $('auth_email');
    const passwordField = $('auth_password');
    const errorBox = $('auth_error');
    const button = $('auth_submit_btn');
    if (!button || button.disabled) return;
    IronLog.clearAuthError();
    if (!emailField.validity.valid) {
      showFormError(errorBox, 'Enter a valid email address.', emailField);
      return;
    }
    const email = emailField.value.trim();
    const password = passwordField.value;
    const signingUp = IronLog.currentAuthTab === 'signup';
    if (!password || (signingUp && password.length < 6)) {
      showFormError(errorBox, signingUp ? 'Use at least 6 characters for your password.' : 'Enter your password.', passwordField);
      return;
    }
    button.disabled = true;
    errorBox.hidden = true;
    button.textContent = signingUp ? 'Creating account…' : 'Signing in…';
    try {
      await connectSync();
      const result = signingUp ? await signUpWithEmail(email, password) : await signInWithEmail(email, password);
      if (result.session) {
        closeModal();
        showToast('Signed in.');
      } else {
        showToast('Check your email for a link to confirm your account.');
        closeModal();
      }
    } catch (err) {
      showFormError(errorBox, authErrorMessage(err));
    } finally {
      button.disabled = false;
      button.textContent = signingUp ? 'Create account' : 'Sign in';
    }
  },

  // ── Forgot / Reset Password ─────────────────────────────────────────────

  handleForgotPassword() {
    const content = `
      <h2>Reset Password</h2>
      <p class="mu-sm" style="margin-bottom:16px">
        Enter your email address and we'll send you a link to reset your password.
      </p>
      <p id="fp_error" class="form-error" role="alert" hidden></p>
      <div id="fp_success" style="display:none;color:#4caf50;font-size:13px;margin-bottom:10px;padding:10px 12px;background:rgba(76,175,80,0.1);border-radius:6px;line-height:1.5"></div>
      <form name="ironlog-password-reset" novalidate onsubmit="event.preventDefault(); IronLog.submitForgotPassword()">
        <label for="fp_email">Email address</label>
        <input id="fp_email" name="email" type="email" placeholder="you@example.com" autocomplete="section-ironlog-reset email"
               autocapitalize="none" spellcheck="false" aria-describedby="fp_error" required>
        <button id="fp_btn" class="w" style="margin-top:14px" type="submit">Send reset link</button>
      </form>
      <button class="g" style="width:100%;margin-top:8px" onclick="IronLog.openAuthModal('signin')">
        ← Back to Sign In
      </button>
    `;
    openModal(content);
  },

  async submitForgotPassword() {
    const emailField = $('fp_email');
    const errBox = $('fp_error');
    const successBox = $('fp_success');
    const btn = $('fp_btn');

    if (!btn || btn.disabled) return;
    if (!emailField.validity.valid) {
      showFormError(errBox, 'Enter a valid email address.', emailField);
      return;
    }

    try {
      btn.disabled = true;
      btn.textContent = 'Sending…';
      errBox.hidden = true;
      emailField.removeAttribute('aria-invalid');
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('il_awaiting_password_reset', 'true');
      }
      await resetPasswordForEmail(emailField.value.trim());
      if (successBox) {
        successBox.textContent = 'Check your email for a password reset link. It may be in your spam folder.';
        successBox.style.display = 'block';
      }
      if (btn) { btn.style.display = 'none'; }
    } catch (err) {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('il_awaiting_password_reset');
      }
      showFormError(errBox, authErrorMessage(err));
    } finally {
      if (btn && btn.style.display !== 'none') { btn.disabled = false; btn.textContent = 'Send Reset Link'; }
    }
  },

  showPasswordResetForm() {
    const content = `
      <h2>🔑 Set New Password</h2>
      <p class="mu-sm" style="margin-bottom:16px">Choose a strong new password for your IronLog account.</p>
      <div id="pr_error" style="display:none;color:var(--rd);font-size:13px;margin-bottom:10px;padding:8px;background:rgba(239,68,68,0.1);border-radius:6px"></div>
      <form onsubmit="event.preventDefault(); IronLog.submitNewPassword()">
      <label for="pr_password">New password</label>
      <input id="pr_password" type="password" placeholder="At least 6 characters" autocomplete="new-password" minlength="6" required>
      <label for="pr_confirm" style="margin-top:10px">Confirm new password</label>
      <input id="pr_confirm" type="password" placeholder="Repeat your new password" autocomplete="new-password" minlength="6" required>
      <button id="pr_btn" class="w" style="margin-top:16px" type="submit">Update password</button>
      </form>
    `;
    openModal(content);
  },

  async submitNewPassword() {
    const password = $('pr_password')?.value || '';
    const confirm = $('pr_confirm')?.value || '';
    const errBox = $('pr_error');
    const btn = $('pr_btn');

    if (btn?.disabled) return;
    if (!password || password.length < 6) {
      if (errBox) { errBox.textContent = 'Password must be at least 6 characters.'; errBox.style.display = 'block'; }
      return;
    }
    if (password !== confirm) {
      if (errBox) { errBox.textContent = 'Passwords do not match.'; errBox.style.display = 'block'; }
      return;
    }

    try {
      if (btn) { btn.disabled = true; btn.textContent = 'Updating...'; }
      if (errBox) errBox.style.display = 'none';
      await updatePassword(password);
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('il_awaiting_password_reset');
      }
      showToast('Password updated. You’re signed in.');
      closeModal();
      await connectSync();
    } catch (err) {
      if (errBox) { errBox.textContent = authErrorMessage(err); errBox.style.display = 'block'; }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Update Password'; }
    }
  },

  async handleGoogleSignIn() {
    const button = $('googleButton');
    if (button?.disabled) return;
    if (button) button.disabled = true;
    IronLog.clearAuthError();
    try {
      await signInWithGoogle();
    } catch (err) {
      const message = authErrorMessage(err);
      const errorBox = $('auth_error');
      if (errorBox) {
        showFormError(errorBox, message);
      } else {
        showToast(message);
      }
      if (button) button.disabled = false;
    }
  },

  async handleSignOut() {
    try {
      await signOutUser();
      disconnectSync();
      sessionStorage.removeItem('il_guest_pass');
      stopRestTimer();
      refreshChatForAccount();
      closeModal();
      applyTheme();
      renderApp();
      showToast('Signed out on this device.');
    } catch (err) {
      showToast(authErrorMessage(err));
    }
  },

  async handleManualSync() {
    closeModal();
    const ok = await pullFromCloud();
    showToast(ok ? 'Cloud backup is up to date.' : 'Cloud backup is unavailable. Your training log is on this device.');
  },

  showToast(msg) {
    showToast(msg);
  },

  openModal(htmlContent) {
    openModal(htmlContent);
  },

  closeModal() {
    closeModal();
  }
};

// Initialize when DOM ready
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initApp();
    });
  } else {
    initApp();
  }

  // Register service worker for offline PWA
  if ('serviceWorker' in navigator && supportsCloudAuth()) {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('ServiceWorker registration error:', err);
    });
  }
}

