import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {applyProgram, cleanProgram, routineWeek, exportRoster, summaryForWeek, levels, newId, validId} from './program.mjs';
import {normalizeState} from '../js/state.js';
import {PLAN_FOCUSES,PLAN_GOALS,PLAN_EQUIPMENT,PLAN_MINUTES,getTrainingSchedule} from '../js/planner.js';
import {build} from './build.cjs';
import {resolvePublicAsset} from '../server.js';

const settings = {goal:'gain',focus:'balanced',level:'b',equipment:'gym',days:[1,3,5],minutes:45};
const draft = {...settings,week:routineWeek(settings)};
const id = newId();
test('Flag defaults closed and pilot assets are absent from every normal entry point',()=>{
  const initial = process.env.IRONLOG_COACHING;
  try {
    for (const flag of [undefined,'0','true','yes',' 1']) {
      if(flag == null) delete process.env.IRONLOG_COACHING;
      else process.env.IRONLOG_COACHING=flag;
      assert.throws(()=>build(), /Coaching disabled/);
    }
  } finally {
    if(initial === undefined) delete process.env.IRONLOG_COACHING;
    else process.env.IRONLOG_COACHING=initial;
  }
  for (const url of ['/coach.html','/_coach/coach.html','/_coach/app.mjs','/_coach/flag.mjs','/_coach/permissions.rules']) assert.equal(resolvePublicAsset(url),null);
  for (const file of ['index.html','standalone.html','sw.js','js/app.js','js/firebase.js','firestore.rules','firebase.json'])
    assert.doesNotMatch(readFileSync(new URL('../'+file,import.meta.url),'utf8'), /coachAccess|coachLinks|_coach\/|coach\.html|IRONLOG_COACHING/);
});

test('Enabled local build is emulator-only and the sales demo contains no Firebase adapter',()=>{
  const {dir,output}=build();
  const source = name=>readFileSync(join(output,name),'utf8');
  assert.match(source('js/firebase-config.js'),/demo-ironlog/);
  assert.doesNotMatch(source('js/firebase-config.js'),/ironlog-app-178a8|AIza/);
  assert.match(source('js/app.js'),/My coaches/);
  assert.match(source('sw.js'),/ironlog-coach-1-v/);
  assert.match(source('privacy.html'),/Private coaching pilot/);
  assert(!existsSync(join(output,'web-config.json')));
  assert.deepEqual(readdirSync(join(output,'_coach')).sort(),['app.mjs','demo.mjs','flag.mjs','program.mjs','store.mjs','style.css']);
  assert.doesNotMatch(readFileSync(join(dir,'IronLog-Coach-Demo.html'),'utf8'),/import\(|firebase-firestore|firebaseapp\.com|AIza|fake-emulator-key/);
  assert(!JSON.parse(readFileSync(join(dir,'firebase.json'))).hosting);
});

test('5,400 plans round-trip across goals, experience, equipment, focus, time and weekly frequency',()=>{
  let count=0;
  for(const goal of Object.keys(PLAN_GOALS)) for(const level of Object.keys(levels)) for(const equipment of Object.keys(PLAN_EQUIPMENT))
    for(const focus of Object.keys(PLAN_FOCUSES)) for(const minutes of PLAN_MINUTES) for(let length=1;length<=6;length++) {
      const options={goal,level,equipment,focus,minutes,days:[1,2,3,4,5,0].slice(0,length)};
      const p=cleanProgram({...options,week:routineWeek(options)});
      const s=normalizeState(applyProgram(normalizeState({}),id,p));
      assert.equal(p.week.length,length);
      for(const day of p.week) {
        const date=new Date(2026,11,13+day.day,12);
        const [name,ids,plan]=getTrainingSchedule(s,date);
        assert.equal(day.name,name);
        assert.deepEqual(ids,day.moves.map(m=>m.id));
        for(const { id:exercise,...target } of day.moves) {
          const {bodyweight,...saved}=plan.targets[exercise];
          assert.deepEqual(saved,target);
          if(equipment==='bodyweight') assert(bodyweight);
        }
      }
      count++;
    }
  assert.equal(count,5400);
});

test('Protect active sessions and existing routines, strip unshared fields, reject malformed plans',()=>{
  const s=normalizeState({p:{l:'a',o:'strength'},routines:{routine_test:{name:'Mine',exerciseIds:['lp']}}});
  const patch=applyProgram(s,id,draft);
  assert.equal(patch.p.o,'strength');
  assert.equal(patch.routines.routine_test.name,'Mine');
  assert(!('s' in patch || 'm' in patch || 'w' in patch));
  assert.throws(()=>applyProgram({...s,a:{start:1}},id,draft), /active workout/);
  assert.throws(()=>applyProgram(s,'../',draft));
  assert(!validId(null) && !validId('x'.repeat(32)) && validId(id));
  const clean=cleanProgram({...draft,alias:'Secret',note:'Private',memberId:'1234'});
  assert(!('alias' in clean || 'note' in clean || 'memberId' in clean));
  for(const obj of [{week:[]},{week:[draft.week[0],draft.week[0]]},{goal:'__proto__'},{equipment:'bad'},{minutes:0}])
    assert.throws(()=>cleanProgram({...draft,...obj}));
  for(const move of [{id:'__proto__'},{sets:0},{min:7,max:4},{rest:601},{sets:2.4}]) {
    const p=structuredClone(draft);
    Object.assign(p.week[0].moves[0],move);
    assert.throws(()=>cleanProgram(p));
  }
});

test('The check-in uses local dates and only completed working sets in the last seven calendar days',()=>{
  const work={ex:'lp',w:40,r:10};
  const s=normalizeState({s:['2026-11-30','2026-12-01','2026-12-04','2026-12-07','2026-12-08'].map((d,i)=>({
    d,n:'test',start:i+1,sets:[{...work,type:'warmup'},{...work,done:false},...(i===2?[]:[work])]
  }))});
  assert.deepEqual(summaryForWeek(s.s,new Date(2026,11,7,0,5)),{from:'2026-12-01',through:'2026-12-07',sessions:2,sets:2});
});

test('Export escapes formulas and quotes, omits notes, identities and invitation tokens',()=>{
  const csv = exportRoster([{alias:' =1+"2"',note:'Secret',memberId:id,id,report:{note:'Private'}}]);
  assert.match(csv,/"' =1\+""2"""/);
  assert(!csv.includes(id) && !csv.includes('Secret') && !csv.includes('Private'));
});
