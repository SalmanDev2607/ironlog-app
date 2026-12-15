// Deterministic workout planning for the offline app.
import { DEFAULT_EXERCISES, getLocalDate, getScheduledWorkout } from './exercises.js';

export const PLAN_EQUIPMENT = { gym: 'Full gym', dumbbells: 'Dumbbells', bodyweight: 'No equipment' };
export const PLAN_GOALS = { gain: 'Build muscle', strength: 'Get stronger', lose: 'Lose fat', both: 'Build muscle and lose fat' };
export const PLAN_STYLES = { balanced: 'No preference', machines: 'Machines and cables', free: 'Free weights', bodyweight: 'Bodyweight first' };
export const PLAN_FOCUSES = {
  balanced: { label: 'Balanced training', muscles: [] },
  upper: { label: 'Chest, back and shoulders', muscles: ['chest', 'back', 'shoulders'] },
  lower: { label: 'Glutes and legs', muscles: ['glutes', 'quads', 'hamstrings'] },
  arms: { label: 'Arms', muscles: ['biceps', 'triceps'] },
  core: { label: 'Core', muscles: ['abs'] }
};
export const PLAN_MINUTES = [20, 30, 45, 60, 75];
export const DEFAULT_PLAN = { days: [1, 3, 5], equipment: 'gym', minutes: 45, avoid: [] };

const MACHINE_MOVEMENTS = new Set(('cmp cfly pck lhc lt cr sao clr csr lat_kneel fp cable_lr rrf up_row preacher cable_curl pd rope_ext kickback lp hack_sq le lc cable_kick abductor cf seated_cf leg_press_cf donkey_cf cc woodchopper').split(' '));
const TECHNICAL_MOVEMENTS = new Set(['pu_pull', 'cdp', 'fsq', 'dl', 'sl_deadlift', 'good_morning', 'nordic', 'pike_pushup']);
const PROGRESSION_STEPS = new Set(['reps', 'advance', 'ease']);

const MOVEMENTS = {
  knee: {
    gym: ['lp', 'sq', 'goblet', 'hack_sq', 'fsq', 'b_split', 'lunge', 'air_squat', 'reverse_lunge'],
    dumbbells: ['goblet', 'lunge', 'air_squat', 'reverse_lunge'], bodyweight: ['air_squat', 'reverse_lunge']
  },
  hinge: {
    gym: ['db_rdl', 'rd', 'lc', 'glute_bridge', 'dl', 'sl_deadlift', 'heel_walkout'],
    dumbbells: ['db_rdl', 'glute_bridge', 'heel_walkout'], bodyweight: ['glute_bridge', 'heel_walkout']
  },
  press: {
    gym: ['cmp', 'bp', 'dbp', 'pu', 'ip', 'ibp', 'dec_bp', 'db_floor_press', 'knee_pushup'],
    dumbbells: ['db_floor_press', 'pu', 'knee_pushup'], bodyweight: ['knee_pushup', 'pu']
  },
  pull: {
    gym: ['cr', 'lt', 'csr', 'br', 'tbr', 'dbr', 'clr', 'lat_kneel', 'pu_pull', 'db_braced_row', 'prone_w', 'reverse_snow_angel'],
    dumbbells: ['db_braced_row', 'prone_w', 'reverse_snow_angel'], bodyweight: ['prone_w', 'reverse_snow_angel']
  },
  pullExtra: {
    gym: ['lt', 'sao', 'cr', 'lat_kneel', 'pu_pull'],
    dumbbells: ['db_braced_row'], bodyweight: ['reverse_snow_angel', 'prone_w']
  },
  shoulder: {
    gym: ['dsp', 'lr', 'cable_lr', 'sp', 'fp', 'ar', 'rrf', 'shrug', 'up_row', 'fr', 'pike_pushup'],
    dumbbells: ['lr', 'fr', 'pike_pushup'], bodyweight: ['pike_pushup', 'prone_w']
  },
  glute: {
    gym: ['ht', 'abductor', 'glute_bridge', 'cable_kick', 'step_up'],
    dumbbells: ['glute_bridge', 'lunge'], bodyweight: ['glute_bridge', 'reverse_lunge']
  },
  calf: {
    gym: ['seated_cf', 'leg_press_cf', 'floor_calf_raise', 'cf', 'donkey_cf'],
    dumbbells: ['floor_calf_raise'], bodyweight: ['floor_calf_raise']
  },
  core: {
    gym: ['cc', 'dead_bug', 'woodchopper', 'hl', 'dec_crunch', 'r_twist'],
    dumbbells: ['dead_bug', 'r_twist'], bodyweight: ['dead_bug']
  },
  biceps: {
    gym: ['hc', 'cable_curl', 'bc', 'inc_curl', 'preacher', 'conc_curl', 'spider_curl'],
    dumbbells: ['hc'], bodyweight: []
  },
  triceps: {
    gym: ['pd', 'rope_ext', 'oe', 'sk_crusher', 'cgbp', 'kickback', 'tricep_dips'],
    dumbbells: ['oe', 'kickback'], bodyweight: ['knee_pushup']
  },
  chest: {
    gym: ['pck', 'cfly', 'dfly', 'lhc', 'cdp', 'ip'],
    dumbbells: ['db_floor_press', 'pu'], bodyweight: ['pu', 'knee_pushup']
  },
  quads: {
    gym: ['le', 'b_split', 'goblet', 'lunge'],
    dumbbells: ['goblet', 'lunge'], bodyweight: ['air_squat', 'reverse_lunge']
  },
  hamstrings: {
    gym: ['lc', 'db_rdl', 'rd', 'good_morning', 'nordic'],
    dumbbells: ['db_rdl', 'heel_walkout'], bodyweight: ['heel_walkout']
  },
  forearms: {
    gym: ['farmers_walk', 'wc', 'rev_curl', 'rev_wc', 'wrist_roller'],
    dumbbells: ['farmers_walk'], bodyweight: []
  }
};

