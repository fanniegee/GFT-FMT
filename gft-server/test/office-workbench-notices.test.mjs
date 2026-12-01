import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createOfficeNotices} from '../src/office-workbench-notices.js';
test('Office notifications are durable, permission-routed, deduplicated and never claim inbox delivery',async t=>{
 const db=new PGlite();t.after(()=>db.close());const run=async(c,s,p=[])=>p.length?c.query(s,p):(await c.exec(s)).at(-1)||{rows:[]},query=(s,p)=>run(db,s,p),withTransaction=fn=>db.transaction(c=>fn({query:(s,p)=>run(c,s,p)}));
 await db.exec(`CREATE TABLE gft_admin_accounts(admin_id TEXT,email TEXT,role TEXT,active BOOLEAN,status TEXT,deployment JSONB);INSERT INTO gft_admin_accounts VALUES('F','founder@isolated.test','FOUNDER',TRUE,'ACTIVE','{}'),('A','accountant@isolated.test','Accountant',TRUE,'ACTIVE','{"permissions":["bookkeeping:manage"]}'),('U','unauthorised@isolated.test','Accountant',TRUE,'ACTIVE','{}');`);
 let configured=false,fail=false;const sent=[];
 const notices=createOfficeNotices({query,withTransaction,isEmailConfigured:()=>configured,sendEmail:async m=>{sent.push(m);if(fail)throw Error('Isolated uncertain response');return {id:'fixture-'+sent.length};}});await notices.ensure();
 for(let i=0;i<2;i++)await withTransaction(c=>notices.queue(c,['ROLE:ACCOUNTING','FOUNDER'],'fixture-record','STAGE_0','Office request awaiting review'));
 assert.equal((await query('SELECT COUNT(*)::int AS n FROM office_work_notices')).rows[0].n,2);
 await notices.dispatch();assert.equal(sent.length,0);
 configured=true;await notices.dispatch();assert.equal(sent.length,2);assert.ok(sent.every(m=>!m.text.includes('bank-number')&&m.text.includes('office-workbench.html?office=trust')));
 assert.ok((await query('SELECT delivery FROM office_work_notices')).rows.every(r=>r.delivery==='ACCEPTED'));
 await notices.dispatch();assert.equal(sent.length,2);
 fail=true;await withTransaction(c=>notices.queue(c,['FOUNDER'],'uncertain-record','STAGE_0','Office notification'));await notices.dispatch();assert.equal(sent.length,3);assert.equal((await query("SELECT delivery FROM office_work_notices WHERE record_id='uncertain-record'")).rows[0].delivery,'UNCONFIRMED');await notices.dispatch();assert.equal(sent.length,3);
 await assert.rejects(withTransaction(async c=>{await notices.queue(c,['FOUNDER'],'rolled-back','STAGE_0','Office notification');throw Error('Isolated transaction failure');}));
 assert.equal((await query("SELECT COUNT(*)::int AS n FROM office_work_notices WHERE record_id='rolled-back'")).rows[0].n,0);
});
