import { newId, dateOffset, routineWeek, cleanProgram, applyProgram } from './program.mjs';

export function sampleStudio() {
  const identity = { studio:'West End Strength', trainer:'Alex' };
  const seed = [
    ['Maya Sen', 0, 'gain', 'lower', 'gym', 'i', [1,3,5], 3, 42, 'On track', 'Friday afternoons work best.', 'Ready to try the new leg day.'],
    ['Daniel Park', -1, 'strength', 'upper', 'dumbbells', 'b', [2,6], 1, 11, 'Hard', 'Check the time available for the second session.', 'Could we shorten the second workout?'],
    ['Keira Patel', 2, 'both', 'core', 'gym', 'i', [1,2,4,6], 0, 0, '', '', ''],
    ['Noah Wilson', 4, 'gain', 'arms', 'gym', 'a', [2,3,5,6], 4, 58, 'Easy', '', 'All four sessions felt comfortable.'],
    ['Riya Shah', 7, 'lose', 'balanced', 'bodyweight', 'b', [1,4], 0, 0, '', '', '']
  ];
  let rows = seed.map(([alias,offset,goal,focus,equipment,level,days,sessions,sets,effort,note,message],i) => {
    const settings = {goal,focus,equipment,level,days,minutes:level === 'b' ? 30 : 45};
    return { ...identity, id:newId(), coachId:'sample', alias, note, due:dateOffset(offset), expires:Date.now()+604800000,
      program:JSON.stringify(cleanProgram({...settings,week:routineWeek(settings)})), revision:1,
      memberId:i === 4 ? null : 'example-' + i, accepted:i === 4 ? 0 : 1,
      report:effort ? { from:dateOffset(-6), through:dateOffset(0), sessions, sets, effort, note:message } : null };
  });
  return {
    identity, uid:'sample',
    roster:async () => rows,
    async save(row, details, plan) {
      const next = row || { ...identity, id:newId(), coachId:'sample', revision:0, accepted:0, expires:Date.now()+604800000 };
      if (!row) rows.push(next);
      Object.assign(next,details);
      if (plan && JSON.stringify(plan) !== next.program) {
        next.program = JSON.stringify(plan);
        next.revision++;
      }
      return next.id;
    },
    async remove(row) { rows = rows.filter(r => r.id !== row.id); },
    // A reversible sales walkthrough. Never load a real member's state.
    async invitation(id) { return rows.find(row=>row.id===id); },
    async claim(row) { row.memberId = 'sample-member'; },
    async adopt(row) {
      applyProgram({},row.id,JSON.parse(row.program));
      row.accepted = row.revision;
    },
    async preview() { return {from:dateOffset(-6),through:dateOffset(0),sessions:2,sets:24}; },
    async report(row,report) { row.report = report; }
  };
}