const FOCUS = {
  full: ['Full body', ['knee', 'press', 'pull', 'hinge'], ['shoulder', 'core', 'calf', 'biceps', 'triceps', 'glute', 'chest', 'pullExtra', 'quads', 'hamstrings', 'forearms']],
  upper: ['Upper body', ['press', 'pull', 'shoulder'], ['biceps', 'triceps', 'core', 'chest', 'pullExtra', 'forearms']],
  lower: ['Lower body', ['knee', 'hinge', 'glute'], ['calf', 'core', 'quads', 'hamstrings']],
  push: ['Push', ['press', 'shoulder', 'triceps'], ['core', 'chest']],
  pull: ['Pull', ['pull', 'biceps'], ['pullExtra', 'core', 'forearms']]
};
const PLAN_EXERCISE_IDS = new Set(Object.values(MOVEMENTS).flatMap(slot => Object.values(slot).flat()));

export function normalizePlan(value) {
  if (!value || !Array.isArray(value.days)) return null;
  const days = [...new Set(value.days)].filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (!days.length || days.length > 6 || !Object.hasOwn(PLAN_EQUIPMENT, value.equipment) || !PLAN_MINUTES.includes(value.minutes)) return null;
  const avoid = Array.isArray(value.avoid) ? [...new Set(value.avoid)].filter(id => PLAN_EXERCISE_IDS.has(id)).sort() : [];
  const plan = { days, equipment: value.equipment, minutes: value.minutes, avoid };
  if (value.style !== 'balanced' && Object.hasOwn(getPlanStyles(plan.equipment), value.style)) plan.style = value.style;
  const favorites = Array.isArray(value.favorites)
    ? [...new Set(value.favorites)].filter(id => PLAN_EXERCISE_IDS.has(id) && !avoid.includes(id)).sort()
    : [];
  if (favorites.length) plan.favorites = favorites;
  if (value.source === 'own') plan.source = 'own';
  return plan;
}

export function getPlanExerciseOptions(equipment) {
  return [...new Set(Object.values(MOVEMENTS).flatMap(slot => slot[equipment] || []))]
    .sort((a, b) => DEFAULT_EXERCISES[a].name.localeCompare(DEFAULT_EXERCISES[b].name));
}

export function getPlanGoal(profile) {
  return Object.hasOwn(PLAN_GOALS, profile?.o) ? profile.o : 'both';
}

export function getPlanStyles(equipment) {
  if (equipment === 'gym') return PLAN_STYLES;
  const { balanced, free, bodyweight } = PLAN_STYLES;
  return equipment === 'dumbbells' ? { balanced, free, bodyweight } : { balanced };
}

