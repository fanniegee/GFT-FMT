import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {createHash} from 'node:crypto';
import {createInvitationDelivery} from '../src/invitation-delivery.js';
import {installDepartmentAdmin} from '../src/department-admin.js';

const invitation={email:'officer@example.test',phone:'+263771234567',name:'Officer',role:'Accountant',notes:'Review records',path:'/admin.html#invite='+'a'.repeat(43)};
test('Delivery addresses both channels, uses the same private link, and reports provider acceptance accurately',async()=>{
  const env={RESEND_API_KEY:'fixture',RESEND_FROM_EMAIL:'gft@example.test',TWILIO_ACCOUNT_SID:'ACfixture',TWILIO_AUTH_TOKEN:'fixture',TWILIO_WHATSAPP_FROM:'+12345678901',TWILIO_ADMIN_INVITE_CONTENT_SID:'HXfixture'};
  let mail,wa;
  const deliver=createInvitationDelivery({env,resend:{emails:{send:async value=>{mail=value;return {data:{id:'email-fixture'}};}}},fetchImpl:async(url,opts)=>{wa=opts.body;return {ok:true,json:async()=>({sid:'whatsapp-fixture',status:'queued'})};}});
  const result=await deliver(invitation);
  assert.equal(result.email.status,'ACCEPTED');assert.equal(result.whatsapp.status,'ACCEPTED');
  assert.deepEqual(mail.to,[invitation.email]);assert.match(mail.text,/Review records/);
  assert.equal(wa.get('To'),'whatsapp:'+invitation.phone);
  const link=JSON.parse(wa.get('ContentVariables'))['3'];assert.ok(mail.text.includes(link));
  assert.ok(!link.includes(invitation.email));assert.ok(!link.includes(invitation.phone));
  const missing=await createInvitationDelivery({env:{}})(invitation);
  assert.equal(missing.email.status,'NOT_CONFIGURED');assert.equal(missing.whatsapp.status,'NOT_CONFIGURED');
  const failed=await createInvitationDelivery({env,resend:{emails:{send:async()=>({error:{message:'failed'}})}},fetchImpl:async()=>{throw Error('offline');}})(invitation);
  assert.equal(failed.email.status,'FAILED');assert.equal(failed.whatsapp.status,'UNCONFIRMED');
});

test('Provider failures are classified without leaking private details; uncertain sends are not falsely failed',async()=>{
 const env={RESEND_API_KEY:'fixture',RESEND_FROM_EMAIL:'Trust <invite@verified.test>'};let sends=0,keys=[];
 const deliver=createInvitationDelivery({env,resend:{emails:{send:async(_body,options)=>{sends++;keys.push(options.idempotencyKey);return {error:{name:'validation_error',statusCode:403,message:'The verified.test domain is not verified. Private '+invitation.email+' '+invitation.path}};}}}});
 const failed=await deliver(invitation);assert.equal(failed.email.reason,'SENDER_DOMAIN_UNVERIFIED');assert.equal(failed.email.status,'FAILED');assert.match(failed.attemptedAt,/^20/);assert.ok(!JSON.stringify(failed).includes(invitation.email));assert.ok(!JSON.stringify(failed).includes(invitation.path));
 await deliver(invitation);assert.equal(keys[0],keys[1]);assert.ok(!keys[0].includes(invitation.path));
 const testing=createInvitationDelivery({env:{...env,RESEND_FROM_EMAIL:'Trust <onboarding@resend.dev>'},resend:{emails:{send:async()=>{throw Error('Must not send through testing sender');}}}});assert.equal(testing.readiness().email.reason,'SENDER_TEST_MODE');assert.equal((await testing(invitation)).email.reason,'SENDER_TEST_MODE');
 for(const [error,reason] of [[{statusCode:401},'PROVIDER_CREDENTIALS'],[{statusCode:429},'PROVIDER_RATE_LIMIT'],[{message:'daily email quota exceeded'},'PROVIDER_QUOTA']]){const d=createInvitationDelivery({env,resend:{emails:{send:async()=>({error})}}});assert.equal((await d(invitation)).email.reason,reason);}
 const timeout=createInvitationDelivery({env,timeoutMs:5,resend:{emails:{send:()=>new Promise(()=>{})}}});assert.equal((await timeout(invitation)).email.reason,'PROVIDER_TIMEOUT');assert.equal((await createInvitationDelivery({env,resend:{emails:{send:async()=>({})}}})(invitation)).email.status,'UNCONFIRMED');
});

