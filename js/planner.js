// Deterministic workout planning for the offline app.
import { DEFAULT_EXERCISES, getLocalDate, getScheduledWorkout } from './exercises.js';

export const PLAN_EQUIPMENT = { gym: 'Full gym', dumbbells: 'Dumbbells', bodyweight: 'No equipment' };
export const PLAN_GOALS = { gain: 'Build muscle', lose: 'Lose fat', both: 'Build muscle and lose fat' };
export const PLAN_MINUTES = [20, 30, 45, 60, 75];
export const DEFAULT_PLAN = { days: [1, 3, 5], equipment: 'gym', minutes: 45, avoid: [] };

const MOVEMENTS = {
  knee: {
    gym: ['lp', 'sq', 'goblet', 'le'], dumbbells: ['goblet', 'lunge'], bodyweight: ['air_squat', 'reverse_lunge']
  },
  hinge: {
    gym: ['db_rdl', 'rd', 'lc', 'glute_bridge'], dumbbells: ['db_rdl', 'glute_bridge'], bodyweight: ['glute_bridge', 'heel_walkout']
  },
  press: {
    gym: ['cmp', 'bp', 'dbp', 'pu'], dumbbells: ['db_floor_press', 'pu'], bodyweight: ['knee_pushup', 'pu']
  },
  pull: {
    gym: ['cr', 'lt', 'csr', 'br'], dumbbells: ['db_braced_row'], bodyweight: ['prone_w', 'reverse_snow_angel']
  },
  pullExtra: {
    gym: ['lt', 'sao', 'cr'], dumbbells: [], bodyweight: ['reverse_snow_angel', 'prone_w']
  },
  shoulder: {
    gym: ['dsp', 'lr', 'cable_lr'], dumbbells: ['lr', 'fr'], bodyweight: ['pike_pushup', 'prone_w']
  },
  glute: {
    gym: ['ht', 'abductor', 'glute_bridge'], dumbbells: ['glute_bridge', 'lunge'], bodyweight: ['glute_bridge', 'reverse_lunge']
  },
  calf: {
    gym: ['seated_cf', 'leg_press_cf', 'floor_calf_raise'], dumbbells: ['floor_calf_raise'], bodyweight: ['floor_calf_raise']
  },
  core: {
    gym: ['cc', 'dead_bug'], dumbbells: ['dead_bug'], bodyweight: ['dead_bug']
  },
  biceps: {
    gym: ['hc', 'cable_curl'], dumbbells: ['hc'], bodyweight: []
  },
  triceps: {
    gym: ['pd', 'rope_ext'], dumbbells: ['oe'], bodyweight: ['knee_pushup']
  }
};

const FOCUS = {
  full: ['Full body', ['knee', 'press', 'pull', 'hinge'], ['shoulder', 'core', 'calf', 'biceps', 'triceps', 'glute']],
  upper: ['Upper body', ['press', 'pull', 'shoulder'], ['biceps', 'triceps', 'core']],
  lower: ['Lower body', ['knee', 'hinge', 'glute'], ['calf', 'core']],
  push: ['Push', ['press', 'shoulder', 'triceps'], ['core']],
  pull: ['Pull', ['pull', 'biceps'], ['pullExtra', 'core']]
};
const PLAN_EXERCISE_IDS = new Set(Object.values(MOVEMENTS).flatMap(slot => Object.values(slot).flat()));

export function normalizePlan(value) {
  if (!value || !Array.isArray(value.days)) return null;
  const days = [...new Set(value.days)].filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (!days.length || days.length > 6 || !Object.hasOwn(PLAN_EQUIPMENT, value.equipment) || !PLAN_MINUTES.includes(value.minutes)) return null;
  const avoid = Array.isArray(value.avoid) ? [...new Set(value.avoid)].filter(id => PLAN_EXERCISE_IDS.has(id)).sort() : [];
  const plan = { days, equipment: value.equipment, minutes: value.minutes, avoid };
  if (value.source === 'own') plan.source = 'own';
  return plan;
}

export function getPlanExerciseOptions(equipment) {
  return [...new Set(Object.values(MOVEMENTS).flatMap(slot => slot[equipment] || []))]
    .sort((a, b) => DEFAULT_EXERCISES[a].name.localeCompare(DEFAULT_EXERCISES[b].name));
}

export function getPlanGoal(profile) {
  return profile?.o === 'lose' || profile?.o === 'gain' ? profile.o : 'both';
}

function sessionSplit(days) {
  const adjacent = days.some((day, index) => (day + 1) % 7 === days[(index + 1) % days.length]);
  if (days.length <= 3 && !adjacent) return days.map(() => 'full');
  if (days.length === 2) return ['upper', 'lower'];
  if (days.length === 3) return ['push', 'pull', 'lower'];
  if (days.length === 4) return ['upper', 'lower', 'upper', 'lower'];
  if (days.length === 5) return ['upper', 'lower', 'push', 'pull', 'lower'];
  return ['push', 'pull', 'lower', 'push', 'pull', 'lower'];
}

