// IronLog Timer & Sound Synthesizer (Zero External Dependencies)

import { getState } from './state.js';

let restTimerInterval = null;
let restDeadline = 0;
let pausedSeconds = 0;
let isRestPaused = false;
let onRestTickCallback = null;
let onRestCompleteCallback = null;

// Web Audio API context for zero-asset chime
let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) {
      audioCtx = new AudioContext();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function unlockRestAudio() {
  if (!getState().soundEnabled) return;
  try { getAudioContext(); } catch (err) { console.warn('Timer audio unavailable:', err); }
}

/**
 * Play a double chime sound when timer completes
 */
export function playChime() {
  const state = getState();
  if (!state.soundEnabled) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const playTone = (freq, startTime, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime);

      // Smooth attack and decay envelope
      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.exponentialRampToValueAtTime(0.3, startTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(startTime + duration);
    };

    const now = ctx.currentTime;
    playTone(659.25, now, 0.25);        // E5
    playTone(880.00, now + 0.15, 0.45); // A5
  } catch (err) {
    console.warn('Audio playback error:', err);
  }
}

/**
 * Trigger haptic vibration if supported
 */
export function triggerHaptic(pattern = [200, 80, 200]) {
  const state = getState();
  if (!state.hapticsEnabled) return;

  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch (e) {}
  }
}

function tickRestTimer() {
  const remaining = getRestTimeRemaining();
  onRestTickCallback?.(remaining);
  if (remaining > 0) return;
  const callback = onRestCompleteCallback;
  stopRestTimer();
  playChime();
  triggerHaptic([250, 100, 250, 100, 400]);
  callback?.();
}

export function startRestTimer(seconds, onTick, onComplete) {
  const duration = Number.isFinite(seconds) && seconds > 0 ? seconds : 90;
  return resumeSavedRestTimer({ deadline: Date.now() + duration * 1000 }, onTick, onComplete, true);
}

export function resumeSavedRestTimer(snapshot, onTick, onComplete, unlockAudio = false) {
  stopRestTimer();
  if (!snapshot) return false;
  if (Number.isFinite(snapshot.pausedSeconds) && snapshot.pausedSeconds > 0) {
    pausedSeconds = snapshot.pausedSeconds;
    isRestPaused = true;
  } else if (Number.isFinite(snapshot.deadline) && snapshot.deadline > Date.now()) {
    restDeadline = snapshot.deadline;
  } else {
    return false;
  }
  onRestTickCallback = onTick;
  onRestCompleteCallback = onComplete;
  // Unlock audio during the tap that starts the timer.
  if (unlockAudio) unlockRestAudio();
  restTimerInterval = setInterval(() => {
    if (!isRestPaused) tickRestTimer();
  }, 250);
  tickRestTimer();
  return true;
}

export function getRestTimerSnapshot() {
  if (!isRestTimerRunning()) return null;
  return isRestPaused ? { pausedSeconds } : { deadline: restDeadline };
}

export function togglePauseRestTimer() {
  if (!isRestTimerRunning()) return false;
  if (isRestPaused) {
    restDeadline = Date.now() + pausedSeconds * 1000;
    unlockRestAudio();
  } else {
    pausedSeconds = getRestTimeRemaining();
    if (pausedSeconds === 0) { tickRestTimer(); return false; }
  }
  isRestPaused = !isRestPaused;
  return isRestPaused;
}

export function adjustRestTimer(deltaSeconds) {
  if (!isRestTimerRunning()) return;
  if (isRestPaused) pausedSeconds = Math.max(0, pausedSeconds + deltaSeconds);
  else restDeadline += deltaSeconds * 1000;
  tickRestTimer();
}

export function stopRestTimer() {
  clearInterval(restTimerInterval);
  restTimerInterval = null;
  restDeadline = 0;
  pausedSeconds = 0;
  isRestPaused = false;
  onRestTickCallback = null;
  onRestCompleteCallback = null;
}

export function isRestTimerRunning() {
  return restTimerInterval !== null;
}

export function isRestTimerPaused() {
  return isRestPaused;
}

export function getRestTimeRemaining() {
  return isRestPaused ? pausedSeconds : Math.max(0, Math.ceil((restDeadline - Date.now()) / 1000));
}

export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
