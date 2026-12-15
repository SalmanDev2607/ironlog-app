const assert = require('node:assert/strict');
const { test } = require('node:test');

const planner = import('../js/planner.js');
const stateModule = import('../js/state.js');
const exercises = import('../js/exercises.js');

test('scheduled progression uses the requested date and excludes later workouts', async () => {
  const { DEFAULT_PLAN, getTrainingSchedule } = await planner;
  const state = {
    plan: { ...DEFAULT_PLAN, favorites: ['bp'] },
    p: { o: 'gain', l: 'i', pri: [] },
    s: ['2020-01-05', '2020-01-08'].map((date, index) => ({
      d: date, sets: Array(2).fill({ ex: 'bp', w: 40, r: index ? 11 : 8 })
    }))
  };
  const monday = getTrainingSchedule(state, new Date(2020, 0, 6, 12));
  assert.deepEqual(monday[2].targets.bp.next, { step: 'reps', reps: 9 });
});

test('goal and experience affect the working sets and optional activity', async () => {
  const { DEFAULT_PLAN, getPersonalizedWeek } = await planner;
  const planFor = (goal, level) => getPersonalizedWeek({ plan: DEFAULT_PLAN, p: { o: goal, l: level, pri: [] } })[0];
  const totalSets = day => Object.values(day.targets).reduce((total, target) => total + target.sets, 0);
  assert.ok(totalSets(planFor('gain', 'i')) > totalSets(planFor('lose', 'i')));
  assert.ok(totalSets(planFor('gain', 'i')) > totalSets(planFor('gain', 'b')));
  assert.equal(planFor('lose', 'i').activity, 10);
  assert.equal(planFor('gain', 'i').activity, 0);
  assert.equal(planFor('both', 'i').activity, 0);
  assert.ok(Object.values(planFor('lose', 'i').targets).every(target => target.sets === 2));
});

test('plans honor equipment, excluded exercises, available days, and session length', async () => {
  const { DEFAULT_PLAN, PLAN_EQUIPMENT, PLAN_GOALS, PLAN_MINUTES, getPlanExerciseOptions, getPersonalizedWeek, getTrainingSchedule } = await planner;
  const { DEFAULT_EXERCISES } = await exercises;
  for (const equipment of Object.keys(PLAN_EQUIPMENT)) {
    const allowed = getPlanExerciseOptions(equipment);
    assert.ok(allowed.every(id => Object.hasOwn(DEFAULT_EXERCISES, id)));
    for (const minutes of PLAN_MINUTES) {
      for (const days of [[1], [0, 1], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5, 6]]) {
        for (const o of Object.keys(PLAN_GOALS)) {
          const state = { plan: { equipment, minutes, days, avoid: [allowed[0]] }, p: { o, l: 'b', pri: ['shoulders'] } };
          const week = getPersonalizedWeek(state);
          assert.equal(week.length, days.length);
          for (const day of week) {
            assert.ok(days.includes(day.day));
            assert.ok(day.ids.length > 0);
            assert.ok(day.minutes <= minutes);
            assert.equal(new Set(day.ids).size, day.ids.length);
            assert.ok(day.ids.every(id => allowed.includes(id) && id !== allowed[0]));
            if (equipment === 'bodyweight') assert.ok(Object.values(day.targets).every(target => target.bodyweight));
          }
        }
      }
    }
  }
  const monday = new Date(2026, 11, 7, 12);
  const tuesday = new Date(2026, 11, 8, 12);
  const state = { plan: DEFAULT_PLAN, p: { o: 'both', l: 'b', pri: [] } };
  assert.ok(getTrainingSchedule(state, monday)[2]);
  assert.equal(getTrainingSchedule(state, tuesday), null);
  assert.equal(getTrainingSchedule({ ...state, ov: { d: '2026-12-08', i: 1 } }, tuesday)[0], 'Pull A');
  assert.equal(getTrainingSchedule({ ...state, ov: { d: '2026-12-07', i: -1 } }, monday), null);
  assert.equal(getTrainingSchedule({ ...state, plan: null }, monday)[0], 'Push A');
});

