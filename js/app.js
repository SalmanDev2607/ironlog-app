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
  getLatestExerciseSets,
  getExerciseProgress,
  calculateBarbellLoad,
  getLatestMeasurements
} from './exercises.js';
import { EXERCISE_VIDEOS, isExerciseVideoId, parseExerciseVideoUrl } from './exercise-videos.js';
import {
  DEFAULT_PLAN, PLAN_EQUIPMENT, PLAN_FOCUSES, PLAN_GOALS, PLAN_MINUTES,
  cleanPlanTargets, describePlanProgression, getPlanExerciseOptions, getPlanFocus, getPlanGoal, getPlanStyles,
  getPersonalizedWeek, getScheduledRoutineId, getTrainingSchedule, normalizePlan
} from './planner.js';

import {
  loadState,
  reloadCurrentState,
  saveState,
  getState,
  getTodayDate,
  getWorkoutMods,
  getLatestWeight,
  getLocalAccount,
  getStorageError,
  isCurrentStorage,
  workoutKey,
  compareWorkouts,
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
  resumeSavedRestTimer,
  getRestTimerSnapshot,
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

import { cloud } from './firebase.js';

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
let setDraft;
let bodyView = 'f'; // 'f' for front, 'b' for back
let bodyPointerX = 0;
let exerciseSearchQuery = '';
let exerciseFilterMuscle = 'all';
let historyDay = '';
let historyLimit = 8;
let historyMonth = getTodayDate().slice(0, 7);
let routineDraft = null;
let pendingSignOut = null;

// Initialize App
export async function initApp() {
  loadState();
  applyTheme();
  restoreWorkoutRest();

  renderApp();
  $('static-landing')?.setAttribute('hidden', '');
  mountChatWidget();
  setupTimerInterval();
  let localOwner = getLocalAccount();
  initSync(() => {
    const nextOwner = getLocalAccount();
    if (nextOwner !== localOwner) {
      localOwner = nextOwner;
      setDraft = null;
      stopRestTimer();
      refreshChatForAccount();
      restoreWorkoutRest();
      applyTheme();
      renderApp();
    } else if (!document.activeElement?.matches('#app input, #app select, #app textarea')) {
      applyTheme();
      renderApp();
    }
  });
  onSyncStatusChange(updateSyncIndicators);
  window.addEventListener('storage', event => {
    if (!isCurrentStorage(event.key) || !event.newValue ||
        document.activeElement?.matches('#app input, #app select, #app textarea, #mb input, #mb select, #mb textarea')) return;
    try { reloadCurrentState(); } catch { return; }
    restoreWorkoutRest();
    applyTheme();
    renderApp();
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  if (!cloud.supportsCloudAuth()) return;
  const recovery = await cloud.handleRecoveryRedirect();
  if (recovery.error) {
    if (!$('auth_error')) await IronLog.openAuthModal();
    if ($('auth_error')) showFormError($('auth_error'), recovery.error);
    else showToast(recovery.error);
  } else if (recovery.isRecovery || await cloud.hasPendingRecovery()) {
    IronLog.showPasswordResetForm();
    return;
  }
  if (cloud.hasSavedAuthSession() || cloud.getClient()) connectSync();
}

function escapeMarkup(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, ch => entities[ch]);
}

function saveLocalChanges(options) {
  if (saveState(options)) return true;
  showToast(getStorageError() || 'This device could not save your changes.');
  return false;
}

function updateRestDisplay(remaining) {
  const display = $('restTimerDisplay');
  if (display) display.textContent = formatTime(remaining);
}

function finishRestCountdown() {
  saveRestCountdown();
  if (!isRestTimerRunning()) document.querySelector('.rest-timer-bar')?.remove();
}

function saveRestCountdown() {
  const active = getState().a;
  if (!active) return;
  const previous = active.rest;
  const snapshot = getRestTimerSnapshot();
  if (snapshot) active.rest = snapshot;
  else if (active.rest) delete active.rest;
  else return;
  if (!saveLocalChanges({ deviceOnly: true })) {
    active.rest = previous;
    resumeSavedRestTimer(previous, updateRestDisplay, finishRestCountdown);
  }
}

function restoreWorkoutRest() {
  const saved = getState().a?.rest || null;
  const live = getRestTimerSnapshot();
  if (saved?.deadline === live?.deadline && saved?.pausedSeconds === live?.pausedSeconds) return;
  if (!resumeSavedRestTimer(saved, updateRestDisplay, finishRestCountdown)) saveRestCountdown();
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
  const themeButton = $('toggleThemeButton');
  if (themeButton) themeButton.innerHTML = root.dataset.theme === 'dark' ? ICONS.sun : ICONS.moon;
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
  mb.scrollTop = 0;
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
  const controls = [...modal.querySelectorAll('button, a[href], input, select, textarea, summary, iframe')]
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
  if (state.a?.exerciseIds) return [state.a.n || 'Workout', state.a.exerciseIds, state.a.planDay];
  const scheduled = getTrainingSchedule(state, new Date(state.a?.start || Date.now()));
  return scheduled || (state.a ? [state.a.n || 'Workout', []] : null);
}

/**
 * Daily exercise modifications list
 */
function getDailyMods() {
  const state = getState();
  return getWorkoutMods(state, state.a, new Date(state.a?.start || Date.now()));
}

function saveWorkoutMods(mods) {
  const state = getState();
  const owner = state.a || state;
  const previous = owner.x;
  owner.x = mods;
  if (saveLocalChanges({ deviceOnly: true })) return true;
  owner.x = previous;
  return false;
}

function getWorkoutExerciseIds(workout) {
  const state = getState();
  const mods = getDailyMods();
  const base = [...(workout?.[1] || [])];
  if (!state.a?.exerciseIds && state.p.g === 'f' && workout?.[0] === 'Legs A') base.push('ht');
  const logged = new Set(state.a?.sets.map(set => set.ex));
  return [...new Set([...base, ...mods.add, ...logged])].filter(id => !mods.rm.includes(id) || logged.has(id));
}

function setLabel(set, unit) {
  const value = +(unit === 'lbs' ? set.w * 2.20462 : set.w).toFixed(2);
  const weight = set.w === 0 ? 'Bodyweight' : `${value} ${unit}`;
  return `${weight} × ${set.r}`;
}

function createLocalId(prefix) {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${random}`;
}

/**
 * Helper to get combined exercises dict (default + custom)
 */
function getAllExercises() {
  const state = getState();
  return { ...DEFAULT_EXERCISES, ...(state.customExercises || {}) };
}

function renderExerciseVideoGuide(exercise, id, isCustom) {
  const videos = isCustom
    ? (exercise.videoId ? [{ id: exercise.videoId }] : [])
    : (EXERCISE_VIDEOS[id] || []);
  if (!videos.length && !isCustom) return '';

  const canEmbed = ['http:', 'https:'].includes(window.location.protocol);
  return `
    <section class="exercise-video-guide" aria-label="Video instructions">
      <div class="r exercise-video-heading">
        <h3>Video instructions</h3>
        ${isCustom ? `<button type="button" class="g sm" onclick="IronLog.showExerciseVideoEditor(this.dataset.exerciseId)"
          data-exercise-id="${escapeMarkup(id)}">${videos.length ? 'Edit video' : 'Add video'}</button>` : ''}
      </div>
      ${videos.map(video => `
        <div class="exercise-video">
          ${video.label || video.creator ? `<div class="exercise-video-credit">
            ${video.label ? `<b>${escapeMarkup(video.label)}</b>` : ''}
            ${video.creator ? `<span class="mu-sm">${escapeMarkup(video.creator)}</span>` : ''}
          </div>` : ''}
          <div class="r exercise-video-actions">
            ${canEmbed ? `<button type="button" class="sm" data-video-id="${video.id}"
              data-video-title="${escapeMarkup(video.label ? `${exercise.name} (${video.label})` : exercise.name)}"
              ${video.label ? `aria-label="Play video for ${escapeMarkup(video.label)}"` : ''}
              onclick="IronLog.playExerciseVideo(this)">Play video</button>` : ''}
            <a href="https://www.youtube.com/watch?v=${video.id}" target="_blank" rel="noopener noreferrer"
              ${video.label ? `aria-label="Watch on YouTube for ${escapeMarkup(video.label)}"` : ''}>Watch on YouTube</a>
          </div>
        </div>`).join('')}
      <p class="mu-sm exercise-video-status" role="status">${videos.length && !navigator.onLine ? 'Connect to the internet to watch.' : ''}</p>
    </section>`;
}

/**
 * Renders Top Header
 */
function renderHeader({ setup = false } = {}) {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const status = syncPresentation();

  return `
    <header class="app-header">
      <div class="app-brand">
        <img src="./icons/icon.svg" alt="" class="app-logo">
        <div>
          <h1>IronLog</h1>
          <div class="mu-sm">${getFormattedHeaderDate()}</div>
        </div>
      </div>
      <div class="app-actions">
        <button ${cloud.supportsCloudAuth() ? '' : 'hidden'} class="sync-pill" data-sync-button onclick="IronLog.openAuthModal()" title="${status.description}">
          <span class="sync-dot ${status.dot}"></span>
          <span>${status.label}</span>
        </button>
        ${setup ? '' : `<button class="icon-btn" onclick="IronLog.toggleChat()" title="Training assistant" aria-label="Training assistant">
          ${ICONS.bot}
        </button>`}
        <button id="toggleThemeButton" class="icon-btn" onclick="IronLog.toggleTheme()" title="Toggle theme" aria-label="Toggle theme">
          ${isDark ? ICONS.sun : ICONS.moon}
        </button>
        ${setup ? '' : `<button class="icon-btn" onclick="IronLog.setTab('settings')" title="Settings" aria-label="Settings">
          ${ICONS.settings}
        </button>`}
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
function renderQuickWeightWidget(allowEarlierDate = false) {
  const state = getState();
  const currentKg = getLatestWeight();
  const unit = state.wu;
  const displayVal = formatWeight(currentKg, unit);
  const today = getTodayDate();
  const todayEntry = state.w.find(entry => entry.d === today);

  return `
    <div class="c">
      <div class="r sb">
        <div>
          <b>${allowEarlierDate ? 'Log body weight' : 'Today’s weight'} (${unit})</b>
          <div class="mu-sm">${state.w.length ? `Last logged ${displayVal} ${unit}` : 'No weight logged yet'}</div>
        </div>
      </div>
      <form class="weight-entry-form" autocomplete="off" onsubmit="event.preventDefault(); IronLog.saveQuickWeight()">
        ${allowEarlierDate ? `<div><label for="weightEntryDate">Date</label>
          <input id="weightEntryDate" type="date" min="1900-01-01" max="${today}" value="${today}" required
                 onchange="IronLog.fillWeightForDate(this.value)"></div>` : ''}
        <div class="r">
        <input id="quickWeightInput" aria-label="Body weight in ${unit}" type="number" min="0.01" step="any" inputmode="decimal" required
               placeholder="${todayEntry ? '' : 'Enter weight'}" value="${todayEntry ? weightInputValue(todayEntry.w, unit) : ''}" style="flex:1">
        <button type="submit">Save</button>
        </div>
      </form>
    </div>
  `;
}

function weightInputValue(kg, unit) {
  return +(unit === 'lbs' ? kg * 2.20462 : kg).toFixed(2);
}

function lengthInputValue(cm, unit) {
  if (cm == null) return '';
  return unit === 'in' ? (cm / 2.54).toFixed(2) : cm;
}

/**
 * VIEW: Authentication Landing (Initial Website Open)
 */
function renderAuthFields() {
  const signingUp = IronLog.currentAuthTab === 'signup';
  return `
    <p id="auth_error" class="form-error" role="alert" hidden></p>
    ${!getState().p && !getLocalAccount() ? '<button type="button" id="authGuest" class="g w" hidden onclick="IronLog.enterAsGuest()">Continue on this device</button>' : ''}
    <button type="button" id="googleButton" class="btn-google" onclick="IronLog.handleGoogleSignIn()">
      ${ICONS.google}<span>Continue with Google</span>
    </button>
    <div class="auth-divider">or use email</div>
    <div class="auth-tabs">
      <button type="button" id="tab_signin" class="auth-tab ${!signingUp ? 'active' : ''}" aria-pressed="${!signingUp}" onclick="IronLog.switchAuthTab('signin')">Sign in</button>
      <button type="button" id="tab_signup" class="auth-tab ${signingUp ? 'active' : ''}" aria-pressed="${signingUp}" onclick="IronLog.switchAuthTab('signup')">Create account</button>
    </div>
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
  `;
}

function showFormError(box, message, field) {
  box.textContent = message;
  box.hidden = false;
  if (box.id === 'auth_error' && $('authGuest')) $('authGuest').hidden = Boolean(field);
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }
}

function renderAuthLandingView() {
  const onlineApp = cloud.supportsCloudAuth();
  return `
    <section class="welcome">
      <header class="welcome-header">
        <div class="welcome-brand"><img src="./icons/icon.svg" alt="" width="38" height="38"><span>IronLog</span></div>
        ${onlineApp ? '<button type="button" class="g" onclick="IronLog.openAuthModal()">Sign in</button>' : ''}
      </header>
      <section class="welcome-hero">
        <img class="welcome-photo" src="./assets/barbell-hero.jpg" alt="" width="880" height="587" fetchpriority="high">
        <div class="welcome-hero-content">
          <h1>Plan your training.<br>Log every set.</h1>
          <p>Find a workout that fits and see how to do each exercise.</p>
          <button onclick="IronLog.enterAsGuest()">Get started</button>
          <p class="welcome-device-note">Your training saves on this device. An account is optional.</p>
        </div>
      </section>
      ${onlineApp ? '<footer class="welcome-footer"><a class="welcome-privacy" href="./privacy.html">Privacy policy</a></footer>' : ''}
    </section>
  `;
}

/**
 * VIEW: Onboarding / Profile Setup
 */
function renderOnboardingView() {
  return `
    ${renderHeader({ setup: true })}
    <section class="onboarding-card" aria-labelledby="onboardingTitle">
      <h2 id="onboardingTitle" tabindex="-1">How do you want to train?</h2>
      <section class="c first-gym-entry">
        <div><h3>New to the gym?</h3><p class="mu">Learn three gym machines and log your first set.</p></div>
        <button onclick="IronLog.openFirstGymWorkout()">First gym workout</button>
      </section>
      <div class="plan-paths onboarding-paths">
        <section><h3>Get help planning</h3><p class="mu">Preview a week of workouts that fits your goal, equipment, and time.</p>
          <button class="w" onclick="IronLog.openPlanSettings()">Get a workout plan</button></section>
        <section><h3>Choose your own workout</h3><p class="mu">Pick a ready-made workout or add exercises as you go.</p>
          <button class="g w" onclick="IronLog.useOwnPlan()">Use my own plan</button></section>
      </div>
    </section>
  `;
}

const PLAN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PLAN_WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const INITIAL_PROFILE = { g: 'o', a: null, h: null, w: null, o: 'gain', l: 'b', pri: [] };
const FIRST_GYM_EXERCISES = ['le', 'cmp', 'cr'];
const FIRST_GYM_TARGETS = Object.fromEntries(FIRST_GYM_EXERCISES.map(id =>
  [id, { sets: 1, min: 8, max: 10, rest: 90, bodyweight: false }]));
const FIRST_GYM_NAME = 'First gym workout';
const FIRST_GYM_PLAN = { targets: FIRST_GYM_TARGETS, minutes: 15, activity: 0 };

function renderPlanPreferences(plan) {
  return `
    <div class="gr plan-preferences">
      <div><label for="planEquipment">Equipment</label>
        <select id="planEquipment">${Object.entries(PLAN_EQUIPMENT).map(([id, name]) =>
          `<option value="${id}" ${plan.equipment === id ? 'selected' : ''}>${name}</option>`).join('')}</select></div>
      <div><label for="planMinutes">Time per workout</label>
        <select id="planMinutes">${PLAN_MINUTES.map(minutes =>
          `<option value="${minutes}" ${plan.minutes === minutes ? 'selected' : ''}>${minutes} minutes</option>`).join('')}</select></div>
    </div>
    <fieldset class="plan-days">
      <legend>Training days</legend>
      <div class="plan-day-options">${PLAN_WEEK_ORDER.map(day => `
        <label><input type="checkbox" name="trainingDay" value="${day}" ${plan.days.includes(day) ? 'checked' : ''}>
          <span aria-hidden="true">${PLAN_WEEKDAYS[day].slice(0, 3)}</span><span class="plan-sr-only">${PLAN_WEEKDAYS[day]}</span>
        </label>`).join('')}</div>
    </fieldset>`;
}

function readPlanPreferences(form) {
  return normalizePlan({
    days: [...form.querySelectorAll('input[name="trainingDay"]:checked')].map(input => Number(input.value)),
    equipment: $('planEquipment').value,
    minutes: Number($('planMinutes').value),
    style: $('planStyle').value,
    favorites: [...form.querySelectorAll('input[name="favoriteExercise"]:checked')].map(input => input.value),
    avoid: [...form.querySelectorAll('input[name="avoidPlanExercise"]:checked')].map(input => input.value)
  });
}

function renderPlanSessions(week, expandedDays = []) {
  return week.map(day => `
    <details class="plan-session" data-plan-day="${day.day}" ${expandedDays.includes(day.day) ? 'open' : ''}>
      <summary><strong>${PLAN_WEEKDAYS[day.day]}</strong> · ${day.name.split(' · ')[0]}${day.ids.length ? ` · about ${day.minutes} min` : ''}</summary>
      ${day.ids.length ? `<ul>${day.ids.map(id => {
        const target = day.targets[id];
        return `<li>
          <div><b>${escapeMarkup(DEFAULT_EXERCISES[id].name)}</b>${target.next ? `<small class="plan-next">Based on your recent sets</small>` : ''}</div>
          <span>${target.sets} × ${formatRepRange(target)} reps · ${target.rest}s rest</span>
        </li>`;
      }).join('')}</ul>${day.activity ? `<p class="mu-sm">Optional activity · ${day.activity} min</p>` : ''}`
        : '<p class="mu-sm">No exercises match these preferences.</p>'}
    </details>`).join('');
}

function renderTrainingWeek(state) {
  if (state.plan?.source === 'own') {
    const scheduledDays = PLAN_WEEK_ORDER.filter(day => Object.hasOwn(state.routines, state.routineSchedule?.[day]));
    return scheduledDays.length ? `<details class="plan-week">
      <summary>My weekly schedule</summary>
      <ul>${scheduledDays.map(day => `<li><strong>${PLAN_WEEKDAYS[day]}</strong><span>${escapeMarkup(state.routines[state.routineSchedule[day]].name)}</span></li>`).join('')}</ul>
    </details>` : '<p class="mu-sm">Pick a saved routine for today or assign routines to repeat every week.</p>';
  }
  if (!state.plan) return '<p class="mu-sm">Preview a personalized IronLog plan or build your own weekly schedule.</p>';
  return `<details class="plan-week">
    <summary>Weekly plan · ${PLAN_GOALS[getPlanGoal(state.p)]}</summary>
    ${renderPlanSessions(getPersonalizedWeek(state))}
    <p class="mu-sm">Update your focus and exercise preferences in <strong>Personalize plan</strong>.</p>
  </details>`;
}

function formatRepRange(target) {
  return target.min === target.max ? String(target.min) : `${target.min}–${target.max}`;
}

function renderWorkoutPicker(state, hasWorkout, date) {
  const selected = state.ov?.d === date ? (state.ov.r || state.ov.i) : 'auto';
  const routines = Object.entries(state.routines).sort(([, a], [, b]) => a.name.localeCompare(b.name));
  const automaticLabel = state.plan?.source === 'own'
    ? (routines.length ? 'My weekly schedule' : 'Choose a workout')
    : state.plan ? 'My IronLog plan' : 'Usual weekly workout';
  return `
    <div class="workout-picker">
      <div>
        <label for="workoutPlan">${hasWorkout ? 'Change today’s workout' : 'Pick a workout'}</label>
        <select id="workoutPlan" onchange="IronLog.setDayOverride(this.value)">
          <option value="auto" ${selected === 'auto' ? 'selected' : ''}>${automaticLabel}</option>
          ${routines.length ? `<optgroup label="My routines">${routines.map(([id, routine]) => `
            <option value="${id}" ${selected === id ? 'selected' : ''}>${escapeMarkup(routine.name)}</option>`).join('')}</optgroup>` : ''}
          <optgroup label="Ready-made gym workouts">${WORKOUT_SPLITS.map(([name], index) => `
            <option value="${index}" ${selected === index ? 'selected' : ''}>${name}</option>`).join('')}</optgroup>
          <option value="-1" ${selected === -1 ? 'selected' : ''}>Rest Day</option>
        </select>
      </div>
      ${hasWorkout ? '' : '<button class="g" onclick="IronLog.checkinWorkout(true)">Start empty workout</button>'}
    </div>`;
}

/**
 * VIEW: Today's Workout
 */
function renderTodayView() {
  const state = getState();
  const allEx = getAllExercises();
  const todayWorkout = getTodayWorkout();
  const planned = todayWorkout?.[2];
  const todayStr = getTodayDate();
  const ownPlan = state.plan?.source === 'own';
  const explicitRest = state.ov?.d === todayStr && state.ov.i === -1;
  const chooseWorkout = ownPlan && !explicitRest && !todayWorkout;
  const noMatch = !ownPlan && state.plan?.days.includes(new Date().getDay()) && state.ov?.d !== todayStr;
  const mods = getDailyMods();
  const unit = state.wu;
  const firstGym = state.a?.starter === true;
  const offerPlanAfterStarter = ownPlan && state.s.at(-1)?.starter === true && !Object.keys(state.routines).length;

  let html = `${renderHeader()}<div class="today-grid${state.a ? ' today-active' : ''}${firstGym ? ' today-starter' : ''}">`;

  // Active workout or Check-in status
  if (state.a) {
    const elapsedSecs = Math.floor((Date.now() - state.a.start) / 1000);
    const workingSets = state.a.sets.filter(set => set.type !== 'warmup').length;
    html += `
      <section class="c workout-hero workout-active">
        <div class="r sb workout-hero-row">
          <div>
            <div class="workout-kicker">Workout in progress</div>
            <h2 tabindex="-1">${escapeMarkup(state.a.n || todayWorkout?.[0] || 'Workout')}</h2>
          </div>
          <button class="finish-workout" onclick="IronLog.checkoutWorkout()">
            Finish Workout
          </button>
        </div>
        <div class="workout-summary">
          <span><b id="activeTimer">${formatTime(elapsedSecs)}</b> elapsed</span>
          <span><b>${workingSets}</b> working ${workingSets === 1 ? 'set' : 'sets'} logged</span>
        </div>
      </section>
    `;
  } else {
    html += `
      <section class="c workout-hero">
        <div class="r sb workout-hero-row">
          <div>
            <div class="workout-kicker">Today’s plan</div>
            <h2>${todayWorkout ? escapeMarkup(todayWorkout[0]) : chooseWorkout ? 'Choose a workout' : noMatch ? 'No matching workout' : 'Rest Day'}</h2>
            ${planned?.minutes ? `<p class="mu-sm plan-session-time">About ${planned.minutes} min${planned.activity ? ' including optional activity' : ''}</p>` : ''}
          </div>
          ${todayWorkout ? `
            <div style="text-align:right">
              <button id="startWorkoutButton" onclick="IronLog.checkinWorkout()">${ICONS.play} Start workout</button>
            </div>
          ` : ''}
        </div>
        ${!todayWorkout ? `<p class="mu workout-empty-message">${chooseWorkout ? 'Pick a routine below or add your own exercises.' :
          noMatch ? 'Try a different workout today, or adjust your plan.' : 'Nothing is scheduled today. You can still log a workout.'}</p>` : ''}

        ${renderWorkoutPicker(state, Boolean(todayWorkout), todayStr)}
        ${!state.s.length ? '<button type="button" class="g first-gym-shortcut" onclick="IronLog.openFirstGymWorkout()">First gym workout</button>' : ''}
      </section>
    `;
  }

  if (todayWorkout) {
    html += '<div class="today-exercises">';
    const exerciseIds = getWorkoutExerciseIds(todayWorkout);
    const recentSets = getLatestExerciseSets(exerciseIds, state.s);
    const measurements = getLatestMeasurements(state);
    const customRoutine = state.a ? Boolean(state.a.routineId) : Boolean(getScheduledRoutineId(state));
    if (firstGym) {
      const skipped = FIRST_GYM_EXERCISES.filter(id => !exerciseIds.includes(id));
      html += `<div class="workout-first-set">
        ${exerciseIds.length ? `<strong>Do one set per machine.</strong> One rep is one complete movement. One set is a group of reps.
          Open <strong>Guide</strong> to see how each machine is used, or tap <strong>Skip</strong> if it’s unavailable.
          A rest timer starts when you log a set.` : '<strong>All machines skipped.</strong> Restore them to try again, or tap Finish Workout to end this session.'}
        ${skipped.length ? `<div class="starter-restore">
          <span>Skipped: ${skipped.map(id => allEx[id].name).join(', ')}</span>
          <button class="g" onclick="IronLog.restoreStarterMachines()">Restore skipped machines</button>
        </div>` : ''}
      </div>`;
    } else if (state.a && !state.a.sets.length && exerciseIds.length) html += `
      <p class="workout-first-set">Enter the weight and reps you completed, then tap <strong>Log set</strong>.</p>`;

    const readyExercises = [];
    const recoveringExercises = [];

    const recoveryByMuscle = new Map();
    const scoreByMuscle = new Map();
    exerciseIds.forEach(id => {
      const ex = allEx[id];
      if (!ex) return;
      if (!recoveryByMuscle.has(ex.primary)) recoveryByMuscle.set(ex.primary, getMuscleRecovery(ex.primary, state, allEx));
      if (!scoreByMuscle.has(ex.primary)) scoreByMuscle.set(ex.primary, getMuscleScore(ex.primary, state, measurements) ?? 1);
      const rec = recoveryByMuscle.get(ex.primary);
      if (rec.status === 'red' && !planned && !customRoutine && !mods.add.includes(id) &&
          !mods.fo.includes(id) && !state.a?.sets.some(set => set.ex === id)) {
        recoveringExercises.push(id);
      } else {
        readyExercises.push(id);
      }
    });

    // Prioritize lagging muscles
    if (!customRoutine && !planned) readyExercises.sort((a, b) => {
      const scoreA = scoreByMuscle.get(allEx[a].primary);
      const scoreB = scoreByMuscle.get(allEx[b].primary);
      return scoreA - scoreB;
    });

    // Render Ready Exercises
    readyExercises.forEach((id, index) => {
      const ex = allEx[id];
      const target = planned?.targets[id];
      const targetSetsCount = target?.sets ?? getTargetSets(ex.primary, state, measurements);
      const loggedSets = state.a ? state.a.sets.filter(s => s.ex === id) : [];
      const workingSets = loggedSets.filter(set => set.type !== 'warmup');
      const previous = recentSets.get(id);
      const previousSet = previous?.sets[Math.min(workingSets.length, previous.sets.length - 1)];
      const score = getMuscleScore(ex.primary, state, measurements);
      const isPriority = (state.p.pri || []).includes(ex.primary);
      const repRange = target ? formatRepRange(target) : (state.p.g === 'f' ? '8–15' : '6–12');

      // Suggested weight
      const recentWorkingSet = target && previousSet && (previousSet.r < target.min || (target.bodyweight && previousSet.w > 0)) ? null : previousSet;
      const lastSuggestedKg = target
        ? (workingSets.at(-1)?.w ?? recentWorkingSet?.w ?? (target.bodyweight ? 0 : null))
        : (previousSet?.w ?? workingSets.at(-1)?.w ?? getSuggestedWeight(id, state, allEx, null));
      const suggestedDisplayVal = lastSuggestedKg === null ? '' : weightInputValue(lastSuggestedKg, unit);
      const stepVal = unit === 'lbs' ? '5' : '1.25';
      const suggestedReps = target
        ? Math.min(target.max, Math.max(target.min, workingSets.at(-1)?.r ??
          (target.next?.step === 'reps' ? target.next.reps : recentWorkingSet?.r) ?? target.min))
        : (previousSet?.r ?? workingSets.at(-1)?.r ?? 10);
      const progression = describePlanProgression(target);
      const starterDone = firstGym && workingSets.length >= targetSetsCount;
      const nextId = starterDone ? [...readyExercises.slice(index + 1), ...readyExercises.slice(0, index)].find(exerciseId =>
        !state.a.sets.some(set => set.ex === exerciseId && set.type !== 'warmup')) : null;

      html += `
        <div class="c">
          <div class="r sb">
            <h3 id="lift-title-${id}" tabindex="-1">${escapeMarkup(ex.name)}</h3>
            <div class="r">
              <button class="g sm" onclick="IronLog.showExerciseGuide('${id}')">Guide</button>
              ${loggedSets.length ? '' : `<button class="g sm" onclick="IronLog.skipExercise('${id}')">Skip</button>`}
            </div>
          </div>

          <div class="r" style="margin:6px 0;flex-wrap:wrap">
            <span class="t">${ex.primary}</span>
            ${!target && score && score < 0.93 ? '<span class="t t-ac">Below Target (+1 set)</span>' : ''}
            ${!target && score && score >= 1.02 ? '<span class="t">At Target (2 sets)</span>' : ''}
            ${isPriority ? `<span class="t t-ac">${target ? 'Priority muscle' : 'Priority Focus (+1 set)'}</span>` : ''}
          </div>

          <div class="mu-sm" style="margin-bottom:8px">
            <b>${state.a ? `${workingSets.length} / ` : ''}${targetSetsCount} working ${targetSetsCount === 1 ? 'set' : 'sets'}</b> · <b>${repRange} reps</b>
            ${target ? ` · ${target.rest}s rest` : ''}
            ${recoveryByMuscle.get(ex.primary).status === 'red' ? '<span class="t t-yl">Recently trained</span>' : ''}
          </div>
          ${firstGym && !starterDone ? '<p class="mu-sm starter-load-tip">Start with the lowest weight you can move smoothly. Log the weight you chose and the reps you actually did.</p>' : ''}
          ${previousSet ? `<p class="previous-set">Last session <b>${setLabel(previousSet, unit)}</b> <span>${previous.date}</span></p>` : ''}
          ${progression ? `<p class="plan-progression">${escapeMarkup(progression)}</p>` : ''}

          <!-- Logged Sets Chips -->
          <div>
            ${loggedSets.map((s, sIdx) => `
              <span class="ch">
                ${s.type === 'warmup' ? '<span class="set-type-label">Warm-up</span>' : ''}
                <b>${s.w === 0 ? 'Bodyweight' : `${formatWeight(s.w, unit)} ${unit}`}</b> × ${s.r} reps
                <button class="g sm" onclick="IronLog.editSet('${id}', ${sIdx})" aria-label="Edit set ${sIdx + 1}">Edit</button>
                ${state.a ? `<button class="del-set" onclick="IronLog.deleteSet('${id}', ${sIdx})" aria-label="Remove set ${sIdx + 1}">×</button>` : ''}
              </span>
            `).join('')}
          </div>

          <!-- Active Set Logger -->
          ${state.a && !starterDone ? (
            `
              <form class="set-form" autocomplete="off" onsubmit="event.preventDefault(); IronLog.logSet('${id}', event.submitter?.value)">
                <div style="flex:1">
                  <label for="w_${id}">${ex.weightFactor === 0 || target?.bodyweight ? 'Added weight' : 'Weight'} (${unit})</label>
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
                    <input id="r_${id}" type="number" inputmode="numeric" min="1" step="1" value="${firstGym ? '' : suggestedReps}" required>
                    <button type="button" onclick="IronLog.stepInput('r_${id}', 1)" aria-label="Increase reps">+</button>
                  </div>
                </div>
                <button type="submit" value="working">${workingSets.length < targetSetsCount ? 'Log set' : 'Log extra set'}</button>
                ${firstGym ? '' : '<button type="submit" class="g warmup-button" value="warmup">Log warm-up</button>'}
              </form>
              ${workingSets.length >= targetSetsCount ? '<div class="set-complete">Target sets logged</div>' : ''}
            `
          ) : ''}
          ${starterDone ? `<div class="starter-next">
            <p class="set-complete">Set saved</p>
            ${nextId ? `<button class="g" onclick="IronLog.showNextStarterExercise('${nextId}')">Next exercise</button>`
              : index === readyExercises.length - 1 ? '<button onclick="IronLog.checkoutWorkout()">Save first workout</button>' : ''}
          </div>` : ''}
        </div>
      `;
    });

    if (planned?.activity) html += `<div class="c"><h3>Optional activity</h3><p class="mu">${planned.activity} minutes of brisk walking or another activity you enjoy, at a pace where you can still talk.</p></div>`;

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

    if (!firstGym) html += `
      <div class="c workout-add">
        <div>
          <h3>${exerciseIds.length ? 'Add to this workout' : 'Add your first exercise'}</h3>
          ${!exerciseIds.length ? '<p class="mu">Search for the exercise you’re about to do.</p>' : ''}
        </div>
        <button id="workoutAddExercise" type="button" class="${exerciseIds.length ? 'g' : ''}" onclick="IronLog.openWorkoutExercisePicker()">Add exercise</button>
      </div>
      ${state.a ? `<div class="c workout-notes">
        <div class="r sb">
          <label for="workoutNotes">Workout notes</label>
          <button class="g sm" onclick="IronLog.openPlateCalculator()">Plate calculator</button>
        </div>
        <textarea id="workoutNotes" maxlength="1000" rows="2" placeholder="Add a note about this workout"
                  onchange="IronLog.saveWorkoutNotes(this.value)">${escapeMarkup(state.a.notes)}</textarea>
      </div>` : ''}
    `;
    html += '</div>';
  }

  html += '<aside class="today-sidebar">';
  if (!state.a) html += `
    <section class="c routine-plan">
      <h2>Training plans</h2>
      ${offerPlanAfterStarter ? '<p class="mu">Your first workout is saved. Choose your goal and schedule for the next one.</p>'
        : renderTrainingWeek(state)}
      <div class="data-actions routine-actions">
        ${offerPlanAfterStarter ? '<button class="sm" onclick="IronLog.openPlanSettings()">Get a workout plan</button>' : ''}
        <button class="g sm" onclick="IronLog.openRoutineList()">My routines</button>
        ${state.plan && state.plan.source !== 'own' ? '<button class="g sm" onclick="IronLog.openPlanSettings()">Personalize plan</button>' : ''}
        <button class="g sm" onclick="IronLog.openPlanChooser()">Browse training plans</button>
      </div>
    </section>`;
  html += `<section class="today-weight" aria-label="Body weight">${renderQuickWeightWidget()}</section></aside></div>`;
  return html;
}

/**
 * VIEW: Weight Tracking & SVG Chart
 */
function renderWeightRows(weights, unit) {
  return weights.map(entry => `
    <tr>
      <td>${entry.d}</td>
      <td><b>${formatWeight(entry.w, unit)} ${unit}</b></td>
      <td>
        <button class="g sm" onclick="IronLog.fillWeightForDate('${entry.d}', true)" aria-label="Edit weight for ${entry.d}">Edit</button>
        <button class="g sm" style="color:var(--rd);padding:2px 8px" onclick="IronLog.deleteWeightEntry('${entry.d}')" aria-label="Delete weight for ${entry.d}">Delete</button>
      </td>
    </tr>
  `).join('');
}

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
  html += renderQuickWeightWidget(true);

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
          <span class="mu-sm">${weights.length} ${weights.length === 1 ? 'entry' : 'entries'}</span>
        </div>
        <table>
          <thead><tr>
            <th>Date</th>
            <th>Weight (${unit})</th>
            <th>Action</th>
          </tr></thead>
          <tbody id="weightRows">${renderWeightRows(weights.slice(-10).reverse(), unit)}</tbody>
        </table>
        ${weights.length > 10 ? '<button class="g w" onclick="IronLog.showMoreWeights(this)">Show more weights</button>' : ''}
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
  const today = getTodayDate();
  const latest = getLatestMeasurements(state);
  const current = state.m.find(entry => entry.d === today)?.v || {};
  const lastEntry = state.m.length ? state.m[state.m.length - 1] : null;
  const daysSinceLast = lastEntry ? (Date.parse(getTodayDate()) - Date.parse(lastEntry.d)) / 86400000 : 999;
  const isDue = !lastEntry || daysSinceLast >= 28;

  let html = renderHeader();

  html += `
    <div class="c c-highlight">
      <div class="r sb">
        <h2>Body measurements</h2>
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

      <form onsubmit="event.preventDefault(); IronLog.saveMeasurements()" autocomplete="off">
        <label for="measurementDate">Measurement date</label>
        <input id="measurementDate" type="date" min="1900-01-01" max="${today}" value="${today}" required
               onchange="IronLog.fillMeasurementsForDate(this.value)">
        <p class="mu-sm">Enter the measurements you took. Leave the others blank.</p>
        <div class="gr">
        ${MEASUREMENT_KEYS.map(k => `
          <div>
            <label for="bm_${k}">${k} (${unit})</label>
            <input id="bm_${k}" type="number" step="any" min="0.01" inputmode="decimal"
                   value="${lengthInputValue(current[k], unit)}"
                   placeholder="${latest[k] ? 'Last ' + formatLength(latest[k], unit) : 'Optional'}">
          </div>
        `).join('')}
        </div>

        <div class="r sb" style="margin-top:12px">
          <button type="button" class="g sm" onclick="IronLog.showMeasureGuide()">How to measure</button>
        </div>

        <button type="submit" class="w" style="margin-top:14px">Save measurements</button>
      </form>
    </div>
  `;

  // Priority Muscles Selector
  const currentPri = state.p?.pri || [];
  html += `
    <div class="c">
      <h3>Target Muscle Focus</h3>
      <div class="mu-sm" style="margin-bottom:8px">
        ${state.plan ? 'Your personalized plan gives these muscles priority when time and equipment allow.' :
          'In built-in routines, priority muscles receive one additional set per matching exercise.'}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${MUSCLE_GROUPS.map(m => `
          <button class="${currentPri.includes(m) ? '' : 'g'} sm" aria-pressed="${currentPri.includes(m)}" onclick="IronLog.toggleMusclePriority('${m}')">
            ${currentPri.includes(m) ? '★ ' : ''}${m}
          </button>
        `).join('')}
      </div>
    </div>
  `;

  // Golden Ratios vs Actual
  if (lastEntry && state.p.h) {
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

        ${MUSCLE_GROUPS.filter(m => getMuscleScore(m, state, latest) !== null).map(m => {
          const score = getMuscleScore(m, state, latest);
          const barColor = score < 0.93 ? 'var(--ac)' : 'var(--gn)';
          const key = MUSCLE_TO_MEASUREMENT[m];
          const ratioVal = ratios[key];
          const targetCm = userH * ratioVal;
          const userMeasureCm = latest[key];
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

  if (lastEntry && !state.p.h) html += `
    <div class="c">
      <h3>Compare your proportions</h3>
      <p class="mu">Add your height in Settings to see how your measurements compare with reference proportions.</p>
      <button class="g" onclick="IronLog.setTab('settings');document.getElementById('ed_height').focus()">Add height</button>
    </div>`;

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
    const lastM = getLatestMeasurements(state);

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

  const workingExercises = new Set(sessions.flatMap(session => session.sets.filter(set => set.type !== 'warmup').map(set => set.ex)));
  const exerciseList = getAllExercises();

  if (workingExercises.size) html += `
    <div class="c">
      <h3>Exercise progress</h3>
      <label for="progressExercise">View records and past sets</label>
      <select id="progressExercise" onchange="IronLog.showExerciseProgress(this.value); this.value=''">
        <option value="">Choose an exercise</option>
        ${[...workingExercises].filter(id => Object.hasOwn(exerciseList, id))
          .sort((a, b) => exerciseList[a].name.localeCompare(exerciseList[b].name))
          .map(id => `<option value="${id}">${escapeMarkup(exerciseList[id].name)}</option>`).join('')}
      </select>
    </div>`;

  html += `
    <div class="c">
      <h3 id="workout-history-title" tabindex="-1">Workout History</h3>
      ${sessions.length ? `<div class="history-filter">
        <div><label for="historyDay">Filter by date</label>
          <input id="historyDay" type="date" value="${escapeMarkup(historyDay)}" onchange="IronLog.filterHistory(this.value)"></div>
        <button class="g" type="button" id="historyClear" ${historyDay ? '' : 'hidden'} onclick="IronLog.filterHistory('')">Show all</button>
      </div>` : ''}
      <div id="historyCalendar">${sessions.length ? renderTrainingCalendar(sessions) : ''}</div>
      <div id="historyResults">${renderWorkoutHistoryResults(sessions, exerciseList)}</div>
    </div>
  `;

  return html;
}

function renderWorkoutHistoryResults(sessions, exerciseList) {
  const history = historyDay ? sessions.filter(session => session.d === historyDay) : sessions;
  if (!history.length) return `
    <p class="mu-sm" role="status">${historyDay ? 'No workout logged on this date.' : 'Your completed workouts will appear here.'}</p>`;
  const rows = history.slice(-historyLimit).reverse().map(session => {
    const duration = session.start && session.end >= session.start ? Math.round((session.end - session.start) / 60000) : null;
    return `
      <button class="history-item" data-workout-key="${escapeMarkup(workoutKey(session))}" onclick="IronLog.showWorkoutDetails(this.dataset.workoutKey)">
        <span class="r sb">
          <b>${session.d} · ${escapeMarkup(session.n)}</b>
          <span class="mu-sm">${duration == null ? '' : duration + ' min · '}${session.sets.length} ${session.sets.length === 1 ? 'set' : 'sets'}</span>
        </span>
        <span class="mu-sm">${[...new Set(session.sets.map(set => set.ex))].slice(0, 5)
          .map(id => escapeMarkup(exerciseList[id]?.name || id)).join(' · ')}</span>
      </button>`;
  }).join('');
  return rows + (history.length > historyLimit
    ? '<button class="g" style="margin-top:12px" onclick="IronLog.showMoreWorkouts()">Show more workouts</button>' : '');
}

function renderTrainingCalendar(sessions) {
  const [year, month] = historyMonth.split('-').map(Number);
  const first = new Date(year, month - 1, 1);
  const monthLabel = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const today = getTodayDate();
  const dates = new Map();
  for (const workout of sessions) {
    if (workout.d.startsWith(historyMonth)) dates.set(workout.d, (dates.get(workout.d) || 0) + 1);
  }
  const dayCount = new Date(year, month, 0).getDate();
  const blanks = (first.getDay() + 6) % 7;
  const formatWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const labels = Array.from({ length: 7 }, (_, i) => formatWeekday.format(new Date(2026, 11, 7 + i)));
  const days = Array.from({ length: dayCount }, (_, i) => {
    const date = `${historyMonth}-${String(i + 1).padStart(2, '0')}`;
    const count = dates.get(date) || 0;
    return `<button type="button" class="${count ? 'trained' : 'g'} ${date === today ? 'today' : ''}"
      data-history-date="${date}" aria-pressed="${date === historyDay}" aria-label="${i + 1} ${monthLabel}, ${count} ${count === 1 ? 'workout' : 'workouts'}"
      ${date === today ? 'aria-current="date"' : ''} onclick="IronLog.filterHistory(this.dataset.historyDate, true)">${i + 1}</button>`;
  });
  return `<section class="training-calendar" aria-label="Training calendar">
    <div class="r sb">
      <button class="g sm" aria-label="Previous month" onclick="IronLog.changeHistoryMonth(-1)">‹</button>
      <b aria-live="polite">${monthLabel}</b>
      <button class="g sm" aria-label="Next month" onclick="IronLog.changeHistoryMonth(1)">›</button>
    </div>
    <div class="training-calendar-grid">
      ${labels.map(label => `<span>${label}</span>`).join('')}
      ${'<span aria-hidden="true"></span>'.repeat(blanks)}
      ${days.join('')}
    </div>
  </section>`;
}

function refreshWorkoutHistory() {
  const sessions = getState().s;
  const date = $('historyDay');
  if (date.value !== historyDay) date.value = historyDay;
  $('historyClear').hidden = !historyDay;
  $('historyCalendar').innerHTML = renderTrainingCalendar(sessions);
  $('historyResults').innerHTML = renderWorkoutHistoryResults(sessions, getAllExercises());
}

function renderExerciseTrend(history, unit) {
  const points = history.filter(entry => entry.bestWeight > 0).slice(-20);
  if (points.length < 2) return '';
  const low = Math.min(...points.map(entry => entry.bestWeight));
  const high = Math.max(...points.map(entry => entry.bestWeight));
  const start = Date.parse(points[0].date);
  const end = Date.parse(points.at(-1).date);
  const span = high - low;
  const coordinates = points.map((entry, index) => [
    8 + 284 * (start === end ? index / (points.length - 1) : (Date.parse(entry.date) - start) / (end - start)),
    span ? 69 - 59 * (entry.bestWeight - low) / span : 42
  ]);
  return `<figure class="exercise-trend">
    <figcaption>Heaviest working set per session</figcaption>
    <svg viewBox="0 0 300 80" role="img" aria-label="Recorded loads from ${points[0].date} to ${points.at(-1).date}. Lowest ${formatWeight(low, unit)} ${unit}. Highest ${formatWeight(high, unit)} ${unit}.">
      <line x1="8" x2="292" y1="69" y2="69" stroke="var(--bd)"/>
      <polyline points="${coordinates.map(pair => pair.join(',')).join(' ')}" fill="none" stroke="var(--ac)" stroke-width="2"/>
      ${coordinates.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="var(--ac)"/>`).join('')}
    </svg>
    <div class="r sb mu-sm"><span>${points[0].date}</span><span>${points.at(-1).date}</span></div>
  </figure>`;
}

function makeRoutineDraft(id, name, exerciseIds, targets = {}) {
  const fields = Object.fromEntries(exerciseIds.filter(ex => targets[ex]).map(ex => [ex, {
    sets: targets[ex].sets, reps: formatRepRange(targets[ex]), rest: targets[ex].rest
  }]));
  return { id, name, exerciseIds, fields };
}

function readRoutineTargetFields(exerciseIds) {
  return Object.fromEntries(exerciseIds.map(id => [id, {
    sets: $(`routineSets_${id}`).value,
    reps: $(`routineReps_${id}`).value.trim(),
    rest: $(`routineRest_${id}`).value
  }]));
}

function renderRoutineEditor() {
  const { id, name, exerciseIds, fields } = routineDraft;
  const library = getAllExercises();
  const options = Object.entries(library).filter(([exerciseId]) => !exerciseIds.includes(exerciseId))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
  return `
    <h2>${id ? 'Edit routine' : 'New routine'}</h2>
    <form onsubmit="event.preventDefault(); IronLog.saveRoutine()">
      <label for="routineName">Routine name</label>
      <input id="routineName" maxlength="60" value="${escapeMarkup(name)}" placeholder="e.g. Monday strength" required>
      <label for="routineExercise">Add an exercise</label>
      <select id="routineExercise" onchange="IronLog.changeRoutineExercise(this.value)">
        <option value="">Choose an exercise</option>
        ${options.map(([exerciseId, ex]) => `<option value="${exerciseId}">${escapeMarkup(ex.name)}</option>`).join('')}
      </select>
      ${exerciseIds.length ? `<p class="mu-sm">Working sets and reps are optional. Reps can be a number or a range.</p>
        <ol class="routine-exercises">${exerciseIds.map((exerciseId, i) => {
          const target = fields[exerciseId];
          return `<li>
            <div class="r sb routine-exercise-heading"><b id="routineExerciseName_${exerciseId}">${escapeMarkup(library[exerciseId]?.name || exerciseId)}</b>
              <div class="r"><button type="button" class="g sm" aria-label="Move exercise ${i + 1} up" ${i === 0 ? 'disabled' : ''}
                    onclick="IronLog.changeRoutineExercise(${i}, -1)">↑</button>
                <button type="button" class="g sm" aria-label="Move exercise ${i + 1} down" ${i === exerciseIds.length - 1 ? 'disabled' : ''}
                    onclick="IronLog.changeRoutineExercise(${i}, 1)">↓</button>
                <button type="button" class="g sm" aria-label="Remove exercise ${i + 1}" onclick="IronLog.changeRoutineExercise(${i}, 0)">×</button></div>
            </div>
            <div class="routine-targets" role="group" aria-labelledby="routineExerciseName_${exerciseId}">
              <div><label for="routineSets_${exerciseId}">Sets</label>
                <input id="routineSets_${exerciseId}" type="number" min="1" max="30" value="${escapeMarkup(target?.sets)}"></div>
              <div><label for="routineReps_${exerciseId}">Reps</label>
                <input id="routineReps_${exerciseId}" placeholder="6–8" maxlength="9" value="${escapeMarkup(target?.reps)}"></div>
              <div><label for="routineRest_${exerciseId}">Rest (sec)</label>
                <input id="routineRest_${exerciseId}" type="number" min="5" max="900" placeholder="${getState().restTimerDuration}" value="${escapeMarkup(target?.rest)}"></div>
            </div>
          </li>`;
        }).join('')}</ol>` : '<p class="mu-sm">Add at least one exercise to save a routine.</p>'}
      <div class="data-actions dialog-actions">
        <button type="submit">Save routine</button>
        <button type="button" class="g" onclick="IronLog.openRoutineList()">Back</button>
      </div>
    </form>`;
}

/**
 * VIEW: Exercise Library Browser
 */
function renderExercisesView() {
  const results = renderExerciseResults();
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
      <div class="exercise-filter-summary r sb">
        <p id="exerciseResultSummary" class="mu-sm" role="status">${exerciseResultSummary(results.count)}</p>
        <button class="g sm" id="exerciseClearFilters" type="button" ${hasExerciseFilters() ? '' : 'hidden'}
                onclick="IronLog.clearExerciseFilters()">Clear filters</button>
      </div>
    </div>
    <div id="exerciseResults">${results.html}</div>
  `;
}

function hasExerciseFilters() {
  return Boolean(exerciseSearchQuery || exerciseFilterMuscle !== 'all');
}

function exerciseResultSummary(count) {
  return count ? `${count} ${count === 1 ? 'exercise' : 'exercises'}` : 'No exercises match your filters.';
}

function exerciseSearchWords(value) {
  return value.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
}

function matchesExerciseSearch(exercise, words) {
  if (!words.length) return true;
  const terms = [exercise.primary, ...exercise.secondary, exerciseSearchWords(exercise.name).join('')];
  return words.every(word => terms.some(term => term.includes(word)));
}

function renderExerciseResults() {
  const query = exerciseSearchWords(exerciseSearchQuery);
  const matches = Object.entries(getAllExercises()).filter(([, ex]) => {
    const muscles = [ex.primary, ...ex.secondary];
    if (exerciseFilterMuscle !== 'all' && !muscles.includes(exerciseFilterMuscle)) return false;
    return matchesExerciseSearch(ex, query);
  });
  matches.sort(([, a], [, b]) => Number(b.primary === exerciseFilterMuscle) - Number(a.primary === exerciseFilterMuscle)
    || a.name.localeCompare(b.name));
  const html = matches.map(([id, ex]) => `
    <button class="ex-card" type="button" onclick="IronLog.showExerciseGuide('${id}')">
      <span class="r sb"><b>${escapeMarkup(ex.name)}</b><span class="t">${ex.primary}</span></span>
      ${exerciseFilterMuscle !== 'all' && exerciseFilterMuscle !== ex.primary
        ? `<span class="mu-sm">Also works ${exerciseFilterMuscle}</span>` : ''}
      ${ex.steps[0] ? `<span class="mu-sm">${escapeMarkup(ex.steps[0])}</span>` : ''}
    </button>
  `).join('');
  return { html, count: matches.length };
}

function refreshExerciseResults() {
  const results = renderExerciseResults();
  $('exerciseResults').innerHTML = results.html;
  $('exerciseResultSummary').textContent = exerciseResultSummary(results.count);
  $('exerciseClearFilters').hidden = !hasExerciseFilters();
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
      <h2>Training plan</h2>
      ${renderTrainingWeek(state)}
      <div class="data-actions routine-actions">
        ${state.plan && state.plan.source !== 'own' ? '<button class="g sm" onclick="IronLog.openPlanSettings()">Personalize plan</button>' : ''}
        <button class="g sm" onclick="IronLog.openPlanChooser()">Browse training plans</button>
      </div>
    </div>
    <div class="c">
      <h2>Preferences</h2>

      <label for="settingsTheme">Display theme</label>
      <select id="settingsTheme" onchange="IronLog.updateSetting('theme', this.value)">
        <option value="dark" ${state.theme === 'dark' ? 'selected' : ''}>Dark</option>
        <option value="light" ${state.theme === 'light' ? 'selected' : ''}>Light</option>
        <option value="system" ${state.theme === 'system' ? 'selected' : ''}>Match device</option>
      </select>

      <div class="gr">
        <div>
          <label for="settingsWeightUnit">Weight unit</label>
          <select id="settingsWeightUnit" onchange="IronLog.updateSetting('wu', this.value)">
            <option value="kg" ${state.wu === 'kg' ? 'selected' : ''}>Kilograms (kg)</option>
            <option value="lbs" ${state.wu === 'lbs' ? 'selected' : ''}>Pounds (lbs)</option>
          </select>
        </div>
        <div>
          <label for="settingsLengthUnit">Length unit</label>
          <select id="settingsLengthUnit" onchange="IronLog.updateSetting('u', this.value)">
            <option value="cm" ${state.u === 'cm' ? 'selected' : ''}>Centimeters (cm)</option>
            <option value="in" ${state.u === 'in' ? 'selected' : ''}>Inches (in)</option>
          </select>
        </div>
      </div>

      <div class="gr">
        <div>
          <label for="settingsRestSeconds">Rest timer (sec)</label>
          <input id="settingsRestSeconds" type="number" min="5" max="900" step="1" value="${state.restTimerDuration}"
                 onchange="IronLog.updateSetting('restTimerDuration', +this.value)">
        </div>
        <div>
          <label for="settingsSounds">Timer sound</label>
          <select id="settingsSounds" onchange="IronLog.updateSetting('soundEnabled', this.value === 'true')">
            <option value="true" ${state.soundEnabled ? 'selected' : ''}>Enabled</option>
            <option value="false" ${!state.soundEnabled ? 'selected' : ''}>Muted</option>
          </select>
        </div>
      </div>
      ${'vibrate' in navigator ? `<label class="settings-checkbox"><input type="checkbox" ${state.hapticsEnabled ? 'checked' : ''}
        onchange="IronLog.updateSetting('hapticsEnabled', this.checked)"> Vibrate on supported devices</label>` : ''}
    </div>

    ${cloud.supportsCloudAuth() ? `<div class="c">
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
      <p class="mu-sm">Download a backup, merge a backup into your log, or export your workout history.</p>
      <div class="data-actions">
        <button class="g" onclick="IronLog.exportBackup()">Download backup</button>
        <button class="g" onclick="IronLog.triggerImport()">Import backup</button>
        <button class="g" onclick="IronLog.exportCsv()">Export workouts (CSV)</button>
      </div>
      <input type="file" id="importFileInput" accept=".json,application/json" onchange="IronLog.handleFileImport(event)" hidden>
    </div>

    <!-- Profile Editor Card -->
    ${state.p ? `
      <div class="c">
        <h3>Training profile</h3>
        <p class="mu-sm">Height helps compare your body measurements. Profile details are optional.</p>
        <form onsubmit="event.preventDefault(); IronLog.saveProfileEdit()">
        <div class="gr">
          <div>
            <label for="ed_gender">Gender</label>
            <select id="ed_gender">
              <option value="m" ${state.p.g === 'm' ? 'selected' : ''}>Male</option>
              <option value="f" ${state.p.g === 'f' ? 'selected' : ''}>Female</option>
              <option value="o" ${state.p.g === 'o' ? 'selected' : ''}>Other / Prefer not to say</option>
            </select>
          </div>
          <div>
            <label for="ed_age">Age</label>
            <input id="ed_age" type="number" min="1" max="120" value="${escapeMarkup(state.p.a)}">
          </div>
        </div>

        <div class="gr">
          <div>
            <label for="ed_height">Height (cm)</label>
            <input id="ed_height" type="number" min="0.01" max="300" step="any" value="${escapeMarkup(state.p.h)}">
          </div>
          <div>
            <label for="ed_weight">Reference weight (kg)</label>
            <input id="ed_weight" type="number" min="0.01" max="700" step="any" value="${escapeMarkup(state.p.w)}">
          </div>
        </div>

        <div class="gr">
          <div>
            <label for="ed_goal">Primary Goal</label>
            <select id="ed_goal">
              ${Object.entries(PLAN_GOALS).map(([id, label]) =>
                `<option value="${id}" ${getPlanGoal(state.p) === id ? 'selected' : ''}>${label}</option>`).join('')}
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

        <button class="g" style="margin-top:14px;width:100%" type="submit">
          Save profile
        </button>
        </form>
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
    document.body.dataset.view = 'welcome';
    if (navContainer) navContainer.style.display = 'none';
    appContainer.innerHTML = renderAuthLandingView();
    return;
  }

  // 2. Initial profile setup if not completed
  if (!state.p) {
    document.body.dataset.view = 'setup';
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
  document.body.dataset.view = currentTab;
  const session = state.a && workoutKey(state.a);
  if (!session || session !== setDraft?.session) {
    setDraft = session ? { session, unit: state.wu, fields: [] } : null;
  } else if (appContainer.querySelector('.today-active')) {
    setDraft.fields = [...appContainer.querySelectorAll('.set-form input')]
      .filter(input => input.value !== input.defaultValue)
      .map(input => ({ id: input.id, value: input.value }));
  }
  appContainer.innerHTML = renderer() + renderRestTimerBar();
  if (currentTab === 'today' && setDraft) {
    for (const field of setDraft.fields) {
      const input = $(field.id);
      if (!input) continue;
      const convert = field.id.startsWith('w_') && setDraft.unit !== state.wu;
      const kg = convert ? parseWeightInput(field.value, setDraft.unit, true) : null;
      input.value = kg === null ? field.value : weightInputValue(kg, state.wu);
    }
    setDraft.unit = state.wu;
  }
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

function saveTrainingPlan(plan, profile, routineSchedule = getState().routineSchedule) {
  const state = getState();
  const settingUp = !state.p;
  const previous = { p: state.p, plan: state.plan, routineSchedule: state.routineSchedule,
    a: state.a, ov: state.ov, x: state.x, pr: state.pr };
  if (state.plan?.source !== 'own' || plan.source !== 'own' || routineSchedule !== state.routineSchedule) {
    if (state.a) {
      const workout = getTodayWorkout();
      state.a = { ...state.a, exerciseIds: state.a.exerciseIds || getWorkoutExerciseIds(workout), x: getDailyMods() };
    }
    Object.assign(state, { ov: null, x: null });
  }
  Object.assign(state, { plan, p: profile, routineSchedule });
  if (!settingUp && previous.p !== profile) updateProjection();
  if (!saveLocalChanges()) {
    Object.assign(state, previous);
    return false;
  }
  closeModal();
  renderApp();
  return true;
}

function startLocalWorkout(workout, { empty = false, starter = false, unit } = {}) {
  const state = getState();
  if (state.a || !workout) return;
  const settingUp = starter && !state.p;
  const previous = { a: state.a, x: state.x, plan: state.plan, p: state.p, wu: state.wu };
  if (settingUp) {
    state.p = structuredClone(INITIAL_PROFILE);
    state.plan ||= { ...DEFAULT_PLAN, source: 'own' };
  }
  if (starter && ['kg', 'lbs'].includes(unit)) state.wu = unit;
  if (empty) state.x = null;

  const date = getTodayDate();
  const start = Math.max(Date.now(), (state.s.at(-1)?.start || 0) + 1);
  const ids = starter ? [...workout[1]] : getWorkoutExerciseIds(workout);
  state.a = { key: createLocalId('workout'), d: date, n: workout[0], start, exerciseIds: ids, sets: [] };
  if (workout[2]) {
    const { targets, minutes, activity } = workout[2];
    state.a.planDay = { targets, minutes, activity };
  }
  const routineId = !starter && !empty && getScheduledRoutineId(state);
  if (routineId) state.a.routineId = routineId;
  if (starter) state.a.starter = true;
  if (!saveLocalChanges({ deviceOnly: !settingUp && state.wu === previous.wu })) {
    Object.assign(state, previous);
    return;
  }
  if (starter) {
    closeModal();
    currentTab = 'today';
  }
  triggerHaptic([100]);
  renderApp();
  (ids.length ? document.querySelector('.workout-active h2') : $('workoutAddExercise'))?.focus();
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
    const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    IronLog.updateSetting('theme', nextTheme);
  },

  updateSetting(key, val) {
    const state = getState();
    if (key === 'restTimerDuration' && (!Number.isInteger(val) || val < 5 || val > 900)) {
      showToast('Choose a rest time between 5 and 900 seconds.');
      renderApp();
      return;
    }
    const previous = state[key];
    state[key] = val;
    if (!saveLocalChanges()) state[key] = previous;
    if (key === 'theme') applyTheme();
    renderApp();
  },

  setLengthUnit(unit) {
    const state = getState();
    const previous = state.u;
    if (unit === previous) return;
    const date = $('measurementDate')?.value;
    const values = Object.fromEntries(MEASUREMENT_KEYS.map(key => [key, parseLengthInput($('bm_' + key)?.value, previous)]));
    state.u = unit;
    if (!saveLocalChanges()) { state.u = previous; return; }
    renderApp();
    if (date) $('measurementDate').value = date;
    for (const [key, value] of Object.entries(values)) {
      const input = $('bm_' + key);
      if (input) input.value = lengthInputValue(value, unit);
    }
  },

  stepInput(inputId, delta) {
    const el = $(inputId);
    if (!el) return;
    const current = parseFloat(el.value) || 0;
    const step = delta;
    const updated = Math.max(0, current + step);
    el.value = updated % 1 === 0 ? updated : updated.toFixed(2).replace(/\.00$/, '');
  },

  openPlanChooser() {
    const state = getState();
    openModal(`
      <h2>Choose a training plan</h2>
      <div class="plan-paths">
        <section><h3>IronLog plan</h3><p class="mu-sm">Get a weekly plan with exercises, sets, and reps matched to your goal, equipment, and schedule.</p>
          <button onclick="IronLog.openPlanSettings()">Preview IronLog plan</button></section>
        <section><h3>My own plan</h3><p class="mu-sm">Build routines, assign them to weekdays, or choose what to train each day.</p>
          ${state.plan?.source === 'own'
            ? '<button class="g" onclick="IronLog.openRoutineList()">Open my routines</button>'
            : '<button class="g" onclick="IronLog.useOwnPlan()">Use my own plan</button>'}</section>
      </div>
      <div class="dialog-actions"><button class="g" onclick="IronLog.closeModal()">Close</button></div>`);
  },

  useOwnPlan() {
    const state = getState();
    const settingUp = !state.p;
    const profile = state.p || structuredClone(INITIAL_PROFILE);
    if (!saveTrainingPlan({ ...(state.plan || DEFAULT_PLAN), source: 'own' }, profile)) return;
    if (settingUp) $('workoutPlan')?.focus();
    else showToast('Your own plan is active.');
  },

  openPlanSettings() {
    const state = getState();
    const settingUp = !state.p;
    const profile = state.p || structuredClone(INITIAL_PROFILE);
    const weekday = new Date().getDay();
    const plan = state.plan || (settingUp
      ? { ...DEFAULT_PLAN, days: [weekday, (weekday + 2) % 7, (weekday + 4) % 7] }
      : DEFAULT_PLAN);
    const goal = getPlanGoal(profile);
    const focus = getPlanFocus(profile.pri);
    const choices = [...new Set(Object.keys(PLAN_EQUIPMENT).flatMap(getPlanExerciseOptions))]
      .sort((a, b) => DEFAULT_EXERCISES[a].name.localeCompare(DEFAULT_EXERCISES[b].name));
    openModal(`
      <h2>Your IronLog plan</h2>
      <form id="personalPlanForm">
        <div class="gr">
          <div><label for="planGoal">Training goal</label>
            <select id="planGoal">${Object.entries(PLAN_GOALS).map(([id, name]) =>
              `<option value="${id}" ${id === goal ? 'selected' : ''}>${name}</option>`).join('')}</select></div>
          <div><label for="planExperience">Experience</label>
            <select id="planExperience">${[['b', 'Beginner'], ['i', 'Intermediate'], ['a', 'Advanced']].map(([id, name]) =>
              `<option value="${id}" ${id === profile.l ? 'selected' : ''}>${name}</option>`).join('')}</select></div>
        </div>
        ${renderPlanPreferences(plan)}
        <div class="gr plan-preferences plan-personalization">
          <div><label for="planFocus">What do you want to build?</label>
            <select id="planFocus">${Object.entries(PLAN_FOCUSES).map(([id, item]) =>
              `<option value="${id}" ${id === focus ? 'selected' : ''}>${item.label}</option>`).join('')}
              <option value="custom" ${focus === 'custom' ? 'selected' : ''}>My own muscle priorities</option>
            </select></div>
          <div><label for="planStyle">How do you like to train?</label>
            <select id="planStyle"></select></div>
        </div>
        <details class="plan-week" id="planMuscleDetails">
          <summary>Choose individual muscles</summary>
          <p class="mu-sm">Priority muscles get first pick for extra work when time and equipment allow.</p>
          <div class="plan-muscle-options">${MUSCLE_GROUPS.map(muscle => `
            <label><input type="checkbox" name="planMuscle" value="${muscle}" ${profile.pri.includes(muscle) ? 'checked' : ''}>
              <span>${muscle}</span></label>`).join('')}</div>
        </details>
        <p id="planBodyweightNote" class="mu-sm" hidden>At home without equipment, upper-back work uses floor exercises.</p>
        <details class="plan-week">
          <summary>Favorite exercises</summary>
          <p class="mu-sm">IronLog favors these whenever they fit the day’s workout and equipment.</p>
          <label for="planFavoriteSearch">Find favorites</label>
          <input id="planFavoriteSearch" type="search" placeholder="Search exercises" autocomplete="off">
          <div class="plan-avoid">${choices.map(id => `<label data-plan-exercise="${id}" data-plan-favorite>
            <input type="checkbox" name="favoriteExercise" value="${id}" aria-label="Prefer ${escapeMarkup(DEFAULT_EXERCISES[id].name)}" ${plan.favorites?.includes(id) ? 'checked' : ''}>
            ${escapeMarkup(DEFAULT_EXERCISES[id].name)}</label>`).join('')}</div>
          <p id="planFavoriteEmpty" class="mu-sm" hidden>No exercises match this search.</p>
        </details>
        <details class="plan-week">
          <summary>Exercises to leave out</summary>
          <div class="plan-avoid">${choices.map(id => `<label data-plan-exercise="${id}">
            <input type="checkbox" name="avoidPlanExercise" value="${id}" ${plan.avoid.includes(id) ? 'checked' : ''}>
            ${escapeMarkup(DEFAULT_EXERCISES[id].name)}</label>`).join('')}</div>
        </details>
        <section class="plan-week plan-preview" aria-labelledby="planPreviewHeading">
          <h3 id="planPreviewHeading">Your week at a glance</h3>
          <p id="planPreviewStatus" class="mu-sm" aria-live="polite"></p>
          <p id="planPreviewFocus" class="mu-sm" hidden></p>
          <div id="planPreviewDays"></div>
        </section>
        ${state.a ? '<p class="mu-sm">Your active workout keeps its current exercises and targets.</p>' : ''}
        <div class="data-actions dialog-actions plan-form-actions"><button type="submit">Use this plan</button>
          <button class="g" type="button" onclick="IronLog.closeModal()">Cancel</button></div>
      </form>`);
    const form = $('personalPlanForm');
    const style = $('planStyle');
    const styleByEquipment = { [plan.equipment]: plan.style || 'balanced' };
    let currentEquipment;
    const muscles = [...form.querySelectorAll('[name="planMuscle"]')];
    const priorities = () => muscles.filter(input => input.checked).map(input => input.value);
    const updateChoices = equipment => {
      const available = new Set(getPlanExerciseOptions(equipment));
      const avoided = new Set([...form.querySelectorAll('input[name="avoidPlanExercise"]:checked')].map(input => input.value));
      const words = exerciseSearchWords($('planFavoriteSearch').value);
      let matchingFavorites = 0;
      for (const label of form.querySelectorAll('[data-plan-exercise]')) {
        const id = label.dataset.planExercise;
        label.hidden = !available.has(id) ||
          (label.hasAttribute('data-plan-favorite') && (avoided.has(id) || !matchesExerciseSearch(DEFAULT_EXERCISES[id], words)));
        if (!label.hidden && label.hasAttribute('data-plan-favorite')) matchingFavorites++;
      }
      $('planFavoriteEmpty').hidden = matchingFavorites > 0;
    };
    const updatePreview = () => {
      const equipment = $('planEquipment').value;
      if (equipment !== currentEquipment) {
        style.innerHTML = Object.entries(getPlanStyles(equipment)).map(([id, label]) =>
          `<option value="${id}" ${styleByEquipment[equipment] === id ? 'selected' : ''}>${label}</option>`).join('');
        currentEquipment = equipment;
      }
      $('planBodyweightNote').hidden = equipment !== 'bodyweight';
      updateChoices(equipment);
      const nextPlan = readPlanPreferences(form);
      const now = getState();
      const p = { ...(now.p || profile), o: $('planGoal').value, l: $('planExperience').value, pri: priorities() };
      const week = getPersonalizedWeek({ ...now, p, plan: nextPlan });
      const problem = !nextPlan ? 'Choose one to six training days.'
        : week.some(day => !day.ids.length) ? 'Allow more exercises so every training day has a workout.' : '';
      $('planPreviewStatus').textContent = problem || `${PLAN_GOALS[p.o]} · ${week.length} ${week.length === 1 ? 'workout' : 'workouts'} per week`;
      const focusStatus = $('planPreviewFocus');
      focusStatus.hidden = !p.pri.length;
      const focusMuscles = PLAN_FOCUSES[$('planFocus').value]?.muscles || p.pri;
      const selectedMuscles = new Set(week.flatMap(day => day.ids.map(id => DEFAULT_EXERCISES[id].primary)));
      const limited = focusMuscles.filter(muscle => !selectedMuscles.has(muscle));
      focusStatus.textContent = focusMuscles.length ? `Focus: ${focusMuscles.join(', ')}.${
        !problem && limited.length ? ` No direct exercise for ${limited.join(', ')} fits these preferences this week.` : ''}` : '';
      const preview = $('planPreviewDays');
      const expandedDays = [...preview.querySelectorAll('details[open]')].map(day => Number(day.dataset.planDay));
      if (week.length && (!preview.children.length ||
          (expandedDays.length && !week.some(day => expandedDays.includes(day.day))))) {
        expandedDays.push(week.find(day => day.day === weekday)?.day ?? week[0].day);
      }
      preview.innerHTML = renderPlanSessions(week, expandedDays);
      form.querySelector('[type="submit"]').disabled = Boolean(problem);
      return problem ? null : { plan: nextPlan, profile: p };
    };
    $('planFavoriteSearch').addEventListener('input', () => updateChoices($('planEquipment').value));
    form.addEventListener('change', event => {
      if (event.target === style) styleByEquipment[currentEquipment] = style.value;
      if (event.target.id === 'planFocus') {
        const preset = PLAN_FOCUSES[event.target.value];
        if (preset) muscles.forEach(input => { input.checked = preset.muscles.includes(input.value); });
        else $('planMuscleDetails').open = true;
      }
      if (event.target.name === 'planMuscle') $('planFocus').value = getPlanFocus(priorities());
      updatePreview();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if ((!getState().p) !== settingUp) return closeModal();
      const recommendation = updatePreview();
      if (!recommendation) return;
      if (saveTrainingPlan(recommendation.plan, recommendation.profile)) {
        if (settingUp) ($('startWorkoutButton') || $('workoutPlan'))?.focus();
        else showToast('Your IronLog plan is active.');
      }
    });
    updatePreview();
  },

  saveProfileEdit() {
    const state = getState();
    const previous = { p: state.p, pr: state.pr };
    state.p = { ...state.p, g: $('ed_gender').value, a: $('ed_age').valueAsNumber || null,
      h: $('ed_height').valueAsNumber || null, w: $('ed_weight').valueAsNumber || null,
      o: $('ed_goal').value, l: $('ed_level').value };
    updateProjection();
    if (!saveLocalChanges()) {
      Object.assign(state, previous);
      return;
    }
    showToast('Profile saved.');
    renderApp();
  },

  saveQuickWeight() {
    const input = $('quickWeightInput');
    if (!input) return;
    const state = getState();
    const parsedKg = parseWeightInput(input.value, state.wu);
    if (!parsedKg) return showToast('Please enter a valid weight.');

    const dateInput = $('weightEntryDate');
    if (dateInput && !dateInput.validity.valid) return showToast('Choose a valid date.');
    const date = dateInput?.value || getTodayDate();
    const previous = state.w;
    const previousProjection = state.pr;
    state.w = state.w.filter(entry => entry.d !== date);
    state.w.push({ d: date, w: parsedKg });
    state.w.sort((a, b) => a.d.localeCompare(b.d));
    updateProjection();
    if (!saveLocalChanges()) {
      state.w = previous;
      state.pr = previousProjection;
      return;
    }
    showToast('Weight recorded.');
    renderApp();
    if (dateInput) IronLog.fillWeightForDate(date);
  },

  fillWeightForDate(date, focus = false) {
    const input = $('weightEntryDate');
    if (!input || !date) return;
    input.value = date;
    const state = getState();
    const existing = state.w.find(entry => entry.d === date);
    const weight = $('quickWeightInput');
    weight.value = existing ? weightInputValue(existing.w, state.wu) : '';
    if (focus) weight.focus();
  },

  deleteWeightEntry(dateStr) {
    const state = getState();
    if (!confirm(`Remove the weight logged on ${dateStr}?`)) return;
    const previous = state.w;
    const previousProjection = state.pr;
    state.w = state.w.filter(e => e.d !== dateStr);
    updateProjection();
    if (!saveLocalChanges()) {
      state.w = previous;
      state.pr = previousProjection;
      return;
    }
    showToast('Weight entry removed.');
    renderApp();
  },

  checkinWorkout(empty = false) {
    startLocalWorkout(empty ? ['Workout', []] : getTodayWorkout(), { empty });
  },

  openFirstGymWorkout() {
    const state = getState();
    if (state.a) return;
    openModal(`
      <h2>${FIRST_GYM_NAME}</h2>
      <p class="mu">About 15 minutes. Walk for a few minutes to warm up, then try one light set on each machine. Ask gym staff to show you how to adjust a machine if you’re unsure.</p>
      <ol class="starter-exercises">${FIRST_GYM_EXERCISES.map(id =>
        `<li><strong>${DEFAULT_EXERCISES[id].name}</strong><span>8–10 reps</span></li>`).join('')}</ol>
      <form onsubmit="event.preventDefault(); IronLog.beginFirstGymWorkout(this.elements.weightUnit.value)">
        <label for="starterWeightUnit">Weight shown on your machines</label>
        <select id="starterWeightUnit" name="weightUnit">
          <option value="kg" ${state.wu === 'kg' ? 'selected' : ''}>Kilograms (kg)</option>
          <option value="lbs" ${state.wu === 'lbs' ? 'selected' : ''}>Pounds (lb)</option>
        </select>
        <div class="data-actions dialog-actions">
          <button type="submit">Start first workout</button>
          <button type="button" class="g" onclick="IronLog.closeModal()">Back</button>
        </div>
      </form>`);
  },

  beginFirstGymWorkout(unit) {
    startLocalWorkout([FIRST_GYM_NAME, FIRST_GYM_EXERCISES, FIRST_GYM_PLAN], { starter: true, unit });
  },

  showNextStarterExercise(id) {
    if (!getState().a?.starter || !FIRST_GYM_EXERCISES.includes(id)) return;
    $('lift-title-' + id)?.focus();
  },

  checkoutWorkout() {
    const state = getState();
    if (!state.a) return;

    const active = state.a;
    const previous = state.s;
    const notes = $('workoutNotes')?.value.trim() ?? active.notes;
    const hasSets = active.sets.length > 0;
    if (!hasSets && !confirm('End this workout without logging any sets?')) return;
    if (hasSets) {
      const performed = new Set(active.sets.map(set => set.ex));
      const exerciseIds = getWorkoutExerciseIds(getTodayWorkout()).filter(id => performed.has(id));
      const completed = {
        key: active.key || workoutKey({ d: active.d || getTodayDate(new Date(active.start)), start: active.start }),
        d: active.d || getTodayDate(new Date(active.start)),
        n: active.n || getTodayWorkout()?.[0] || 'Workout',
        start: active.start,
        end: Math.max(Date.now(), active.start),
        exerciseIds,
        notes: notes || undefined,
        sets: active.sets
      };
      const targets = cleanPlanTargets(active.planDay?.targets, exerciseIds);
      if (Object.keys(targets).length) completed.planDay = { ...active.planDay, targets };
      if (active.starter === true) completed.starter = true;
      state.s = [...previous, completed].sort(compareWorkouts);
    }

    state.a = null;
    if (!saveLocalChanges({ deviceOnly: !hasSets })) {
      state.a = active;
      state.s = previous;
      return;
    }
    stopRestTimer();
    triggerHaptic([150, 100, 250]);
    renderApp();
    showToast(hasSets ? (active.starter ? 'First workout saved. Browse training plans when you’re ready for your next one.' : 'Workout saved.') : 'Workout ended.');
  },

  setDayOverride(val) {
    const state = getState();
    const todayStr = getTodayDate();
    const index = Number(val);
    if (state.a) return;
    const previous = { ov: state.ov, x: state.x };
    const fromPicker = document.activeElement?.id === 'workoutPlan';
    if (val === 'auto') state.ov = null;
    else if (Object.hasOwn(state.routines, val)) state.ov = { d: todayStr, r: val };
    else if (index === -1 || WORKOUT_SPLITS[index]) state.ov = { d: todayStr, i: index };
    else return;
    state.x = null;
    if (!saveLocalChanges({ deviceOnly: true })) {
      Object.assign(state, previous);
      if (fromPicker) {
        renderApp();
        $('workoutPlan')?.focus();
      }
      return;
    }
    renderApp();
    if (fromPicker) $('workoutPlan')?.focus();
  },

  openRoutineList() {
    routineDraft = null;
    const routines = Object.entries(getState().routines).sort(([, a], [, b]) => a.name.localeCompare(b.name));
    openModal(`
      <h2>My routines</h2>
      ${routines.length ? `<ul class="routine-library">${routines.map(([id, routine]) => `
        <li><div><b>${escapeMarkup(routine.name)}</b><div class="mu-sm">${routine.exerciseIds.length} exercises</div></div>
          <div class="data-actions">
            <button class="sm" onclick="IronLog.chooseRoutine('${id}')">Use today</button>
            <button class="g sm" onclick="IronLog.openRoutineEditor('${id}')">Edit</button>
            <button class="g sm" onclick="IronLog.removeRoutine('${id}')" aria-label="Delete ${escapeMarkup(routine.name)}">Delete</button>
          </div>
        </li>`).join('')}</ul>` : '<p class="mu">Create a routine to reuse your exercise list.</p>'}
      <div class="data-actions dialog-actions">
        <button onclick="IronLog.openRoutineEditor()">New routine</button>
        ${routines.length ? '<button class="g" onclick="IronLog.openRoutineSchedule()">Set weekly schedule</button>' : ''}
        ${getTodayWorkout() ? '<button class="g" onclick="IronLog.copyPlanToRoutine()">Save today’s plan</button>' : ''}
        <button class="g" onclick="IronLog.closeModal()">Close</button>
      </div>`);
  },

  openRoutineSchedule() {
    const state = getState();
    const routines = Object.entries(state.routines).sort(([, a], [, b]) => a.name.localeCompare(b.name));
    openModal(`
      <h2>My weekly schedule</h2>
      <p class="mu-sm">Choose the routines you want to repeat each week. You can still pick a different workout on Today.</p>
      <form id="routineScheduleForm">
        <div class="routine-schedule">${PLAN_WEEK_ORDER.map(day => `
          <label for="scheduleDay${day}">${PLAN_WEEKDAYS[day]}</label>
          <select id="scheduleDay${day}" name="${day}">
            <option value="">No routine scheduled</option>
            ${routines.map(([id, routine]) => `<option value="${id}" ${state.routineSchedule?.[day] === id ? 'selected' : ''}>${escapeMarkup(routine.name)}</option>`).join('')}
          </select>`).join('')}</div>
        ${state.plan?.source !== 'own' ? '<p class="mu-sm">Saving makes this your active training plan.</p>' : ''}
        <div class="data-actions dialog-actions">
          <button type="submit">Save weekly schedule</button>
          <button class="g" type="button" onclick="IronLog.openRoutineList()">Back</button>
        </div>
      </form>`);
    $('routineScheduleForm').addEventListener('submit', event => {
      event.preventDefault();
      const current = getState();
      const entries = [...new FormData(event.currentTarget)].filter(([, id]) => Object.hasOwn(current.routines, id));
      const schedule = entries.length ? Object.fromEntries(entries) : null;
      if (saveTrainingPlan({ ...(current.plan || DEFAULT_PLAN), source: 'own' }, current.p, schedule)) {
        showToast('Weekly schedule saved.');
      }
    });
  },

  openRoutineEditor(id) {
    const routine = getState().routines[id];
    routineDraft = makeRoutineDraft(routine ? id : null, routine?.name || '', [...(routine?.exerciseIds || [])], routine?.targets);
    openModal(renderRoutineEditor());
  },

  copyPlanToRoutine(key) {
    const state = getState();
    const session = key && state.s.find(workout => workoutKey(workout) === key);
    const planned = getTodayWorkout();
    if (!session && !planned) return;
    const name = session?.n || planned[0];
    const exerciseIds = session ? (session.exerciseIds || [...new Set(session.sets.map(set => set.ex))]) : getWorkoutExerciseIds(planned);
    routineDraft = makeRoutineDraft(null, name, exerciseIds, (session ? session.planDay : planned[2])?.targets);
    openModal(renderRoutineEditor());
  },

  changeRoutineExercise(value, direction) {
    routineDraft.name = $('routineName').value;
    const ids = routineDraft.exerciseIds;
    routineDraft.fields = readRoutineTargetFields(ids);
    if (typeof value === 'string') {
      if (!Object.hasOwn(getAllExercises(), value) || ids.includes(value)) return;
      ids.push(value);
    } else if (direction === 0) {
      ids.splice(value, 1);
    } else {
      const target = value + direction;
      if (target < 0 || target >= ids.length) return;
      [ids[value], ids[target]] = [ids[target], ids[value]];
    }
    openModal(renderRoutineEditor());
    $('routineExercise').focus();
  },

  saveRoutine() {
    const state = getState();
    const name = $('routineName').value.trim();
    const ids = routineDraft.exerciseIds;
    if (!name || !ids.length) return showToast('Enter a name and add an exercise.');
    const library = getAllExercises();
    const fields = readRoutineTargetFields(ids);
    const entered = Object.fromEntries(Object.entries(fields).flatMap(([id, { sets, reps, rest }]) => {
      if (!sets && !reps && !rest) return [];
      const match = reps.match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
      return [[id, { sets: Number(sets), min: Number(match?.[1]), max: Number(match?.[2] || match?.[1]),
        rest: Number(rest || state.restTimerDuration), bodyweight: DEFAULT_EXERCISES[id]?.weightFactor === 0 }]];
    }));
    const targets = cleanPlanTargets(entered, ids);
    const invalidId = Object.keys(entered).find(id => !Object.hasOwn(targets, id));
    if (invalidId) return showToast(`Enter sets and valid reps from 1 to 100 for ${library[invalidId]?.name || invalidId}.`);
    const id = routineDraft.id || createLocalId('routine');
    const previous = state.routines[id];
    state.routines[id] = { name, exerciseIds: [...ids] };
    if (Object.keys(targets).length) state.routines[id].targets = targets;
    if (!saveLocalChanges()) {
      if (previous) state.routines[id] = previous;
      else delete state.routines[id];
      return;
    }
    renderApp();
    IronLog.openRoutineList();
    showToast('Routine saved.');
  },

  chooseRoutine(id) {
    if (getState().a) return showToast('Finish your active workout to change today’s routine.');
    closeModal();
    currentTab = 'today';
    IronLog.setDayOverride(id);
  },

  removeRoutine(id) {
    const state = getState();
    const routine = state.routines[id];
    if (!routine || !confirm(`Delete the “${routine.name}” routine? Completed workouts will stay in your history.`)) return;
    const override = state.ov;
    const schedule = state.routineSchedule;
    if (state.ov?.r === id) state.ov = null;
    if (schedule && Object.values(schedule).includes(id)) {
      const remaining = Object.entries(schedule).filter(([, routineId]) => routineId !== id);
      state.routineSchedule = remaining.length ? Object.fromEntries(remaining) : null;
    }
    delete state.routines[id];
    if (!saveLocalChanges()) {
      state.routines[id] = routine;
      state.ov = override;
      state.routineSchedule = schedule;
      return;
    }
    renderApp();
    IronLog.openRoutineList();
  },

  filterHistory(value, fromCalendar = false) {
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    historyDay = fromCalendar && value === historyDay ? '' : value;
    if (value) historyMonth = value.slice(0, 7);
    historyLimit = 8;
    refreshWorkoutHistory();
    if (fromCalendar) document.querySelector(`[data-history-date="${value}"]`)?.focus();
    else if (!value) $('historyDay').focus();
  },

  changeHistoryMonth(offset) {
    if (offset !== -1 && offset !== 1) return;
    const [year, month] = historyMonth.split('-').map(Number);
    const next = new Date(year, month - 1 + offset, 1);
    if (next.getFullYear() < 100 || next.getFullYear() > 9999) return;
    historyMonth = getTodayDate(next).slice(0, 7);
    $('historyCalendar').innerHTML = renderTrainingCalendar(getState().s);
    document.querySelector(`[aria-label="${offset < 0 ? 'Previous month' : 'Next month'}"]`)?.focus();
  },

  showMoreWeights(button) {
    const state = getState();
    const table = $('weightRows');
    const shown = table.rows.length;
    const remaining = state.w.length - shown;
    const older = state.w.slice(Math.max(0, remaining - 10), remaining).reverse();
    table.insertAdjacentHTML('beforeend', renderWeightRows(older, state.wu));
    if (remaining <= 10) button.remove();
    table.rows[shown]?.querySelector('button').focus();
  },

  showMoreWorkouts() {
    historyLimit += 8;
    const previous = document.querySelectorAll('.history-item').length;
    $('historyResults').innerHTML = renderWorkoutHistoryResults(getState().s, getAllExercises());
    document.querySelectorAll('.history-item')[previous]?.focus();
  },

  showWorkoutDetails(key) {
    const state = getState();
    const workout = state.s.find(session => workoutKey(session) === key);
    if (!workout) return;
    const exercises = getAllExercises();
    const grouped = new Map();
    for (const set of workout.sets) {
      if (!grouped.has(set.ex)) grouped.set(set.ex, []);
      grouped.get(set.ex).push(set);
    }
    openModal(`
      <h2>${escapeMarkup(workout.n)}</h2>
      <p class="mu">${workout.d}</p>
      ${workout.notes ? `<p class="workout-detail-note">${escapeMarkup(workout.notes)}</p>` : ''}
      ${[...grouped].map(([id, sets]) => `<section class="workout-detail-exercise">
        <h3>${escapeMarkup(exercises[id]?.name || id)}</h3>
        <ul>${sets.map(set => `<li>${setLabel(set, state.wu)} reps ${set.type === 'warmup' ? '<span class="mu-sm">Warm-up</span>' : ''}</li>`).join('')}</ul>
      </section>`).join('')}
      <div class="data-actions dialog-actions">
        ${workout.sets.length ? `<button data-workout-key="${escapeMarkup(key)}" onclick="IronLog.copyPlanToRoutine(this.dataset.workoutKey)">Save as routine</button>` : ''}
        <button class="g" data-workout-key="${escapeMarkup(key)}" onclick="IronLog.editWorkout(this.dataset.workoutKey)">Edit workout</button>
        <button class="g" onclick="IronLog.closeModal()">Close</button>
      </div>`);
  },

  editWorkout(key) {
    const state = getState();
    const workout = state.s.find(session => workoutKey(session) === key);
    if (!workout) return;
    const all = getAllExercises();
    const unit = state.wu;
    openModal(`
      <h2>Edit workout</h2>
      <form data-workout-key="${escapeMarkup(key)}" onsubmit="event.preventDefault(); IronLog.saveWorkoutEdit(this.dataset.workoutKey)">
        <label for="editWorkoutName">Workout name</label>
        <input id="editWorkoutName" maxlength="80" value="${escapeMarkup(workout.n)}" required>
        <label for="editWorkoutDate">Workout date</label>
        <input id="editWorkoutDate" type="date" min="1900-01-01" max="${getTodayDate()}" value="${workout.d}" required>
        <label for="editWorkoutNotes">Workout notes</label>
        <textarea id="editWorkoutNotes" maxlength="1000" rows="3">${escapeMarkup(workout.notes)}</textarea>
        ${workout.sets.map((set, i) => {
          const value = +(unit === 'lbs' ? set.w * 2.20462 : set.w).toFixed(2);
          return `<fieldset class="workout-edit-set">
            <legend>${escapeMarkup(all[set.ex]?.name || set.ex)} · Set ${i + 1}</legend>
            <div class="gr">
              <div><label for="historyWeight${i}">Weight (${unit})</label>
                <input id="historyWeight${i}" type="number" inputmode="decimal" min="0" step="any" value="${value}" required></div>
              <div><label for="historyReps${i}">Reps</label>
                <input id="historyReps${i}" type="number" inputmode="numeric" min="1" value="${set.r}" required></div>
            </div>
            <label for="historyType${i}">Set type</label>
            <select id="historyType${i}">
              <option value="working">Working set</option><option value="warmup" ${set.type === 'warmup' ? 'selected' : ''}>Warm-up</option>
            </select>
          </fieldset>`;
        }).join('')}
        <div class="data-actions dialog-actions">
          <button type="submit">Save changes</button>
          <button type="button" class="g" data-workout-key="${escapeMarkup(key)}" onclick="IronLog.showWorkoutDetails(this.dataset.workoutKey)">Cancel</button>
        </div>
      </form>`);
  },

  saveWorkoutEdit(key) {
    const state = getState();
    const session = state.s.find(workout => workoutKey(workout) === key);
    if (!session) return;
    const name = $('editWorkoutName').value.trim();
    if (!name || !$('editWorkoutDate').validity.valid) return showToast('Enter a workout name and a valid date.');
    const date = $('editWorkoutDate').value;
    const sets = session.sets.map((set, i) => {
      const w = parseWeightInput($('historyWeight' + i).value, state.wu, true);
      const r = Number($('historyReps' + i).value);
      if (w === null || !Number.isInteger(r) || r < 1) return null;
      const next = { ex: set.ex, w, r };
      if ($('historyType' + i).value === 'warmup') next.type = 'warmup';
      return next;
    });
    if (sets.some(set => set === null)) return showToast('Enter a valid weight and rep count for every set.');
    const next = { ...session, key, d: date, n: name, notes: $('editWorkoutNotes').value.trim(), sets };
    if (session.start && date !== session.d) {
      const days = Math.round((Date.parse(date) - Date.parse(session.d)) / 86400000);
      const start = new Date(session.start);
      start.setDate(start.getDate() + days);
      next.start = Number(start);
      if (Number.isFinite(session.end)) next.end = next.start + (session.end - session.start);
    }
    const previous = state.s;
    state.s = state.s.map(workout => workout === session ? next : workout).sort(compareWorkouts);
    if (!saveLocalChanges()) { state.s = previous; return; }
    if (historyDay === session.d) {
      historyDay = date;
      historyMonth = date.slice(0, 7);
    }
    renderApp();
    IronLog.showWorkoutDetails(key);
    showToast('Workout updated.');
  },

  showExerciseProgress(exId) {
    const state = getState();
    const ex = getAllExercises()[exId];
    if (!ex) return;
    const { heaviest, mostBodyweightReps, estimatedMax, history } = getExerciseProgress(exId, state.s);
    const unit = state.wu;
    openModal(`
      <h2>${escapeMarkup(ex.name)} progress</h2>
      ${history.length ? `<div class="exercise-records">
        ${heaviest ? `<div><div class="mu-sm">Heaviest working set</div><b>${setLabel(heaviest, unit)}</b></div>` : ''}
        ${mostBodyweightReps ? `<div><div class="mu-sm">Most bodyweight reps</div><b>${mostBodyweightReps.r} reps</b></div>` : ''}
        ${estimatedMax ? `<div><div class="mu-sm">Estimated one-rep max</div><b>${formatWeight(estimatedMax.weight, unit)} ${unit}</b></div>` : ''}
      </div>
      ${renderExerciseTrend(history, unit)}
      <h3 class="exercise-recent-title">Recent working sets</h3>
      <ul class="exercise-sets-history">${history.slice(-12).reverse().map(row => `<li><b>${row.date} · ${escapeMarkup(row.name)}</b><span>${row.sets.map(set => setLabel(set, unit)).join(' · ')}</span></li>`).join('')}</ul>` : '<p class="mu">Log a working set for this exercise to start tracking progress.</p>'}
      <div class="data-actions dialog-actions"><button class="g" onclick="IronLog.closeModal()">Close</button></div>`);
  },

  openPlateCalculator() {
    const unit = getState().wu;
    const bar = unit === 'kg' ? 20 : 45;
    const total = unit === 'kg' ? 60 : 135;
    openModal(`
      <h2>Plate calculator</h2>
      <form oninput="IronLog.updatePlateCalculator()" onsubmit="event.preventDefault(); IronLog.updatePlateCalculator()">
        <div class="gr">
          <div><label for="plateTotal">Total weight (${unit})</label>
            <input id="plateTotal" type="number" inputmode="decimal" min="0.01" max="1000" step="any" value="${total}"></div>
          <div><label for="plateBar">Bar weight (${unit})</label>
            <input id="plateBar" type="number" inputmode="decimal" min="0.01" max="1000" step="any" value="${bar}"></div>
        </div>
        <div id="plateResult" class="plate-result" aria-live="polite"></div>
        <p class="mu-sm">Uses standard plates. Place the same plates on both sides.</p>
        <div class="data-actions dialog-actions"><button class="g" type="button" onclick="IronLog.closeModal()">Close</button></div>
      </form>`);
    IronLog.updatePlateCalculator();
  },

  updatePlateCalculator() {
    const target = Number($('plateTotal').value);
    const bar = Number($('plateBar').value);
    const unit = getState().wu;
    const load = calculateBarbellLoad(target, bar, unit);
    const output = $('plateResult');
    if (!load) {
      output.textContent = 'Enter a bar weight and a total at least as heavy as the bar.';
      return;
    }
    const plates = load.plates.map(([weight, count]) => `<li>${count} × ${weight} ${unit}</li>`).join('');
    output.innerHTML = `<b>${Math.round(load.total * 100) / 100} ${unit} total</b>
      ${target - load.total > 0.005 ? '<p class="mu-sm">Closest load below your target with standard plates.</p>' : ''}
      ${plates ? `<span class="mu-sm">Each side</span><ul>${plates}</ul>` : '<p class="mu-sm">Bar only</p>'}`;
  },

  saveWorkoutNotes(value) {
    const active = getState().a;
    if (!active) return;
    const previous = active.notes;
    active.notes = value.trim().slice(0, 1000);
    if (!saveLocalChanges({ deviceOnly: true })) active.notes = previous;
  },

  restoreStarterMachines() {
    const state = getState();
    const active = state.a;
    if (!active?.starter) return;
    const restored = FIRST_GYM_EXERCISES.find(id => !active.exerciseIds.includes(id));
    if (!restored) return;
    state.a = { ...active, exerciseIds: [...FIRST_GYM_EXERCISES], planDay: FIRST_GYM_PLAN };
    if (!saveLocalChanges({ deviceOnly: true })) {
      state.a = active;
      return;
    }
    renderApp();
    $('lift-title-' + restored)?.focus();
  },

  skipExercise(id) {
    const state = getState();
    if (state.a?.starter) {
      const previous = state.a.exerciseIds;
      state.a.exerciseIds = previous.filter(exerciseId => exerciseId !== id);
      if (!saveLocalChanges({ deviceOnly: true })) {
        state.a.exerciseIds = previous;
        return;
      }
      renderApp();
      const nextId = state.a.exerciseIds.find(exerciseId => !state.a.sets.some(set => set.ex === exerciseId));
      ($('lift-title-' + nextId) || document.querySelector('.workout-active h2'))?.focus();
      showToast('Machine skipped.');
      return;
    }
    const mods = getDailyMods();
    if (mods.rm.includes(id) || !saveWorkoutMods({ ...mods, rm: [...mods.rm, id] })) return;
    renderApp();
    showToast('Exercise skipped for today.');
  },

  forceExercise(id) {
    const mods = getDailyMods();
    if (mods.fo.includes(id) || !saveWorkoutMods({ ...mods, fo: [...mods.fo, id] })) return;
    renderApp();
  },

  openWorkoutExercisePicker() {
    const workout = getTodayWorkout();
    if (!workout) return;
    const existing = new Set(getWorkoutExerciseIds(workout));
    const choices = Object.entries(getAllExercises()).filter(([id]) => !existing.has(id))
      .sort(([, a], [, b]) => a.name.localeCompare(b.name));
    openModal(`
      <h2>Add an exercise</h2>
      <label for="workoutExerciseSearch">Search by name or muscle</label>
      <input id="workoutExerciseSearch" type="search" placeholder="e.g. bench press" autocomplete="off">
      <p id="workoutExerciseCount" class="mu-sm workout-exercise-count" role="status"></p>
      <div id="workoutExerciseChoices" class="workout-exercise-choices"></div>
      <button type="button" class="g w" onclick="IronLog.closeModal()">Close</button>`);
    const search = $('workoutExerciseSearch');
    const list = $('workoutExerciseChoices');
    const updateChoices = () => {
      const words = exerciseSearchWords(search.value);
      const matches = choices.filter(([, exercise]) => matchesExerciseSearch(exercise, words));
      $('workoutExerciseCount').textContent = matches.length
        ? exerciseResultSummary(matches.length) : 'No exercises found. Try another name or muscle.';
      list.innerHTML = matches.map(([id, exercise]) => `
        <button type="button" class="ex-card" data-exercise-id="${id}">
          <span class="r sb"><b>${escapeMarkup(exercise.name)}</b><span class="t">${exercise.primary}</span></span>
        </button>`).join('');
      list.scrollTop = 0;
    };
    list.addEventListener('click', event => {
      const choice = event.target.closest('button[data-exercise-id]');
      if (choice) IronLog.addExerciseToToday(choice.dataset.exerciseId);
    });
    search.addEventListener('input', updateChoices);
    search.addEventListener('keydown', event => {
      if (event.key === 'Enter' && list.childElementCount === 1) {
        event.preventDefault();
        list.firstElementChild.click();
      }
    });
    updateChoices();
    search.focus();
  },

  addExerciseToToday(id) {
    if (!id || !getTodayWorkout() || !Object.hasOwn(getAllExercises(), id)) return;
    const mods = getDailyMods();
    if (!saveWorkoutMods({ ...mods, add: [...new Set([...mods.add, id])], rm: mods.rm.filter(item => item !== id) })) return;
    closeModal();
    renderApp();
    ($('lift-title-' + id) || $('workoutAddExercise'))?.focus();
  },

  logSet(exId, type = 'working') {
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

    const set = { ex: exId, w: wVal, r: rVal };
    if (type === 'warmup') set.type = 'warmup';
    const previousRest = state.a.rest;
    state.a.sets.push(set);
    const rest = state.a.planDay?.targets[exId]?.rest ?? state.restTimerDuration;
    startRestTimer(rest, updateRestDisplay, finishRestCountdown);
    state.a.rest = getRestTimerSnapshot();
    if (!saveLocalChanges({ deviceOnly: true })) {
      state.a.sets.pop();
      state.a.rest = previousRest;
      restoreWorkoutRest();
      updateRestDisplay(getRestTimeRemaining());
      return;
    }
    wInput.defaultValue = wInput.value;
    rInput.defaultValue = rInput.value;
    triggerHaptic([80]);

    renderApp();
    showToast(`${type === 'warmup' ? 'Warm-up' : 'Set'} logged · ${setLabel(set, state.wu)} reps`);
  },

  editSet(exId, setIdx) {
    const state = getState();
    const set = state.a?.sets.filter(item => item.ex === exId)[setIdx];
    if (!set) return;
    const value = +(state.wu === 'lbs' ? set.w * 2.20462 : set.w).toFixed(2);
    openModal(`
      <h2>Edit set</h2>
      <form onsubmit="event.preventDefault(); IronLog.saveEditedSet('${exId}', ${setIdx})">
        <label for="editSetWeight">Weight (${state.wu})</label>
        <input id="editSetWeight" type="number" inputmode="decimal" min="0" step="any" value="${value}" required>
        <label for="editSetReps">Reps</label>
        <input id="editSetReps" type="number" inputmode="numeric" min="1" value="${set.r}" required>
        <label for="editSetType">Set type</label>
        <select id="editSetType">
          <option value="working">Working set</option>
          <option value="warmup" ${set.type === 'warmup' ? 'selected' : ''}>Warm-up</option>
        </select>
        <div class="data-actions dialog-actions"><button type="submit">Save set</button>
          <button class="g" type="button" onclick="IronLog.closeModal()">Cancel</button></div>
      </form>`);
  },

  saveEditedSet(exId, setIdx) {
    const state = getState();
    const set = state.a?.sets.filter(item => item.ex === exId)[setIdx];
    const weight = parseWeightInput($('editSetWeight').value, state.wu, true);
    const reps = Number($('editSetReps').value);
    if (!set || weight === null || !Number.isInteger(reps) || reps < 1) return showToast('Enter valid weight and reps.');
    const index = state.a.sets.indexOf(set);
    const updated = { ex: exId, w: weight, r: reps };
    if ($('editSetType').value === 'warmup') updated.type = 'warmup';
    state.a.sets[index] = updated;
    if (!saveLocalChanges({ deviceOnly: true })) { state.a.sets[index] = set; return; }
    closeModal();
    renderApp();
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
    if (!saveLocalChanges({ deviceOnly: true })) { state.a.sets = previous; return; }
    renderApp();
    showToast('Set removed.');
  },

  adjustRest(delta) {
    adjustRestTimer(delta);
    saveRestCountdown();
  },

  toggleRestPause() {
    togglePauseRestTimer();
    saveRestCountdown();
    const isPaused = isRestTimerPaused();
    const btn = $('restPauseBtn');
    if (btn) {
      btn.innerHTML = isPaused ? ICONS.play : ICONS.pause;
      btn.setAttribute('aria-label', isPaused ? 'Resume rest timer' : 'Pause rest timer');
    }
  },

  dismissRest() {
    stopRestTimer();
    saveRestCountdown();
    renderApp();
  },

  fillMeasurementsForDate(date) {
    const state = getState();
    const entry = state.m.find(item => item.d === date);
    for (const key of MEASUREMENT_KEYS) {
      const value = entry?.v[key];
      $('bm_' + key).value = lengthInputValue(value, state.u);
    }
  },

  saveMeasurements() {
    const state = getState();
    const dateInput = $('measurementDate');
    if (!dateInput.validity.valid) return showToast('Choose a valid date.');
    const date = dateInput.value;
    const values = {};
    for (const key of MEASUREMENT_KEYS) {
      const input = $('bm_' + key);
      if (!input.value && !input.validity.badInput) continue;
      const value = parseLengthInput(input.value, state.u);
      if (!value) {
        input.focus();
        return showToast('Enter a measurement greater than zero.');
      }
      values[key] = value;
    }
    if (!Object.keys(values).length) return showToast('Enter at least one measurement.');

    const previous = { m: state.m, pr: state.pr, c: state.c };
    const isLatest = !state.m.length || state.m.at(-1).d <= date;
    if (isLatest && state.pr && Date.parse(date) - Date.parse(state.pr.d) >= 28 * 86400000) {
      const weight = state.w.findLast(entry => entry.d <= date)?.w ?? state.p.w;
      if (weight) state.c = {
        pred: state.pr.e,
        act: values,
        wp: state.pr.wt,
        wa: weight,
        d: state.pr.d
      };
    }

    const existing = state.m.find(entry => entry.d === date)?.v;
    state.m = state.m.filter(entry => entry.d !== date);
    state.m.push({ d: date, v: { ...existing, ...values } });
    state.m.sort((a, b) => a.d.localeCompare(b.d));
    updateProjection({ renewDate: isLatest });
    if (!saveLocalChanges()) { Object.assign(state, previous); return; }
    showToast('Measurements saved.');
    IronLog.setTab('progress');
  },

  toggleMusclePriority(muscle) {
    const state = getState();
    const previous = { p: state.p, pr: state.pr };
    const priorities = state.p.pri || [];
    const removing = priorities.includes(muscle);
    const pri = removing ? priorities.filter(item => item !== muscle) : [...priorities, muscle];
    state.p = { ...state.p, pri };
    updateProjection();
    if (!saveLocalChanges()) {
      Object.assign(state, previous);
      return;
    }
    showToast(removing ? `${muscle} removed from priority.` : `${muscle} marked as a priority.`);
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
    const isCustom = Object.hasOwn(state.customExercises, exId);
    const target = currentTab === 'today' ? getTodayWorkout()?.[2]?.targets[exId] : null;
    const repRange = target ? formatRepRange(target) : (state.p?.g === 'f' ? '8–15' : '6–12');

    const content = `
      <h2>${escapeMarkup(ex.name)}</h2>
      <div class="r" style="margin:8px 0">
        <span class="t t-ac">Primary: ${ex.primary}</span>
        ${ex.secondary.length ? `<span class="t">Secondary: ${ex.secondary.join(', ')}</span>` : ''}
      </div>

      ${renderExerciseVideoGuide(ex, exId, isCustom)}

      <h3 style="margin-top:14px">Execution Steps</h3>
      <ol style="padding-left:20px;line-height:1.6">
        ${ex.steps.map(s => `<li>${escapeMarkup(s)}</li>`).join('')}
      </ol>

      <h3 style="margin-top:14px;color:var(--rd)">Common Mistakes to Avoid</h3>
      <p class="mu" style="color:var(--rd)">${escapeMarkup(ex.mistakes)}</p>

      <div class="mu-sm" style="margin-top:12px;padding:10px;background:var(--bg);border-radius:6px">
        <b>Target Reps:</b> ${repRange} controlled repetitions.
        ${state.a?.starter ? 'Start with the lightest setting you can control. Ask gym staff for help with the setup if it’s new to you.'
          : 'Pick a weight where the last 1–2 reps are challenging while maintaining clean form.'}
      </div>

      <button class="w" style="margin-top:16px" onclick="IronLog.closeModal()">Got it</button>
    `;
    openModal(content);
  },

  playExerciseVideo(button) {
    const { videoId, videoTitle } = button.dataset;
    const guide = button.closest('.exercise-video-guide');
    if (!guide || !isExerciseVideoId(videoId)) return;
    const status = guide.querySelector('[role="status"]');
    if (!navigator.onLine) {
      status.textContent = 'Connect to the internet to watch.';
      return;
    }
    status.textContent = '';
    const iframe = document.createElement('iframe');
    iframe.className = 'exercise-video-player';
    iframe.title = `Video demonstration for ${videoTitle}`;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`;
    guide.querySelector('.exercise-video-player')?.remove();
    button.closest('.exercise-video').after(iframe);
  },

  showExerciseVideoEditor(exId) {
    const custom = getState().customExercises;
    if (!Object.hasOwn(custom, exId)) return;
    const exercise = custom[exId];
    openModal(`
      <h2>${exercise.videoId ? 'Edit' : 'Add'} exercise video</h2>
      <p class="mu">${escapeMarkup(exercise.name)}</p>
      <form data-exercise-id="${escapeMarkup(exId)}" onsubmit="event.preventDefault(); IronLog.saveExerciseVideo(this.dataset.exerciseId)">
        <label for="customGuideVideo">YouTube video URL</label>
        <input id="customGuideVideo" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=…"
          value="${exercise.videoId ? `https://www.youtube.com/watch?v=${exercise.videoId}` : ''}" aria-describedby="customVideoHelp">
        <p class="mu-sm" id="customVideoHelp">Use a video that demonstrates this exercise. Clear the URL to remove the video.</p>
        <div class="data-actions dialog-actions">
          <button type="submit">Save video</button>
          <button type="button" class="g" onclick="IronLog.showExerciseGuide(this.form.dataset.exerciseId)">Back to guide</button>
        </div>
      </form>`);
  },

  saveExerciseVideo(exId) {
    const custom = getState().customExercises;
    if (!Object.hasOwn(custom, exId)) return;
    const value = $('customGuideVideo').value.trim();
    const videoId = parseExerciseVideoUrl(value);
    if (value && !videoId) return showToast('Enter a YouTube video URL.');
    const previous = custom[exId];
    const exercise = { ...previous };
    if (videoId) exercise.videoId = videoId;
    else delete exercise.videoId;
    custom[exId] = exercise;
    if (!saveLocalChanges()) {
      custom[exId] = previous;
      return;
    }
    IronLog.showExerciseGuide(exId);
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

      <label for="ce_video">YouTube video URL (optional)</label>
      <input id="ce_video" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=…">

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
    const videoUrl = $('ce_video').value.trim();
    const videoId = parseExerciseVideoUrl(videoUrl);

    if (!name) return showToast('Please enter an exercise name.');
    if (!Number.isFinite(factor) || factor < 0 || factor > 5) return showToast('Enter a starting weight multiplier between 0 and 5.');
    if (videoUrl && !videoId) return showToast('Enter a YouTube video URL.');

    const steps = stepsRaw ? stepsRaw.split(';').map(s => s.trim()).filter(Boolean) : ['Perform reps under full control.'];
    const exId = createLocalId('custom');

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
    if (videoId) state.customExercises[exId].videoId = videoId;

    if (!saveLocalChanges()) {
      delete state.customExercises[exId];
      return;
    }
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
    refreshExerciseResults();
  },

  setExerciseFilter(muscle) {
    if (muscle !== 'all' && !MUSCLE_GROUPS.includes(muscle)) return;
    exerciseFilterMuscle = muscle;
    for (const button of document.querySelectorAll('.exercise-filters button')) {
      button.classList.toggle('g', button.dataset.muscle !== muscle);
      button.setAttribute('aria-pressed', String(button.dataset.muscle === muscle));
    }
    refreshExerciseResults();
  },

  clearExerciseFilters() {
    exerciseSearchQuery = '';
    $('exerciseSearch').value = '';
    IronLog.setExerciseFilter('all');
    $('exerciseSearch').focus();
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

    if (!confirm('Import this backup into your existing training log?')) {
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const res = importStateJson(e.target.result);
      if (res.success) {
        restoreWorkoutRest();
        showToast('Backup imported into your training log.');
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

  async openAuthModal(initialTab = 'signin') {
    if (!cloud.supportsCloudAuth()) return;
    if (navigator.onLine && cloud.hasSavedAuthSession()) void connectSync();
    if (await cloud.hasPendingRecovery()) {
      IronLog.showPasswordResetForm();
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
    const previousLog = getLocalAccount() && !getLocalAccount().startsWith('firebase:');
    openModal(`<h2>Sign in to IronLog</h2><p class="mu">Back up your training and access it on another device.</p>
      <p class="mu-sm">Previously used IronLog? Use Google or create a new email account. Your old cloud history won’t transfer automatically.</p>
      ${previousLog ? '<p class="mu-sm">Save the log open on this device before switching. After signing in, choose Settings → Import backup.</p><button type="button" class="g w" onclick="IronLog.exportBackup()">Download current log</button>' : ''}
      <div class="auth-card">${renderAuthFields()}</div>
      <button class="g w" style="margin-top:12px" onclick="IronLog.closeModal()">Close</button>`);
  },

  enterAsGuest() {
    closeModal();
    sessionStorage.setItem('il_guest_pass', 'true');
    renderApp();
    $('onboardingTitle')?.focus();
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
    if ($('authGuest')) $('authGuest').hidden = true;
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
      await pendingSignOut;
      await connectSync({ required: true });
      const result = signingUp ? await cloud.signUpWithEmail(email, password) : await cloud.signInWithEmail(email, password);
      if (result.session) {
        closeModal();
        showToast('Signed in.');
      } else {
        showToast('Check your email for a link to confirm your account.');
        closeModal();
      }
    } catch (err) {
      showFormError(errorBox, cloud.authErrorMessage(err));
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
      await pendingSignOut;
      await cloud.resetPasswordForEmail(emailField.value.trim());
      if (successBox) {
        successBox.textContent = 'Check your email for a password reset link. It may be in your spam folder.';
        successBox.style.display = 'block';
      }
      if (btn) { btn.style.display = 'none'; }
    } catch (err) {
      showFormError(errBox, cloud.authErrorMessage(err));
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
      await cloud.updatePassword(password);
      showToast('Password updated. Sign in with your new password.');
      closeModal();
      await connectSync();
      if (!getSyncStatus().user) await IronLog.openAuthModal();
    } catch (err) {
      if (errBox) { errBox.textContent = cloud.authErrorMessage(err); errBox.style.display = 'block'; }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Update Password'; }
    }
  },

  async handleGoogleSignIn() {
    const button = $('googleButton');
    if (button?.disabled) return;
    if (button) {
      button.disabled = true;
      button.lastElementChild.textContent = 'Opening Google…';
    }
    IronLog.clearAuthError();
    try {
      await pendingSignOut;
      await connectSync({ required: true });
      await cloud.signInWithGoogle();
      closeModal();
    } catch (err) {
      const message = cloud.authErrorMessage(err);
      const errorBox = $('auth_error');
      if (errorBox) {
        showFormError(errorBox, message);
      } else {
        showToast(message);
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.lastElementChild.textContent = 'Continue with Google';
      }
    }
  },

  async handleSignOut() {
    if (pendingSignOut) return;
    const guestPass = sessionStorage.getItem('il_guest_pass');
    sessionStorage.removeItem('il_guest_pass');
    closeModal();
    pendingSignOut = cloud.signOutUser();
    try {
      await pendingSignOut;
      disconnectSync();
      showToast('Signed out on this device.');
    } catch (err) {
      if (guestPass) sessionStorage.setItem('il_guest_pass', guestPass);
      showToast(cloud.authErrorMessage(err));
    } finally {
      pendingSignOut = null;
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
  if ('serviceWorker' in navigator && cloud.supportsCloudAuth()) {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('ServiceWorker registration error:', err);
    });
  }
}