export function getPlanFocus(priorities = []) {
  return Object.keys(PLAN_FOCUSES).find(key => {
    const muscles = PLAN_FOCUSES[key].muscles;
    return priorities.length === muscles.length && muscles.every(muscle => priorities.includes(muscle));
  }) || 'custom';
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

function getRecentWorkingSets(sessions, date) {
  const cutoff = new Date(date);
  cutoff.setDate(cutoff.getDate() - 42);
  const first = getLocalDate(cutoff);
  const last = getLocalDate(date);
  const recent = (sessions || []).filter(session => session.d >= first && session.d <= last)
    .sort((a, b) => b.d.localeCompare(a.d) || (b.start || 0) - (a.start || 0));
  const history = new Map();
  for (const session of recent) {
    const exercises = new Map();
    for (const set of session.sets) {
      if (set.type === 'warmup' || !PLAN_EXERCISE_IDS.has(set.ex) || (history.get(set.ex)?.length || 0) >= 2) continue;
      if (!exercises.has(set.ex)) exercises.set(set.ex, []);
      exercises.get(set.ex).push(set);
    }
    for (const [id, sets] of exercises) {
      if (!history.has(id)) history.set(id, []);
      history.get(id).push(sets);
    }
  }
  return history;
}

function nextRepTarget(target, history) {
  const [last, previous] = history || [];
  const required = Math.min(2, target.sets);
  if (!last || last.length < required) return null;
  const load = last[0].w;
  if (target.bodyweight !== (load === 0) || last.some(set => set.w !== load)) return null;
  const twoAtLoad = previous?.length >= required && previous.every(set => set.w === load);
  const weakest = Math.min(...last.map(set => set.r));
  if (twoAtLoad && weakest >= target.max && previous.every(set => set.r >= target.max)) {
    return { step: 'advance', reps: target.bodyweight ? target.max : target.min };
  }
  if (twoAtLoad && last.every(set => set.r < target.min) && previous.every(set => set.r < target.min)) {
    return { step: 'ease', reps: target.min };
  }
  return weakest >= target.min && weakest < target.max ? { step: 'reps', reps: weakest + 1 } : null;
}

function movementStyle(id, equipment) {
  if (equipment === 'bodyweight' || DEFAULT_EXERCISES[id].weightFactor === 0 || id === 'glute_bridge') return 'bodyweight';
  if (equipment === 'gym' && MACHINE_MOVEMENTS.has(id)) return 'machines';
  return 'free';
}

function buildPlanDay(plan, profile, focus, index, variation, history) {
  const [name, required, optional] = FOCUS[focus];
  const novice = profile?.l === 'b';
  const goal = getPlanGoal(profile);
  const priorities = new Set(profile?.pri);
  const favorites = new Set(plan.favorites);
  const exclusions = new Set(plan.avoid);
  const targets = {};
  let seconds = 4 * 60; // warm-up allowance
  const limit = plan.minutes * 60;
  const plannedActivity = goal === 'lose' && plan.minutes >= 30 ? 10 : 0;
  const strengthLimit = limit - plannedActivity * 60;
  const volumeReserve = goal === 'gain' ? (novice ? 100 : 195) : goal === 'strength' ? 100 : 0;
  let accessories = 0;

  const score = id => {
    const exercise = DEFAULT_EXERCISES[id];
    const practice = history.get(id)?.length || 0;
    const unfamiliar = novice && !practice && TECHNICAL_MOVEMENTS.has(id);
    const muscleFit = priorities.has(exercise.primary) ? 8 : exercise.secondary.some(muscle => priorities.has(muscle)) ? 1 : 0;
    return (favorites.has(id) ? 12 : 0) + muscleFit +
      (movementStyle(id, plan.equipment) === plan.style ? 4 : 0) + practice - (unfamiliar ? 3 : 0);
  };
  const candidates = slot => {
    const pool = MOVEMENTS[slot][plan.equipment].filter(id => !exclusions.has(id));
    // Keep beginner movements stable so there is a consistent baseline to practice.
    const offset = novice || pool.length === 0 ? 0 : (variation + Number(slot === 'press' && plan.equipment === 'bodyweight')) % pool.length;
    return [...pool.slice(offset), ...pool.slice(0, offset)].sort((a, b) => score(b) - score(a));
  };
  const add = (id, main) => {
    if (!id) return false;
    const bodyweight = plan.equipment === 'bodyweight' || DEFAULT_EXERCISES[id].weightFactor === 0 ||
      (id === 'glute_bridge' && plan.style === 'bodyweight');
    const strengthWork = main && goal === 'strength' && !bodyweight;
    const rest = main && strengthLimit >= 30 * 60 ? (strengthWork && !novice ? 120 : 90) : 60;
    // One transition per movement and rest between working sets.
    const fullCost = 2 * 45 + rest + 45;
    const interest = favorites.has(id) || priorities.has(DEFAULT_EXERCISES[id].primary);
    const normalLimit = main ? strengthLimit : strengthLimit - volumeReserve;
    const sets = seconds + fullCost <= normalLimit ? 2
      : (main || interest) && seconds + 90 <= strengthLimit ? 1 : 0;
    if (!sets) return false;
    targets[id] = {
      sets,
      min: strengthWork ? (novice ? 6 : 5) : main ? (novice ? 8 : 6) : 10,
      max: strengthWork ? (novice ? 10 : 8) : main ? 12 : 15,
      rest,
      bodyweight
    };
    seconds += sets === 2 ? fullCost : 90;
    return true;
  };

  for (const slot of required) add(candidates(slot).find(id => !Object.hasOwn(targets, id)), true);
  const accessoriesByInterest = optional.map(slot => candidates(slot))
    .sort((a, b) => (b[0] ? score(b[0]) : -1) - (a[0] ? score(a[0]) : -1));
  for (const pool of accessoriesByInterest) {
    if (accessories >= (novice ? 2 : 3)) break;
    if (add(pool.find(id => !Object.hasOwn(targets, id)), false)) accessories++;
  }

  // Add volume to the chosen training priorities within the time budget.
  const ordered = Object.keys(targets).sort((a, b) =>
    Number(priorities.has(DEFAULT_EXERCISES[b].primary)) - Number(priorities.has(DEFAULT_EXERCISES[a].primary)) ||
    Number(favorites.has(b)) - Number(favorites.has(a)));
  let addedSets = 0;
  for (const id of ordered) {
    const target = targets[id];
    const priority = priorities.has(DEFAULT_EXERCISES[id].primary);
    const allowed = goal === 'gain' ? (!novice || addedSets < 1)
      : goal === 'strength' ? (target.min <= 6 && (!novice || addedSets < 1))
      : goal === 'both' && priority && !novice;
    const cost = 45 + target.rest;
    if (!allowed || seconds + cost > strengthLimit) continue;
    target.sets++;
    addedSets++;
    seconds += cost;
  }

  const ids = Object.keys(targets);
  for (const id of ids) {
    const next = nextRepTarget(targets[id], history.get(id));
    if (next) targets[id].next = next;
  }
  const activity = ids.length && plannedActivity && seconds + plannedActivity * 60 <= limit ? plannedActivity : 0;
  return {
    name: `${name} · Day ${index + 1}`,
    ids, targets, activity,
    minutes: ids.length ? Math.ceil(seconds / 60) + activity : 0
  };
}

export function getPersonalizedWeek(state, date = new Date()) {
  const plan = normalizePlan(state.plan);
  if (!plan || !state.p) return [];
  const split = sessionSplit(plan.days);
  const history = getRecentWorkingSets(state.s, date);
  return plan.days.map((day, index) => {
    const focus = split[index];
    const variation = split.slice(0, index).filter(item => item === focus).length;
    return { day, ...buildPlanDay(plan, state.p, focus, index, variation, history) };
  });
}

export function describePlanProgression(target) {
  const next = target?.next;
  if (!next) return '';
  if (next.step === 'reps') return `Next target: ${next.reps} reps at your last working weight, if you can keep good form.`;
  if (next.step === 'ease') return target.bodyweight
    ? 'You were below the rep range in your last two sessions. Try fewer reps or an easier variation while you build up.'
    : `You were below the rep range in your last two sessions. Consider a lighter weight and aim for ${next.reps} controlled reps.`;
  return target.bodyweight
    ? 'You reached the top of the range twice. If those sets felt controlled, try a harder variation.'
    : `You reached the top of the range twice. If those sets felt controlled, try your smallest weight increase and aim for ${next.reps} reps.`;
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
  const planDay = getPersonalizedWeek(state, date).find(session => session.day === date.getDay());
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
  ).map(([id, { sets, min, max, rest, bodyweight, next }]) => [id, {
    sets, min, max, rest, bodyweight,
    ...(PROGRESSION_STEPS.has(next?.step) && Number.isInteger(next.reps) && next.reps >= min && next.reps <= max
      ? { next: { step: next.step, reps: next.reps } } : {})
  }]));
}