test('priority muscles affect the generated exercise list within the time budget', async () => {
  const { DEFAULT_PLAN, PLAN_FOCUSES, getPersonalizedWeek } = await planner;
  const { DEFAULT_EXERCISES } = await exercises;
  const plan = { ...DEFAULT_PLAN, minutes: 30 };
  const week = pri => getPersonalizedWeek({ plan, p: { o: 'both', l: 'b', pri } });
  const baseline = week([]);
  const arms = week(PLAN_FOCUSES.arms.muscles);
  const lower = week(PLAN_FOCUSES.lower.muscles);
  const primarySets = (days, muscles) => days.reduce((sum, day) =>
    sum + day.ids.filter(id => muscles.includes(DEFAULT_EXERCISES[id].primary))
      .reduce((subtotal, id) => subtotal + day.targets[id].sets, 0), 0);
  assert.ok(primarySets(arms, ['biceps', 'triceps']) > primarySets(baseline, ['biceps', 'triceps']));
  assert.ok(primarySets(lower, ['glutes', 'quads', 'hamstrings']) > primarySets(arms, ['glutes', 'quads', 'hamstrings']));
  assert.notDeepEqual(arms[0].ids, lower[0].ids);
  assert.ok([...arms, ...lower].every(day => day.minutes <= 30 && day.ids.some(id => DEFAULT_EXERCISES[id].primary === 'back')));
});

test('training style and favorite exercises change selection while exclusions take precedence', async () => {
  const { DEFAULT_PLAN, getPersonalizedWeek, normalizePlan } = await planner;
  const day = changes => getPersonalizedWeek({
    plan: { ...DEFAULT_PLAN, ...changes }, p: { o: 'gain', l: 'b', pri: [] }
  })[0];
  assert.ok(day({ style: 'free' }).ids.includes('bp'));
  assert.ok(day({ style: 'machines' }).ids.includes('cmp'));
  assert.ok(day({ style: 'bodyweight' }).ids.includes('air_squat'));
  assert.ok(day({ favorites: ['ip'] }).ids.includes('ip'));
  assert.equal(day({ favorites: ['ip'], avoid: ['ip'] }).ids.includes('ip'), false);
  assert.equal(day({ equipment: 'bodyweight', favorites: ['bp'] }).ids.includes('bp'), false);
  assert.equal(normalizePlan({ ...DEFAULT_PLAN, equipment: 'bodyweight', style: 'machines' }).style, undefined);
  assert.deepEqual(normalizePlan({ ...DEFAULT_PLAN, favorites: ['bp', 'bp', 'invalid'], style: 'free' }).favorites, ['bp']);
});

test('recent comparable sets inform progression and newer or warm-up sets are ignored', async () => {
  const { DEFAULT_PLAN, getPersonalizedWeek } = await planner;
  const date = new Date(2026, 11, 14, 12);
  const day = s => getPersonalizedWeek({
    plan: { ...DEFAULT_PLAN, favorites: ['bp'] }, p: { o: 'gain', l: 'b', pri: [] }, s
  }, date)[0];
  const session = (d, a, b, w = 45) => ({
    d, sets: [{ ex: 'bp', w: 65, r: 22, type: 'warmup' }, { ex: 'bp', w, r: a }, { ex: 'bp', w, r: b }]
  });
  assert.deepEqual(day([session('2026-12-12', 10, 9)]).targets.bp.next, { step: 'reps', reps: 10 });
  assert.deepEqual(day([session('2026-12-12', 12, 12), session('2026-12-10', 12, 13)]).targets.bp.next, { step: 'advance', reps: 8 });
  assert.deepEqual(day([session('2026-12-12', 6, 7), session('2026-12-10', 7, 7)]).targets.bp.next, { step: 'ease', reps: 8 });
  assert.equal(day([session('2026-12-12', 12, 12, 50), session('2026-12-10', 12, 12)]).targets.bp.next, undefined);
  assert.equal(day([session('2026-12-16', 10, 10), session('2026-10-06', 10, 10)]).targets.bp.next, undefined);
  const state = { plan: DEFAULT_PLAN, p: { o: 'gain', l: 'b', pri: [] }, s: [session('2026-12-12', 10, 10)] };
  assert.ok(getPersonalizedWeek(state, date)[0].ids.includes('bp'));
});