test('Trust invitation permissions, contacts, persisted delivery, one-time acceptance and task handover',async t=>{
  const db=new PGlite();
  const run=async(c,s,p=[])=>p.length?c.query(s,p):(await c.exec(s)).at(-1)||{rows:[]};
  const query=(s,p)=>run(db,s,p);
  const withTransaction=fn=>db.transaction(c=>fn({query:(s,p)=>run(c,s,p)}));
  await db.exec(`CREATE TABLE gft_admin_accounts(admin_id TEXT PRIMARY KEY,name TEXT,email TEXT UNIQUE,role TEXT,permissions JSONB,tasks JSONB,deployment JSONB,password_hash TEXT,password_algorithm TEXT,status TEXT,active BOOLEAN,invited_at TIMESTAMPTZ,activated_at TIMESTAMPTZ);`);
  let actor={admin_id:'founder',role:'FOUNDER'},sent=[];
  const app=express();app.use(express.json());
  installDepartmentAdmin(app,{query,withTransaction,getAuthenticatedAdmin:async()=>actor,getCookie:()=>null,sha256:v=>createHash('sha256').update(v).digest('hex'),createPasswordHash:async()=> 'fixture-hash',verifyPassword:async()=>true,deliverInvitation:async v=>{sent.push(v);return {email:{status:'ACCEPTED',providerId:'fixture'},whatsapp:{status:'NOT_CONFIGURED'}};}});
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await db.close();});
  const post=async(path,body)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/api/staff-admin/trust${path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:response.status,data:await response.text().then(v=>{try{return JSON.parse(v)}catch{return v}})};};
  actor=null;assert.equal((await post('/invitations',invitation)).status,403);assert.equal(sent.length,0);
  actor={admin_id:'founder',role:'FOUNDER'};
  assert.equal((await post('/invitations',{...invitation,phone:'077123'})).status,400);
  const first=await post('/invitations',invitation);assert.equal(first.status,201);assert.equal(first.data.delivery.email.status,'ACCEPTED');assert.equal(sent.length,1);
  const row=(await query('SELECT * FROM gft_department_staff')).rows[0];
  assert.equal(row.phone,invitation.phone);assert.equal(row.invitation_notes,invitation.notes);assert.equal(row.invitation_delivery.email.status,'ACCEPTED');
  assert.ok(!JSON.stringify(row).includes(first.data.path.split('=')[1]));
  await query("UPDATE gft_department_staff SET invite_expires=NOW()-INTERVAL '1 minute'");
  assert.equal((await post('/accept',{token:first.data.path.split('=')[1],password:'long-password-fixture'})).status,400);
  const second=await post('/invitations',invitation);assert.equal(second.status,201);
  assert.equal((await post('/accept',{token:first.data.path.split('=')[1],password:'long-password-fixture'})).status,400);
  const accept={token:second.data.path.split('=')[1],password:'long-password-fixture'};
  assert.equal((await post('/accept',accept)).status,200);
  assert.equal((await post('/accept',accept)).status,400);
  const account=(await query('SELECT * FROM gft_admin_accounts')).rows[0];
  assert.equal(account.deployment.invitationPhone,invitation.phone);assert.equal(account.deployment.tasks[0].description,invitation.notes);
  assert.deepEqual(account.deployment.permissions,['bookkeeping:manage']);
  assert.equal((await post('/invitations',invitation)).status,409);
});