function buildPlanDay(plan, profile, focus, index, variation) {
  const [name, required, optional] = FOCUS[focus];
  const novice = profile?.l === 'b';
  const goal = getPlanGoal(profile);
  const priorities = new Set(profile?.pri);
  const exclusions = new Set(plan.avoid);
  const targets = {};
  let seconds = 4 * 60; // warm-up allowance
  const limit = plan.minutes * 60;
  const plannedActivity = goal === 'lose' && plan.minutes >= 30 ? 10 : 0;
  const strengthLimit = limit - plannedActivity * 60;
  const volumeReserve = goal === 'gain' ? (novice ? 135 : 270) : 0;
  let accessories = 0;

  const candidates = slot => {
    const pool = MOVEMENTS[slot][plan.equipment].filter(id => !exclusions.has(id));
    // Keep beginner movements stable so there is a consistent baseline to practice.
    const offset = novice || pool.length === 0 ? 0 : (variation + Number(slot === 'press' && plan.equipment === 'bodyweight')) % pool.length;
    return [...pool.slice(offset), ...pool.slice(0, offset)].sort((a, b) =>
      Number(priorities.has(DEFAULT_EXERCISES[b].primary)) - Number(priorities.has(DEFAULT_EXERCISES[a].primary)));
  };
  const preferred = optional.slice().sort((a, b) =>
    Number(candidates(b).some(id => priorities.has(DEFAULT_EXERCISES[id].primary))) -
    Number(candidates(a).some(id => priorities.has(DEFAULT_EXERCISES[id].primary))));

  for (const slot of [...required, ...preferred]) {
    const main = required.includes(slot);
    if (!main && accessories >= (novice ? 2 : 3)) continue;
    const pool = candidates(slot);
    const id = pool.find(option => !Object.hasOwn(targets, option));
    if (!id) continue;
    const rest = main && plan.minutes >= 30 && !(plannedActivity && plan.minutes === 30) ? 90 : 60;
    const cost = 2 * (45 + rest) + 30;
    if (seconds + cost > (main ? limit : strengthLimit - volumeReserve)) continue;
    targets[id] = {
      sets: 2,
      min: main ? (novice ? 8 : 6) : 10,
      max: main ? 12 : 15,
      rest,
      bodyweight: plan.equipment === 'bodyweight' || DEFAULT_EXERCISES[id].weightFactor === 0
    };
    if (!main) accessories++;
    seconds += cost;
  }

  // Add volume to the chosen training priorities within the time budget.
  const ordered = Object.keys(targets).sort((a, b) =>
    Number(priorities.has(DEFAULT_EXERCISES[b].primary)) - Number(priorities.has(DEFAULT_EXERCISES[a].primary)));
  let addedSets = 0;
  for (const id of ordered) {
    const target = targets[id];
    const priority = priorities.has(DEFAULT_EXERCISES[id].primary);
    const allowed = goal === 'gain' ? (!novice || addedSets < 1) : goal === 'both' && priority && !novice;
    const cost = 45 + target.rest;
    if (!allowed || seconds + cost > strengthLimit) continue;
    target.sets++;
    addedSets++;
    seconds += cost;
  }

  const ids = Object.keys(targets);
  const activity = ids.length && plannedActivity && seconds + plannedActivity * 60 <= limit ? plannedActivity : 0;
  return {
    name: `${name} · Day ${index + 1}`,
    ids, targets, activity,
    minutes: ids.length ? Math.ceil(seconds / 60) + activity : 0
  };
}

export function getPersonalizedWeek(state) {
  const plan = normalizePlan(state.plan);
  if (!plan || !state.p) return [];
  const split = sessionSplit(plan.days);
  return plan.days.map((day, index) => {
    const focus = split[index];
    const variation = split.slice(0, index).filter(item => item === focus).length;
    return { day, ...buildPlanDay(plan, state.p, focus, index, variation) };
  });
}

export function getTrainingSchedule(state, date = new Date()) {
  const id = getScheduledRoutineId(state, date);
  if (id) {
    const routine = state.routines[id];
    const workout = [routine.name, routine.exerciseIds];
    if (routine.targets) workout.push({ targets: routine.targets, minutes: 0, activity: 0 });
    return workout;
  }
  const override = state.ov;
  if ((override?.d === getLocalDate(date) && Number.isInteger(override.i)) || !state.plan) return getScheduledWorkout(state, date);
  if (state.plan.source === 'own') return null;
  const planDay = getPersonalizedWeek(state).find(session => session.day === date.getDay());
  return planDay?.ids.length ? [planDay.name, planDay.ids, planDay] : null;
}

export function getScheduledRoutineId(state, date = new Date()) {
  const override = state.ov;
  if (override?.d === getLocalDate(date)) {
    if (Object.hasOwn(state.routines || {}, override.r)) return override.r;
    if (Number.isInteger(override.i)) return null;
  }
  if (state.plan?.source !== 'own') return null;
  const id = state.routineSchedule?.[date.getDay()];
  return Object.hasOwn(state.routines || {}, id) ? id : null;
}

export function cleanPlanTargets(raw, exerciseIds) {
  if (!raw || typeof raw !== 'object') return {};
  const allowed = new Set(exerciseIds);
  return Object.fromEntries(Object.entries(raw).filter(([id, target]) =>
    allowed.has(id) && target &&
    Number.isInteger(target.sets) && target.sets >= 1 && target.sets <= 30 &&
    Number.isInteger(target.min) && Number.isInteger(target.max) && target.min > 0 && target.max >= target.min &&
    target.max <= 100 && Number.isInteger(target.rest) && target.rest >= 5 && target.rest <= 900 &&
    typeof target.bodyweight === 'boolean'
  ).map(([id, { sets, min, max, rest, bodyweight }]) => [id, { sets, min, max, rest, bodyweight }]));
}
