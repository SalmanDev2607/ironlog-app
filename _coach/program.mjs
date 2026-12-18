import { DEFAULT_EXERCISES, getLocalDate } from '../js/exercises.js';
import { PLAN_GOALS, PLAN_EQUIPMENT, PLAN_FOCUSES, getPersonalizedWeek, getPlanExerciseOptions, normalizePlan } from '../js/planner.js';

export const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const levels = { b: 'Beginner', i: 'Intermediate', a: 'Advanced' };
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
export const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
export function dateOffset(n, date = new Date()) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + n);
  return getLocalDate(copy);
}
export function routineWeek(settings) {
  const plan = normalizePlan(settings);
  if (!plan || !Object.hasOwn(PLAN_FOCUSES, settings.focus) || !Object.hasOwn(PLAN_GOALS, settings.goal) ||
      !Object.hasOwn(levels, settings.level)) throw Error('Choose one to six training days and a goal.');
  const profile = { o: settings.goal, l: settings.level, pri: PLAN_FOCUSES[settings.focus].muscles };
  return getPersonalizedWeek({ plan, p: profile, s: [] }).map(s => ({
    day: s.day, name: s.name, moves: s.ids.map(id => {
      const { sets, min, max, rest } = s.targets[id];
      return { id, sets, min, max, rest };
    })
  }));
}

// Construct a fresh allowlisted object on both sides of the invitation. No
// personal log, client alias, private note or database key can travel with it.
export function cleanProgram(p) {
  const fail = () => { throw Error('Check the programme, exercises and targets before continuing.'); };
  if (!p || typeof p !== 'object' || !Object.hasOwn(PLAN_GOALS, p.goal) ||
      !Object.hasOwn(PLAN_FOCUSES, p.focus) || !Object.hasOwn(PLAN_EQUIPMENT, p.equipment) ||
      !Object.hasOwn(levels, p.level) || !Array.isArray(p.week) || !p.week.length || p.week.length > 6) fail();
  const plan = normalizePlan({ equipment: p.equipment, minutes: p.minutes, days: p.week.map(d => d?.day) });
  if (!plan || plan.days.length !== p.week.length) fail();
  const options = new Set(getPlanExerciseOptions(p.equipment));
  const week = plan.days.map(day => {
    const d = p.week.find(s => s.day === day);
    if (typeof d.name !== 'string' || !d.name.trim() || !Array.isArray(d.moves) || d.moves.length < 1 || d.moves.length > 12) fail();
    const unique = new Set();
    const moves = d.moves.map(({id, sets, min, max, rest}) => {
      if (typeof id !== 'string' || !options.has(id) || unique.has(id)) throw Error('Choose a different exercise for each row of a workout.');
      if (![sets, min, max, rest].every(Number.isInteger) || sets < 1 || sets > 10 || min < 1 || max < min || max > 60 || rest < 5 || rest > 600) fail();
      unique.add(id);
      return { id, sets, min, max, rest };
    });
    return { day, name: d.name.trim().slice(0,55), moves };
  });
  return { goal: p.goal, focus: p.focus, level: p.level, equipment: plan.equipment, minutes: plan.minutes, week };
}

export function applyProgram(state, linkId, program) {
  if (!validId(linkId)) throw Error('Invalid invitation.');
  if (state.a) throw Error('Finish or discard your active workout before changing schedules.');
  const p = cleanProgram(program);
  const settings = { source: 'own', days: p.week.map(s => s.day), minutes: p.minutes, equipment: p.equipment, avoid: [] };
  const routines = { ...state.routines };
  const routineSchedule = {};
  for (const day of p.week) {
    const key = 'routine_coach_' + linkId + '_' + day.day;
    const targets = {};
    for (const {id, ...target} of day.moves) {
      if (Object.hasOwn(state.customExercises || {}, id)) throw Error('An exercise ID conflicts with a custom exercise.');
      targets[id] = { ...target, bodyweight: p.equipment === 'bodyweight' || DEFAULT_EXERCISES[id].weightFactor === 0 };
    }
    routineSchedule[day.day] = key;
    routines[key] = { name: day.name, exerciseIds: day.moves.map(m => m.id), targets };
  }
  const profile = state.p || { g: 'o', a: null, h: null, w: null, o: p.goal, l: p.level, pri: PLAN_FOCUSES[p.focus].muscles };
  return { p:profile, plan:settings, routines, routineSchedule, ov:null, x:null };
}
export function summaryForWeek(sessions, date = new Date()) {
  const from = dateOffset(-6, date), through = dateOffset(0, date);
  // IronLog persists completed sets without a "done" property.
  const working = t => t.done !== false && t.type !== 'warmup';
  const completed = sessions.filter(s => s.d >= from && s.d <= through && s.sets?.some(working));
  return { from, through, sessions: completed.length,
    sets: completed.reduce((sum,s) => sum + s.sets.filter(working).length,0) };
}
export function exportRoster(rows) {
  const csv = value => {
    const raw = String(value ?? '').replace(/[\r\n\t]/g,' ');
    return '"' + (/^\s*[=+@-]/.test(raw) ? "'" : '') + raw.replace(/"/g,'""') + '"';
  };
  return [['Client','Next review','Status','Latest report through','Workouts','Working sets','Effort'],
    ...rows.map(r => [r.alias,r.due,r.status,r.report?.through,r.report?.sessions,r.report?.sets,r.report?.effort])]
    .map(row => row.map(csv).join(',')).join('\r\n');
}
export function moveName(id) { return DEFAULT_EXERCISES[id]?.name || 'Unknown exercise'; }
