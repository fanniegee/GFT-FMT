import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID,createHash} from 'node:crypto';
import {installCompanyOffices,centralLines} from '../src/company-offices.js';

test('All three Trust offices invite only their own company line; acceptance and sign-in preserve exact identity',async t=>{
 const db=new PGlite(),run=async(c,s,p=[])=>p.length?c.query(s,p):(await c.exec(s)).at(-1)||{rows:[]};const query=(s,p)=>run(db,s,p),withTransaction=fn=>db.transaction(c=>fn({query:(s,p)=>run(c,s,p)}));
 await db.exec("CREATE TABLE companies(company_id UUID PRIMARY KEY,system_id TEXT UNIQUE,name TEXT,details JSONB DEFAULT '{}',status TEXT DEFAULT 'ACTIVE');CREATE TABLE configuration(config_key TEXT PRIMARY KEY,config_value JSONB);");
 const company=randomUUID(),other=randomUUID();await query("INSERT INTO companies(company_id,system_id,name) VALUES($1,'TEST-A','Isolated company A'),($2,'TEST-B','Isolated company B')",[company,other]);
 const offices=[['MANAGEMENT','Companies Admin','companies:manage'],['ACCOUNTING','Accountant','bookkeeping:manage'],['FINANCE','Finance Admin','finances:manage']],admins=Object.fromEntries(offices.map(([line,role,grant])=>[line,{admin_id:line,name:'Fixture '+role,role,deployment:{permissions:[grant]}}]));admins.FOUNDER={admin_id:'founder',role:'FOUNDER'};
 for(const [,role,grant] of offices){assert.deepEqual(centralLines({role,deployment:{permissions:grant}}),[]);assert.deepEqual(centralLines({role,deployment:{permissions:{includes:true}}}),[]);}
 let resetDuringVerification=null;const sent=[],app=express();app.use(express.json());installCompanyOffices(app,{query,withTransaction,getAdmin:async req=>admins[req.get('x-admin')]||null,getCookie:req=>req.get('cookie')?.split(';').find(x=>x.trim().startsWith('gft_company_office='))?.trim().split('=')[1],createPasswordHash:async p=>'fixture:'+p,verifyPassword:async(p,h)=>{if(resetDuringVerification){const email=resetDuringVerification;resetDuringVerification=null;await withTransaction(async c=>{await c.query("UPDATE company_office_staff SET password_hash='fixture:Replacement-password-2026' WHERE email=$1",[email]);await c.query('DELETE FROM company_office_sessions WHERE staff_id IN(SELECT id FROM company_office_staff WHERE email=$1)',[email]);});}return h==='fixture:'+p;},secure:false,deliverInvitation:async v=>{sent.push(v);return {email:{status:'ACCEPTED'},whatsapp:{status:'NOT_CONFIGURED'}};}});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(async()=>{await new Promise(r=>server.close(r));await db.close();});const base='http://127.0.0.1:'+server.address().port+'/api/company-offices';
 const request=(path,body,admin,cookie)=>fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(admin?{'x-admin':admin}:{}),...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const password='Isolated-company-password-2026';let firstLogin;
 for(const [line,,] of offices){
  for(const [head] of offices.filter(x=>x[0]!==line))assert.equal((await request('/companies/'+company+'/invites',{line,name:'Wrong line',email:'wrong@isolated.test'},head)).status,403);
  const invited=await request('/companies/'+company+'/invites',{line,name:'Test '+line,email:line.toLowerCase()+'@isolated.test'},line);assert.equal(invited.status,200);const invite=await invited.json();assert.match(sent.at(-1).role,new RegExp(line==='MANAGEMENT'?'Management':line==='ACCOUNTING'?'Accounting':'Finance'));assert.ok(sent.at(-1).role.includes('Isolated company A'));
  const token=invite.acceptPath.split('#invite=')[1];const accepted=await request('/accept',{token,password});assert.equal(accepted.status,200);const {office}=await accepted.json();assert.equal(office.companyId,company);assert.equal(office.line,line);assert.equal(office.email,line.toLowerCase()+'@isolated.test');assert.equal((await request('/accept',{token,password})).status,400);
  const body={companyId:company,line,email:office.email,password};const before=(await query('SELECT COUNT(*)::int n FROM company_office_sessions')).rows[0].n;
  assert.equal((await request('/login',body,line)).status,409);assert.equal((await request('/login',body,'FOUNDER')).status,409);assert.equal((await query('SELECT COUNT(*)::int n FROM company_office_sessions')).rows[0].n,before);
  assert.equal((await request('/login',{...body,companyId:other})).status,401);assert.equal((await request('/login',{...body,line:offices.find(x=>x[0]!==line)[0]})).status,401);
  const login=await request('/login',body);assert.equal(login.status,200);assert.deepEqual((await login.json()).office,office);const cookie=login.headers.get('set-cookie').split(';')[0];
  const me=await (await request('/me',null,null,cookie)).json();assert.equal(me.actor.central,false);assert.deepEqual(me.actor.lines,[line]);assert.deepEqual(me.companies.map(c=>c.company_id),[company]);assert.equal((await request('/companies/'+other+'/workspace?line='+line,null,null,cookie)).status,403);
  if(!firstLogin)firstLogin={body,cookie};
 }
 await db.exec("CREATE FUNCTION reject_fixture_login() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='LOGIN' THEN RAISE EXCEPTION 'isolated rollback'; END IF; RETURN NEW; END $$;CREATE TRIGGER fixture_login_failure BEFORE INSERT ON company_office_audit FOR EACH ROW EXECUTE FUNCTION reject_fixture_login();");
 assert.equal((await request('/login',firstLogin.body,null,firstLogin.cookie)).status,503);assert.equal((await request('/me',null,null,firstLogin.cookie)).status,200);await db.exec('DROP TRIGGER fixture_login_failure ON company_office_audit;DROP FUNCTION reject_fixture_login();');
 const rotated=await request('/login',firstLogin.body,null,firstLogin.cookie);assert.equal(rotated.status,200);const fresh=rotated.headers.get('set-cookie').split(';')[0];assert.equal((await request('/me',null,null,firstLogin.cookie)).status,401);assert.equal((await request('/me',null,null,fresh)).status,200);
 resetDuringVerification=firstLogin.body.email;
 assert.equal((await request('/login',firstLogin.body)).status,401);
 assert.equal((await request('/me',null,null,fresh)).status,401);
 assert.equal((await request('/login',{...firstLogin.body,password:'Replacement-password-2026'})).status,200);
 assert.equal(sent.length,3);
});
