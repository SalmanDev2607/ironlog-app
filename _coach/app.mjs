import { enabled, demoOnly, localPilot, googleEnabled, pending } from './flag.mjs';
import { PLAN_GOALS, PLAN_FOCUSES, PLAN_MINUTES, PLAN_EQUIPMENT, getPlanExerciseOptions } from '../js/planner.js';
import { days, levels, routineWeek, cleanProgram, dateOffset, moveName, exportRoster, validId } from './program.mjs';
import { sampleStudio } from './demo.mjs';

if (!enabled) throw Error('Coaching is disabled.');
const qs = selector => document.querySelector(selector);
const main = qs('main');
const notice = qs('#notice');
const params = new URLSearchParams(location.search);
const demo = demoOnly || params.has('demo');
const token = new URLSearchParams(location.hash.slice(1)).get('join');
const member = !!token || params.has('member');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label = (text, cls = '') => `<span class="tag ${cls}">${esc(text)}</span>`;
const btn = (action, text, cls = '', id = '') => `<button type="button" class="${cls}" data-go="${action}" data-id="${esc(id)}">${esc(text)}</button>`;
const input = (title, name, value, attrs = '') => `<label>${title}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const select = (title,name,options,value) => `<label>${title}<select name="${name}">${Object.entries(options).map(([k,v]) =>
  `<option value="${esc(k)}" ${String(value) === k ? 'selected' : ''}>${esc(v.label || v)}</option>`).join('')}</select></label>`;
const dateLabel = value => new Date(value + 'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
const countLabel = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
const today = () => dateOffset(0);
const status = r => !r.coachId ? 'Disconnected' : !r.memberId ? (r.expires <= Date.now() ? 'Expired' : 'Invited') :
  r.accepted === r.revision ? 'Active' : 'Plan pending';
const pill = r => label(status(r),status(r) === 'Active' ? 'green' : 'orange');
const byId = id => rows.find(r => r.id === id);
const planOf = row => cleanProgram(JSON.parse(row.program));
const back = () => btn('roster','← All clients','plain');
let service, account, rows = [], filter = 'All', search = '', selected, draft, details, summary, locked = false;
function message(text = '', error = false) {
  notice.hidden = !text;
  notice.textContent = text;
  notice.className = error ? 'error' : '';
}
function render(html) {
  main.innerHTML = html;
  main.focus({ preventScroll:true });
  scrollTo(0,0);
}
function frame() {
  qs('nav').innerHTML = demo ? label('Demo · Sample data','demo') + btn('reset-demo','Reset','plain') :
    `<a href="./index.html">Workout log</a>${account ? (account.identity ? `<a href="./coach.html${member ? '' : '?member'}">${member ? 'Coach desk' : 'My coaches'}</a>` : '') + btn('logout','Sign out','plain') : ''}`;
  qs('footer').innerHTML = demo ? 'Fictional clients only. Changes last until you reload.' + (demoOnly ? '' : ' <a href="./coach.html">Exit demo</a>') :
    `<span>${localPilot ? 'Local pilot · Test accounts only' : 'IronLog · Private pilot'}${account ? ' · ' + esc(account.email) : ''}</span><a href="./privacy.html">Privacy &amp; data</a>`;
}
function login(mode = 'login') {
  const join = token && validId(token);
  const signup = mode === 'register';
  const reset = mode === 'reset';
  render(`<section class="welcome panel"><div class="cover">
    <small>${member ? 'Member access' : 'IronLog for coaches'}</small>
    <h1>${member ? 'Your training,<br>your choice.' : 'Plan the week.<br>Coach the person.'}</h1>
    <p>${member ? 'Preview a plan before you use it. Share a weekly check-in only when you choose.' : 'Build a programme for each client, review check-ins and see who needs a follow-up.'}</p>
    ${member ? '' : '<a class="button gold" href="?demo">Explore the demo →</a>'}</div>
    <form id="auth"><small>${localPilot ? 'Local test accounts only' : 'Private pilot'}</small>
    <h2>${reset ? 'Reset password' : signup ? 'Create an account' : join ? 'Open invitation' : 'Sign in'}</h2>
    <p>${reset ? 'We’ll send you a reset link.' : member ? 'Use your separate pilot account. Check the trainer’s name before connecting.' : 'Pilot accounts and logs are separate from IronLog. New accounts start as members. Use fictional data.'}</p>
    ${input('Email','email','','type="email" required autocomplete="username"')}
    ${reset ? '' : input('Password','password','',`type="password" minlength="6" required autocomplete="${signup?'new':'current'}-password"`)}
    <button class="primary" name="mode" value="${mode}">${reset ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button>
    ${reset || !googleEnabled ? '' : btn('google','Continue with Google')}
    <div class="row">${mode === 'login' ? btn('register','Create account','plain') + btn('reset','Forgot password?','plain') : btn('login','Back to sign in','plain')}</div>
    </form></section>`);
}

function pendingWorkspace() {
  render(`<section class="welcome panel"><div class="cover">
    <small>IronLog for coaches</small><h1>Plan the week.<br>Coach the person.</h1>
    <p>Build a programme, switch to the member’s view and send a sample check-in.</p>
    <a class="button gold" href="./coach.html?demo">Explore the demo →</a></div>
    <div class="access"><small>Live pilot</small><h2>Try both sides</h2>
    <p>The coaching demo uses fictional clients. Changes reset when you reload.</p>
    <p>Try a workout separately. Your test log stays in this browser and won’t change your main IronLog account.</p>
    <a class="button" href="./index.html">Open workout log</a>
    <hr><p>Account sign-in and private invitations are waiting for Firebase activation.</p>
    </div></section>`);
}

async function roster(open) {
  rows = (await account.roster()).sort((a,b) => a.due.localeCompare(b.due) || a.alias.localeCompare(b.alias));
  if (open && byId(open)) return clientPage(byId(open));
  const {studio,trainer} = account.identity;
  const due = rows.filter(r => r.due <= today()).length;
  const active = rows.filter(r => r.memberId).length;
  render(`<div class="top"><div><small>${esc(studio)} · ${esc(trainer)}</small><h1>Clients</h1></div>
    <div class="row">${rows.length ? btn('export','Export CSV') : ''}${btn('add','+ Add client','primary')}</div></div>
    <div class="stats">${[['All',rows.length,'Total clients'],['Due',due,'Reviews due'],['Connected',active,'Connected'],['Invites',rows.filter(r => r.coachId && !r.memberId).length,'Invitations']].map(([k,n,title]) =>
       `<button data-go="filter" data-id="${k}" aria-pressed="${filter === k}"><strong>${n}</strong>${title}</button>`).join('')}</div>
    <section class="panel roster"><div class="top"><h2 id="result-title">Client list</h2>
    <input id="search" type="search" aria-label="Search clients" placeholder="Search clients" value="${esc(search)}"></div>
    <div id="results"></div></section>`);
  list();
}
function list() {
  const visible = rows.filter(r => (filter === 'All' || (filter === 'Due' && r.due <= today()) ||
    (filter === 'Connected' && r.memberId) || (filter === 'Invites' && r.coachId && !r.memberId)) &&
    r.alias.toLowerCase().includes(search.trim().toLowerCase()));
  qs('#result-title').textContent = ({ All:'Client list', Due:'Reviews due', Connected:'Connected clients', Invites:'Invitations' })[filter];
  qs('#results').innerHTML = visible.length ?
    `<div class="grid titles"><span>Client</span><span>Programme</span><span>Latest check-in</span><span>Next review</span><span>Status</span></div>` +
    visible.map(r => {
      const p = r.program ? planOf(r) : null;
      return `<button class="grid client" data-go="client" data-id="${r.id}"><span class="person"><b>${esc(r.alias.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase())}</b>${esc(r.alias)}</span>
        <span>${p ? esc(PLAN_GOALS[p.goal]) + '<em>' + countLabel(p.week.length, 'day') + ' · ' + esc(PLAN_EQUIPMENT[p.equipment]) + '</em>' : '—'}</span>
        <span>${r.report ? `${countLabel(r.report.sessions, 'workout')}<em>${esc(r.report.effort)} · ${dateLabel(r.report.through)}</em>` : '<em>No check-in yet</em>'}</span>
        <span class="${r.due <= today() ? 'due' : ''}">${r.due === today() ? 'Today' : dateLabel(r.due)}${r.due < today() ? '<em>Overdue</em>' : ''}</span>
        ${pill(r)}<span class="arrow">→</span></button>`;
    }).join('') : `<div class="empty"><h3>${rows.length ? 'No matches' : 'Start with one client'}</h3>
    <p>${rows.length ? 'Try a different name or filter.' : 'Create their weekly plan, then send a private invitation.'}</p>
    ${rows.length ? btn('clear','Clear filters') : btn('add','Add client','primary')}</div>`;
}
function weekView(p) {
  return `<section class="paper"><small>${esc(PLAN_GOALS[p.goal])} · ${esc(levels[p.level])} · ${esc(PLAN_EQUIPMENT[p.equipment])}</small>
    <h2>Weekly plan</h2><p>${countLabel(p.week.length, 'training day')} · ${esc(PLAN_FOCUSES[p.focus].label)} · ${p.minutes} min target</p>
    ${p.week.map(d => `<article><h3>${days[d.day]} <span>${esc(d.name)}</span></h3>
      ${d.moves.map(m=>`<div class="move"><span>${esc(moveName(m.id))}</span><b>${m.sets} × ${m.min}–${m.max}</b><span>${m.rest}s rest</span></div>`).join('')}</article>`).join('')}
    <p>Use a comfortable load and check technique with your trainer. Stop if a movement hurts.</p></section>`;
}
function checkView(r) {
  return r.report ? `<p>${dateLabel(r.report.from)} – ${dateLabel(r.report.through)}</p>
    <h3>${countLabel(r.report.sessions, 'workout')} · ${countLabel(r.report.sets, 'set')}</h3><p>${esc(r.report.effort)}</p><p>${esc(r.report.note)}</p>` : '<p>No check-in shared yet.</p>';
}
function clientPage(row) {
  selected = row;
  const invite = !row.memberId && row.program && row.expires > Date.now();
  render(`${back()}<div class="top"><div><small>${esc(account.identity.studio)} · ${esc(account.identity.trainer)}</small>
    <h1>${esc(row.alias)}</h1></div><div class="row">${row.program ? btn('print','Print plan') + btn('edit','Edit plan','primary') : ''}</div></div>
    <div class="layout"><aside>
    ${demo ? btn('member-demo','View as member →') : ''}
    <section class="panel">${pill(row)}<h3>${row.memberId ? 'Member connected' : invite ? 'Invite your client' : 'Connection closed'}</h3>
    ${row.memberId ? `<p>Plan version ${row.revision} · ${row.accepted === row.revision ? 'Accepted' : 'Awaiting acceptance'}</p>` :
      invite ? `<p>${demo ? 'Sharing is disabled for fictional clients.' : 'Send privately. The first signed-in recipient can connect. Expires ' + dateLabel(dateOffset(0,new Date(row.expires))) + '.'}</p>${demo ? '' : btn('copy','Copy invite link','primary')}` :
      '<p>Create a new invitation to reconnect.</p>' + btn('renew','New invitation')}</section>
    <section class="panel"><small>Latest check-in</small>${checkView(row)}</section>
    <section class="panel"><small>Trainer only</small><h3>Review · ${dateLabel(row.due)}</h3><p>${esc(row.note) || 'No private note.'}</p>${btn('details','Update review')}</section>
    ${btn('remove','Remove client','danger')}</aside>
    ${row.program ? weekView(planOf(row)) : '<p>This member disconnected. Their plan and check-in are no longer shared.</p>'}</div>`);
}

function editor(onlyDetails = false) {
  const r = selected;
  const p = draft || {goal:'gain',focus:'balanced',level:'b',equipment:'gym',minutes:45};
  const chosen = draft?.week.map(d=>d.day) || [1,3,5];
  const profile = details || r || { due:dateOffset(7) };
  render(`<div class="narrow">${btn('cancel','← Cancel','plain')}<h1>${onlyDetails ? 'Review details' : r ? 'Edit plan' : 'Add client'}</h1>
    <form class="panel" id="${onlyDetails ? 'review' : 'profile'}">
    <small>Trainer only · ${demo ? 'Use fictional names' : 'Use an alias and leave out medical details'}</small>
    <div class="two">${input('Client name or alias','alias',profile.alias,'required maxlength="50" pattern=".*\\S.*" autocomplete="off"')}
      ${input('Next review','due',profile.due,'type="date" min="2000-01-01" max="2099-12-31" required')}</div>
    <label>Private note <textarea name="note" maxlength="500" rows="2">${esc(profile.note)}</textarea></label>
    ${onlyDetails ? '' : `<hr><small>Shared programme</small>
    <div class="two">${select('Goal','goal',PLAN_GOALS,p.goal)}${select('Focus','focus',PLAN_FOCUSES,p.focus)}
      ${select('Experience','level',levels,p.level)}${select('Equipment','equipment',PLAN_EQUIPMENT,p.equipment)}</div>
    <fieldset><legend>Training days · choose 1–6</legend><div class="days">${[1,2,3,4,5,6,0].map(i =>
      `<label><input type="checkbox" name="days" value="${i}" ${chosen.includes(i)?'checked':''}><span>${days[i]}</span></label>`).join('')}</div></fieldset>
    ${select('Time per session','minutes',Object.fromEntries(PLAN_MINUTES.map(n=>[n,n+' minutes'])),p.minutes)}
    <p>Changing training preferences generates a fresh draft. Review the exercises and targets before saving.</p>`}
    <button class="primary">${onlyDetails ? 'Save review' : 'Preview & customise →'}</button></form></div>`);
}
function planEditor() {
  const exercises = Object.fromEntries(getPlanExerciseOptions(draft.equipment).map(id=>[id,moveName(id)]));
  render(`<div class="builder">${btn('preferences','← Preferences','plain')}<small>${esc(details.alias)} · ${esc(PLAN_GOALS[draft.goal])} · ${draft.minutes} min target</small>
    <h1>Review the week</h1><p>Set a rep range for each exercise. Check the session still fits the time available after editing.</p>
    <form id="week">${draft.week.map((d,i)=>`<section class="panel"><h2>${days[d.day]} · ${esc(d.name)}</h2>
      ${d.moves.map((m,j) => `<div class="editmove" data-day="${i}" data-index="${j}">${select('Exercise','id',exercises,m.id)}
        ${[['sets','Sets',10],['min','Min reps',60],['max','Max reps',60],['rest','Rest (s)',600]].map(([key,title,limit])=>
          input(title,key,m[key],`type="number" min="${key==='rest'?5:1}" max="${limit}" required`)).join('')}
        ${d.moves.length > 1 ? btn('minus','Remove','plain danger',i+':'+j) : ''}</div>`).join('')}
      ${d.moves.length < Math.min(12,Object.keys(exercises).length) ? btn('plus','+ Exercise','plain',i) : ''}</section>`).join('')}
    <div class="savebar"><span>${selected?.memberId ? 'Members choose when to adopt a revision.' : 'You control when the invitation is sent.'}</span>
      <button class="primary">Save plan</button></div></form></div>`);
}
function collect() {
  for (const el of document.querySelectorAll('.editmove')) {
    const m = draft.week[el.dataset.day].moves[el.dataset.index];
    for (const field of el.querySelectorAll('input,select')) m[field.name] = field.name === 'id' ? field.value : Number(field.value);
  }
}
async function memberHome() {
  rows = await account.links();
  selected = null;
  render(`<div class="narrow"><small>IronLog membership</small><h1>My coaches</h1>
    <p>Review a plan or send a check-in. Your workout history, weight and measurements stay private.</p>
    ${rows.length ? rows.map(r => `<div class="panel top"><div><h2>${esc(r.trainer)}</h2><p>${esc(r.studio)} · ${esc(status(r))}</p></div>${btn('linked','View plan','primary',r.id)}</div>`).join('') :
      '<section class="panel"><h3>No connections yet</h3><p>Open a private invitation from your coach to connect. You can still use your workout log on your own.</p><a href="./index.html">Open workout log →</a></section>'}</div>`);
}
function memberView(row) {
  selected = row;
  const linked = demo ? !!row.memberId : row.memberId === account.uid;
  const accepted = linked && row.accepted === row.revision;
  if (!demo && row.coachId === account.uid) throw Error('This is your trainer invitation. Send it privately to the intended member.');
  if (!linked && (row.memberId || row.expires <= Date.now())) throw Error('This invitation is no longer available.');
  render(`${demo ? btn('cancel','← Back to coach desk','plain') : linked ? btn('members','← My coaches','plain') : ''}<div class="top"><div><small>${demo ? 'Member preview · ' : ''}${esc(row.studio)} · Plan ${row.revision}</small><h1>${esc(row.trainer)}</h1></div>${btn('print','Print plan')}</div>
    <div class="layout"><aside><section class="panel"><h2>${accepted ? 'Plan accepted' : linked ? 'Ready to review' : 'Connect with this trainer?'}</h2>
    ${!linked ? `<p>Only connect if you know this trainer. They’ll see your connection and plan acceptance. Your log stays private. No changes to your current schedule yet.</p>
      ${btn('claim','Connect with trainer','primary')} ${demo ? btn('cancel','Decline','plain') : '<a href="./index.html">Decline</a>'}` :
      `<p>Applying replaces your weekly schedule and today’s changes. Your logs and other routines stay saved. Your coach sees the version you accept.</p>
      ${btn('adopt',accepted ? 'Reapply plan' : 'Use this plan',accepted ? '' : 'primary')} ${demo ? '' : '<a href="./index.html">Open workout log</a>'}`}</section>
      ${linked ? `<section class="panel"><small>Latest shared check-in</small>${checkView(row)}${btn('preview','Preview check-in')}
      ${row.report ? btn('withdraw','Delete check-in','plain danger') : ''}</section>
      ${demo ? '' : btn('disconnect','Disconnect trainer','danger')}` : ''}</aside>${weekView(planOf(row))}</div>`);
}
function reportEditor() {
  render(`<div class="narrow">${btn('cancel-report','← Back to plan','plain')}<h1>Weekly check-in</h1>
    <form class="panel" id="report"><small>${dateLabel(summary.from)} – ${dateLabel(summary.through)}</small>
      <h2>${countLabel(summary.sessions, 'workout')} · ${countLabel(summary.sets, 'working set')}</h2>
      <p>Share these dates and totals, your effort and your message with ${esc(selected.trainer)} at ${esc(selected.studio)}. This replaces your last check-in. Nothing is sent automatically.</p>
      ${select('How did training feel?','effort',{'':'Choose effort',Easy:'Easy','On track':'On track',Hard:'Hard'},'')}
      <label>Message (optional)<textarea name="note" maxlength="280" placeholder="What would you like to adjust?"></textarea></label>
      <p>Leave out medical or sensitive details. You can delete this check-in later. Your trainer may keep an export of the totals.</p>
      <button class="primary">Share check-in</button></form></div>`);
}
async function submit(form, submitter) {
  const data = new FormData(form);
  if (form.getAttribute('id') === 'auth') {
    const mode = submitter?.value || form.elements.mode.value;
    await service.authenticate(mode, data.get('email').trim(),data.get('password'));
    if (mode === 'reset') { login(); message('If an account exists, look for a reset link in your inbox.'); }
    return;
  }
  if (form.getAttribute('id') === 'report') {
    const effort = data.get('effort');
    if (!effort) throw Error('Choose how training felt before sharing.');
    const report = { ...summary, effort, note:data.get('note').trim() };
    await account.report(selected,report);
    selected.report = report;
    memberView(selected);
    message(demo ? 'Sample check-in saved. Return to the coach desk to see it.' : 'Check-in shared with ' + selected.trainer + '.');
    return;
  }
  if (form.getAttribute('id') === 'week') {
    collect();
    const checked = cleanProgram(draft);
    const id = await account.save(selected, details, checked);
    filter = 'All'; search = '';
    await roster(id);
    message(demo ? 'Sample plan saved until reload.' : 'Plan saved. Your client decides when to apply it.');
    return;
  }
  details = { alias:data.get('alias').trim(), note:data.get('note').trim(), due:data.get('due') };
  if (!details.alias) throw Error('Enter a name or alias.');
  if (form.getAttribute('id') === 'review') {
    await account.save(selected, details);
    return roster(selected.id);
  }
  const settings = { ...Object.fromEntries(['goal','level','focus','equipment'].map(k => [k,data.get(k)])),
    minutes:Number(data.get('minutes')), days:data.getAll('days').map(Number) };
  const same = draft && ['goal','level','focus','equipment','minutes'].every(k=>draft[k]===settings[k]) &&
    draft.week.map(d=>d.day).join() === settings.days.join();
  if (!same) draft = cleanProgram({...settings,week:routineWeek(settings)});
  planEditor();
}


async function action(key,id) {
  switch (key) {
    case 'reset-demo': location.reload(); break;
    case 'register': case 'login': case 'reset': login(key); break;
    case 'google': return service.authenticate('google');
    case 'logout': await service.logout(); break;
    case 'roster': return roster();
    case 'client': return clientPage(byId(id));
    case 'member-demo': if (demo) return memberView(selected); break;
    case 'members': return memberHome();
    case 'linked': return memberView(byId(id));
    case 'cancel-report': return memberView(selected);
    case 'add': selected = draft = details = null; return editor();
    case 'details': case 'edit':
      details = null; draft = selected.program ? planOf(selected) : null;
      return editor(key === 'details');
    case 'preferences': collect(); return editor();
    case 'cancel': return selected ? clientPage(selected) : roster();
    case 'filter': case 'clear':
      if (key === 'clear') { search = ''; qs('#search').value = ''; }
      filter = id || 'All';
      document.querySelectorAll('.stats button').forEach(el => el.setAttribute('aria-pressed',String(el.dataset.id===filter)));
      return list();
    case 'minus': case 'plus': {
      collect();
      const [i,j] = id.split(':').map(Number);
      const moves = draft.week[i].moves;
      if (key === 'minus') moves.splice(j,1);
      else moves.push({ id:getPlanExerciseOptions(draft.equipment).find(k => !moves.some(m => m.id === k)), sets:2,min:8,max:12,rest:90 });
      const y = scrollY;
      planEditor(); scrollTo(0,y);
      break;
    }
    case 'export': {
      if (!demo && !confirm('Download the full roster with names, review dates, status and check-in totals? Keep the file private.')) break;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportRoster(rows.map(r=>({...r,status:status(r)})))],{type:'text/csv;charset=utf-8'}));
      a.download = 'IronLog-clients-' + today() + '.csv';
      a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000); break;
    }
    case 'print': window.print(); break;
    case 'copy': {
      if (demo || selected.memberId || selected.expires <= Date.now()) throw Error('Invitation unavailable.');
      const link = new URL('./coach.html',location.href);
      link.hash = 'join=' + selected.id;
      try { await navigator.clipboard.writeText(link.href); message('Invitation copied. Share it privately with the intended client.'); }
      catch { prompt('Copy this private invitation',link.href); }
      break;
    }
    case 'remove':
      if (confirm('Remove this roster entry, private note, invitation and shared check-in? The member keeps their own workouts and routines.')) {
        await account.remove(selected);
        await roster(); message('Client removed.');
      }
      break;
    case 'renew':
      if (!confirm('Replace the closed invitation? The old link will no longer work.')) break;
      if (!selected.program) {
        details = { alias:selected.alias, due:selected.due, note:selected.note };
        draft = null;
        return editor();
      }
      return roster(await account.save(selected, { alias:selected.alias, due:selected.due, note:selected.note },planOf(selected)));
    case 'claim':
      await account.claim(selected);
      if (!demo) history.replaceState(null,'','./coach.html?member');
      memberView(await account.invitation(selected.id));
      message('Connected. Your training schedule is unchanged.'); break;
    case 'adopt':
      if (confirm('Replace your weekly schedule and today’s changes with the plan shown?')) {
        await account.adopt(selected);
        memberView(await account.invitation(selected.id));
        message(demo ? 'Sample plan accepted. Your personal workout log is unchanged.' : 'Your schedule is ready in the workout log.');
      }
      break;
    case 'preview': summary = await account.preview(); return reportEditor();
    case 'withdraw':
      if (confirm('Delete your shared check-in? This cannot remove an earlier export.')) {
        await account.report(selected,null); selected.report = null; memberView(selected);
      } break;
    case 'disconnect':
      if (confirm('Remove this connection and check-in? Your routines stay saved. Your trainer keeps their private notes and any exports.')) {
        await account.disconnect(selected); await memberHome(); message('Trainer disconnected.');
      } break;
    case 'retry': location.reload(); break;
  }
}

async function run(work) {
  if (locked) return;
  locked = true;
  message();
  main.setAttribute('aria-busy','true');
  try { await work(); }
  catch (e) {
    message(e.code === 'permission-denied' ? 'Access denied or this record changed. Reload and check your account or invitation.' :
      e.code || e instanceof TypeError || e instanceof SyntaxError ? 'Unable to load this record. Check your connection and try again.' : e.message,true);
  } finally { locked = false; main.removeAttribute('aria-busy'); }
}
document.addEventListener('click',e => {
  const b = e.target.closest('[data-go]');
  if (b) run(()=>action(b.dataset.go,b.dataset.id));
});
document.addEventListener('submit', e => { e.preventDefault(); run(()=>submit(e.target,e.submitter)); });
document.addEventListener('input',e => { if (e.target.id === 'search') { search = e.target.value; list(); } });
window.addEventListener('pageshow',e => { if (e.persisted && !demo) location.reload(); });
window.addEventListener('pagehide',()=>{ if (!demo) document.body.replaceChildren(); });
async function boot() {
  frame();
  if (demo) { account = sampleStudio(); return roster(); }
  if (pending) return pendingWorkspace();
  if (token && !validId(token)) throw Error('Invalid invitation. Ask your trainer for a new link.');
  service = await import('./store.mjs');
  account = await service.session();
  frame();
  if (!account) return login();
  if (token) {
    const row = await account.invitation(token);
    if (row.memberId === account.uid) history.replaceState(null,'','./coach.html?member');
    return memberView(row);
  }
  if (member || !account.identity) return memberHome();
  return roster();
}
run(async () => {
  try { await boot(); }
  catch (e) {
    render(`<div class="panel narrow"><h2>${token ? 'Invitation unavailable' : 'Couldn’t open the workspace'}</h2>
      <p>${token ? 'Check your signed-in account. The link may have expired or already been used.' : 'Check your connection, then try again.'}</p>
      ${btn('retry','Try again')} <a href="./coach.html?member">My coaches</a></div>`);
    throw e;
  }
});
