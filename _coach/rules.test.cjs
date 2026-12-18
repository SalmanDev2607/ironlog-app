const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const sdk = require('firebase/firestore');
const {initializeTestEnvironment,assertFails} = require('@firebase/rules-unit-testing');
const {build} = require('./build.cjs');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const pass = name=>console.log('PASS',name);
const id = ()=>randomUUID().replaceAll('-','');
const coach = id(), member = id(), stranger = id(), key = id();

(async()=>{
  const { dir } = build();
  const config = rules => ({ projectId:'demo-ironlog', firestore:{ host:'127.0.0.1',port:18080, rules:readFileSync(rules,'utf8') } });
  const before = await initializeTestEnvironment(config(path.resolve(__dirname,'../firestore.rules')));
  try {
    const db = before.authenticatedContext(coach,{admin:true}).firestore();
    await assertFails(sdk.getDoc(sdk.doc(db,'coachAccess',coach)));
    await assertFails(sdk.setDoc(sdk.doc(db,'coachLinks',key),{coachId:coach}));
    pass('Default production rules deny coach access and invitations');
  } finally { await before.cleanup(); }
  const env = await initializeTestEnvironment(config(path.join(dir,'firestore.rules')));
  const as = u=>env.authenticatedContext(u).firestore();
  const a = as(coach), b = as(member), c = as(stranger), guest = env.unauthenticatedContext().firestore();
  const auth = db=>sdk.doc(db,'coachAccess',coach);
  const record = db=>sdk.doc(auth(db),'clients',key);
  const ref = (db,k=key)=>sdk.doc(db,'coachLinks',k);
  const identity = {studio:'Test studio',trainer:'Test trainer',enabled:true};
  const access = (enabled)=>env.withSecurityRulesDisabled(ctx=>sdk.setDoc(auth(ctx.firestore()),{...identity,enabled}));
  const pending = { coachId:coach, memberId:null, studio:identity.studio, trainer:identity.trainer,
    expires:Date.now()+3600000, program:'{}', revision:1, accepted:0, report:null };
  const row = {alias:'Fictional member',due:'2026-12-18',note:'Trainer private',version:1};
  const report = {from:'2026-12-12',through:'2026-12-18',sessions:3,sets:20,effort:'Easy',note:'Good week'};
  sdk.setLogLevel('silent');
  try {
    await assertFails(sdk.setDoc(auth(a),identity));
    await assertFails(sdk.setDoc(ref(a),pending));
    await access(true);
    await env.withSecurityRulesDisabled(ctx=>sdk.setDoc(sdk.doc(ctx.firestore(),'coachAccess',stranger),identity));
    await sdk.setDoc(record(a),row);
    await assertFails(sdk.setDoc(record(a),row));
    await sdk.updateDoc(record(a),{version:2,due:'2026-12-24'});
    for (const other of [guest,b,c]) await assertFails(sdk.getDoc(record(other)));
    await assertFails(sdk.getDoc(sdk.doc(a,'training',member)));
    await assertFails(sdk.getDoc(sdk.doc(c,'training',coach)));
    pass('Provisioning, private notes, stale edits, cross-trainer isolation and private log boundaries');
    for (const extra of [{note:'private'},{expires:Date.now()+864000000},{memberId:member},{trainer:'impostor'},{report},{program:'x'.repeat(17000)}])
      await assertFails(sdk.setDoc(ref(a,id()),{...pending,...extra}));
    await sdk.setDoc(ref(a),pending);
    await assertFails(sdk.getDoc(ref(guest)));
    await assertFails(sdk.getDocs(sdk.collection(c,'coachLinks')));
    await assertFails(sdk.getDocs(sdk.query(sdk.collection(b,'coachLinks'),sdk.where('memberId','==',null))));
    assert.equal((await sdk.getDoc(ref(b))).data().note,undefined);
    const expired = id();
    await env.withSecurityRulesDisabled(ctx=>sdk.setDoc(ref(ctx.firestore(),expired),{...pending,expires:Date.now()-1000}));
    await assertFails(sdk.getDoc(ref(b,expired)));
    await assertFails(sdk.updateDoc(ref(b,expired),{memberId:member}));
    pass('Invitation size, expiry, sign-in, identity and non-enumerability');
    await assertFails(sdk.updateDoc(ref(a),{memberId:coach}));
    await assertFails(sdk.updateDoc(ref(b),{memberId:stranger}));
    await assertFails(sdk.updateDoc(ref(b),{memberId:member,accepted:1}));
    await sdk.updateDoc(ref(b),{memberId:member});
    await assertFails(sdk.updateDoc(ref(c),{memberId:stranger}));
    await assertFails(sdk.getDoc(ref(c)));
    for (const [db,field,user] of [[a,'coachId',coach],[b,'memberId',member]]) {
      const data = await sdk.getDocs(sdk.query(sdk.collection(db,'coachLinks'),sdk.where(field,'==',user)));
      assert(data.docs.some(d=>d.id===key));
    }
    pass('Only one member can connect and each account can query only its own links');
    await assertFails(sdk.updateDoc(ref(b),{program:'rewrite',revision:2}));
    await assertFails(sdk.updateDoc(ref(a),{accepted:1}));
    await assertFails(sdk.updateDoc(ref(a),{report}));
    await assertFails(sdk.updateDoc(ref(b),{report:{...report,weight:75}}));
    await sdk.updateDoc(ref(b),{accepted:1});
    await sdk.updateDoc(ref(b),{report});
    await sdk.updateDoc(ref(a),{revision:2,program:'new'});
    assert.deepEqual((await sdk.getDoc(ref(a))).data().report,report);
    await assertFails(sdk.updateDoc(ref(b),{accepted:0}));
    await sdk.updateDoc(ref(b),{report:null});
    pass('Member-only acceptance and reporting, schema restrictions, coach revisions and withdrawal');
    await access(false);
    await assertFails(sdk.getDoc(record(a)));
    await assertFails(sdk.getDoc(ref(a)));
    await assertFails(sdk.updateDoc(ref(b),{report}));
    await sdk.deleteDoc(ref(b));
    await assertFails(sdk.getDoc(ref(b)));
    pass('Revocation stops trainer reads and new reports, members can still disconnect');
  } finally { await env.cleanup(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
