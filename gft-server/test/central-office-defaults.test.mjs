import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {invitationDeployment,needsCentralOfficeDefaults,ensureCentralOfficeDefaults} from '../src/central-office-defaults.js';
test('Central office invitation defaults grant only the assigned line and preserve Founder deployments',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE gft_admin_accounts(admin_id TEXT PRIMARY KEY,email TEXT,role TEXT,deployment JSONB,updated_at TIMESTAMPTZ);CREATE TABLE gft_admin_audit_events(event_id TEXT PRIMARY KEY,admin_id TEXT,admin_email TEXT,action TEXT,details JSONB);`);
 const run=async(c,s,p=[])=>p.length?c.query(s,p):(await c.exec(s)).at(-1)||{rows:[]};
 const tx=fn=>db.transaction(c=>fn({query:(s,p)=>run(c,s,p)}));
 for(const [role,grant] of [['Companies Admin','companies:manage'],['Accountant','bookkeeping:manage'],['Finance Admin','finances:manage']]){
  assert.deepEqual(invitationDeployment(role).permissions,[grant]);
  const original={admin_id:role,email:role+'@example.test',role,deployment:{modules:['dashboard'],permissions:[],tasks:[{title:'Existing assignment'}],invitationPhone:'+263771234567'}};
  await db.query('INSERT INTO gft_admin_accounts VALUES($1,$2,$3,$4::jsonb,NOW())',[role,original.email,role,JSON.stringify(original.deployment)]);
  const seeded=await ensureCentralOfficeDefaults(original,tx);
  assert.deepEqual(seeded.deployment.permissions,[grant]);assert.deepEqual(seeded.deployment.tasks,original.deployment.tasks);
  assert.equal(needsCentralOfficeDefaults(seeded),false);
  await ensureCentralOfficeDefaults(seeded,tx);
  const revoked={...seeded,deployment:{...seeded.deployment,permissions:[]}};
  assert.equal(needsCentralOfficeDefaults(revoked),false);
 }
 assert.equal((await db.query('SELECT * FROM gft_admin_audit_events')).rows.length,3);
 for(const deployment of [{modules:['dashboard'],permissions:[],version:2},{modules:['dashboard','finances'],permissions:[]},{modules:['dashboard'],permissions:['audit:view']},{modules:['dashboard'],permissions:[],expiresAt:'2026-01-01'}])assert.equal(needsCentralOfficeDefaults({role:'Accountant',deployment}),false);
 assert.deepEqual(invitationDeployment('Employee').permissions,[]);
 assert.equal(needsCentralOfficeDefaults({role:'Super Admin',deployment:{modules:['dashboard'],permissions:[]}}),false);
});