test('plan preferences and an active prescription survive backups and cloud merge', async () => {
  const { DEFAULT_PLAN, getPersonalizedWeek, normalizePlan } = await planner;
  const { normalizeState, mergeTrainingStates } = await stateModule;
  assert.equal(normalizePlan({ ...DEFAULT_PLAN, days: [] }), null);
  assert.equal(normalizePlan({ ...DEFAULT_PLAN, days: [0, 1, 2, 3, 4, 5, 6] }), null);
  assert.equal(normalizePlan({ ...DEFAULT_PLAN, equipment: 'invalid' }), null);
  const p = { w: 75, h: 178, o: 'gain', l: 'b', pri: [] };
  const plan = { ...DEFAULT_PLAN, avoid: ['sq', 'sq', 'unknown'], favorites: ['bp'], style: 'free' };
  const day = getPersonalizedWeek({
    plan, p, s: [{ d: '2026-12-12', sets: [{ ex: 'bp', w: 45, r: 9 }, { ex: 'bp', w: 45, r: 9 }] }]
  }, new Date(2026, 11, 14, 12))[0];
  assert.deepEqual(day.targets.bp.next, { step: 'reps', reps: 10 });
  const old = normalizeState({
    p, plan,
    a: { start: Date.now(), n: day.name, exerciseIds: day.ids, sets: [], planDay: day },
    _sync: { plan: 1 }
  });
  const newer = normalizeState({ p, plan: { ...plan, equipment: 'bodyweight' }, _sync: { plan: 2 } });
  assert.deepEqual(old.plan.avoid, ['sq']);
  assert.deepEqual(old.plan.favorites, ['bp']);
  assert.equal(old.plan.style, 'free');
  const merged = mergeTrainingStates(old, newer);
  assert.equal(merged.plan.equipment, 'bodyweight');
  assert.deepEqual(merged.a.planDay.targets, day.targets);
  assert.deepEqual(merged.a.exerciseIds, day.ids);
});

test('an own plan uses recurring routines and respects dated overrides', async () => {
  const { DEFAULT_PLAN, getScheduledRoutineId, getTrainingSchedule } = await planner;
  const { normalizeState, mergeTrainingStates } = await stateModule;
  const monday = new Date(2026, 11, 7, 12);
  const tuesday = new Date(2026, 11, 8, 12);
  const target = { sets: 4, min: 5, max: 5, rest: 150, bodyweight: false };
  const routines = { routine_strength: { name: 'My strength day', exerciseIds: ['bp', 'custom_leg'],
    targets: { custom_leg: target, sq: target } } };
  const plan = { ...DEFAULT_PLAN, source: 'own' };
  const own = normalizeState({ plan, routines, routineSchedule: { 1: 'routine_strength', 9: 'routine_strength', 3: 'invalid' } });
  assert.deepEqual(own.routineSchedule, { 1: 'routine_strength' });
  assert.equal(own.plan.source, 'own');
  assert.equal(getScheduledRoutineId(own, monday), 'routine_strength');
  assert.deepEqual(getTrainingSchedule(own, monday), ['My strength day', ['bp', 'custom_leg'],
    { targets: { custom_leg: target }, minutes: 0, activity: 0 }]);
  assert.equal(getTrainingSchedule(own, tuesday), null);
  assert.equal(getTrainingSchedule({ ...own, routines: {} }, monday), null);
  assert.equal(getTrainingSchedule({ ...own, ov: { d: '2026-12-07', i: -1 } }, monday), null);
  assert.equal(getScheduledRoutineId({ ...own, ov: { d: '2026-12-07', i: 0 } }, monday), null);
  assert.equal(getTrainingSchedule({ ...own, ov: { d: '2026-12-07', i: 0 } }, monday)[0], 'Push A');
  const cloud = normalizeState({ plan, routines, routineSchedule: { 1: 'routine_strength' }, _sync: { plan: 2, routineSchedule: 2 } });
  const merged = mergeTrainingStates(normalizeState({ plan: DEFAULT_PLAN, _sync: { plan: 1 } }), cloud);
  assert.deepEqual(getTrainingSchedule(merged, monday), getTrainingSchedule(own, monday));
});
