import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {requireDescendantClaim} from '../src/descendant-reservation-guard.js';
const hash=s=>createHash('sha256').update(s).digest('hex');
test('Reserved identities require the claim route in real registration handlers',async(t)=>{
 const db=new PGlite();const run=async(c,s,a=[])=>a.length?c.query(s,a):(await c.exec(s)).at(-1)||{rows:[]};const query=(s,a)=>run(db,s,a);
 await db.exec(`CREATE TABLE family_people(person_id TEXT,system_id TEXT PRIMARY KEY,parent_system_id TEXT,full_name TEXT,gender TEXT,generation INT,branch_code TEXT,profile JSONB DEFAULT '{}');
 CREATE TABLE beneficiaries(beneficiary_id TEXT,system_id TEXT,full_name TEXT,status TEXT);
 CREATE TABLE beneficiary_family_members(member_id TEXT PRIMARY KEY,beneficiary_id TEXT,system_id TEXT,full_name TEXT,member_type TEXT,parent_system_id TEXT,parent_member_id TEXT,generation INT,registration_code_hash TEXT,registration_code_expires_at TIMESTAMPTZ);
 CREATE TABLE registrations(registration_id SERIAL PRIMARY KEY,applicant_system_id TEXT,full_name TEXT,username TEXT,phone TEXT,id_number TEXT,parent_full_name TEXT,grandparent_full_name TEXT,email TEXT,date_of_birth DATE,gender TEXT,current_surname TEXT,generation INT,branch_code TEXT,wife_no INT,parent_system_id TEXT,grandparent_system_id TEXT,status TEXT,review_notes TEXT,submitted_at TIMESTAMPTZ DEFAULT NOW(),uses_descendant_reservation BOOLEAN DEFAULT FALSE);
 CREATE TABLE registration_otps(otp_id INT PRIMARY KEY,email TEXT,verified_at TIMESTAMPTZ,expires_at TIMESTAMPTZ);
 CREATE TABLE registration_documents(registration_id INT,document_type TEXT,file_name TEXT,mime_type TEXT,file_size INT,file_data BYTEA);
 INSERT INTO family_people(system_id,full_name,generation,gender) VALUES('GFT-GEN3-001','Fixture Grandparent',3,'MALE');
 INSERT INTO family_people(system_id,parent_system_id,full_name,generation,gender) VALUES('GFT-GEN4-001','GFT-GEN3-001','Fixture Parent',4,'MALE');
 INSERT INTO beneficiaries VALUES('owner','GFT-GEN4-001','Fixture Parent','ACTIVE');`);
 const code='a'.repeat(32);
 for(let i=1;i<=4;i++)await query("INSERT INTO beneficiary_family_members VALUES($1,'owner',$2,$3,'DESCENDANT','GFT-GEN4-001',NULL,5,$4,NOW()+INTERVAL '30 days')",['child'+i,'GFT-GEN5-00'+i,'Fixture Child '+i,hash(code)]);
 const source=(await readFile(new URL('../src/server.js',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
 const context={requireDescendantClaim,query,sha256:hash,ensureDescendantRegistrationSchema:async()=>{},console,lockDescendantReservations:async run=>run('SELECT pg_advisory_xact_lock(hashtext($1))',['gft-descendant-reservations']),withTransaction:fn=>db.transaction(c=>fn({query:(s,a)=>run(c,s,a)}))};
 const match=source.slice(source.indexOf('async function matchDescendantReservation('),source.indexOf('const invalidReservationMessage'));
 vm.runInNewContext(match+'\nthis.matchDescendantReservation=matchDescendantReservation;',context);
 context.invalidReservationMessage='Invalid private reservation claim';
 let lineage;context.app={post:(path,fn)=>{lineage=fn;}};
 const start=source.indexOf("app.post('/api/registration/verify-lineage'");const end=source.indexOf('// SERVER-SIDE FAMILY STRUCTURE',start);
 vm.runInNewContext(source.slice(start,end),context);
 const regStart=source.indexOf('  async (req, res) => {\n  try {\n    const record =');assert(regStart>0);
 const regEnd=source.indexOf('// REGISTRATION LIST',regStart);const regText=source.slice(regStart,regEnd);const handler=vm.runInNewContext('('+regText.slice(0,regText.lastIndexOf('\n});'))+'\n})',context);
 async function invoke(fn,body,files){let status=200,data;const res={status(n){status=n;return this;},json(v){data=v;return this;}};await fn({body,files},res);return {status,data};}
 const record=i=>({fullName:'Fixture Child '+i,parentName:'Fixture Parent',grandparentName:'Fixture Grandparent',parentRelationship:'FATHER',parentId:'GFT-GEN4-001',idNumber:'isolated-'+i,email:'child'+i+'@fixture.test'});
 await t.test('All four existing reservations block blank claims on lineage and direct submission',async()=>{
 for(let i=1;i<=4;i++){const r=record(i);const a=await invoke(lineage,r);assert.equal(a.status,409);assert.equal(a.data.code,'REGISTRATION_RESERVATION_CLAIM_REQUIRED');assert(!JSON.stringify(a.data).includes('GFT-GEN5'));const b=await invoke(handler,{record:JSON.stringify(r)});assert.equal(b.status,409);}
 assert.equal((await query('SELECT * FROM registrations')).rows.length,0);
 });
 await t.test('Case, whitespace and misleading parent ID do not bypass a matching parent name',async()=>{const r={...record(1),fullName:' fixture   CHILD 1 ',parentName:' fixture   parent ',parentId:'wrong'};assert.equal((await invoke(lineage,r)).status,409);});
 await t.test('Valid claim continues; wrong, missing and expired codes fail',async()=>{
 const r={...record(1),reservedSystemId:'GFT-GEN5-001',registrationCode:code};assert.equal((await invoke(lineage,r)).data.reservationConfirmed,true);
 for(const patch of [{registrationCode:''},{registrationCode:'wrong'},{reservedSystemId:'GFT-GEN5-002'}])assert.equal((await invoke(lineage,{...r,...patch})).status,400);
 await query("UPDATE beneficiary_family_members SET registration_code_expires_at=NOW()-INTERVAL '1 day' WHERE member_id='child1'");assert.equal((await invoke(lineage,r)).status,400);
 await query("UPDATE beneficiary_family_members SET registration_code_expires_at=NOW()+INTERVAL '30 days' WHERE member_id='child1'");
 });
 await t.test('Successful submission preserves ID, consumes code and rejects repeat claim',async()=>{
 await query("INSERT INTO registration_otps VALUES(1,'child1@fixture.test',NOW(),NOW()+INTERVAL '1 hour')");
 const r={...record(1),reservedSystemId:'GFT-GEN5-001',registrationCode:code};const files={applicantDocument:[{originalname:'fixture.pdf',mimetype:'application/pdf',size:100,buffer:Buffer.from('isolated test')}]};
 const a=await invoke(handler,{record:JSON.stringify(r)},files);assert.equal(a.status,201);assert.equal(a.data.systemId,'GFT-GEN5-001');assert.equal((await query("SELECT registration_code_hash FROM beneficiary_family_members WHERE member_id='child1'")).rows[0].registration_code_hash,null);assert.equal((await invoke(lineage,r)).status,400);
 });
 await t.test('Different children and different parents are not incorrectly forced to claim',async()=>{await requireDescendantClaim({...record(2),fullName:'Unreserved Child'},query);await requireDescendantClaim({...record(2),parentName:'Different Parent',parentId:''},query);});
 await t.test('Transaction failure leaves application and OTP untouched',async()=>{
 await query("INSERT INTO registration_otps VALUES(2,'child2@fixture.test',NOW(),NOW()+INTERVAL '1 hour')");
 await assert.rejects(db.transaction(async c=>{const runQuery=(s,a)=>run(c,s,a);await runQuery("DELETE FROM registration_otps WHERE otp_id=2");await requireDescendantClaim(record(2),runQuery,{lock:true});}));assert.equal((await query('SELECT otp_id FROM registration_otps WHERE otp_id=2')).rows.length,1);
 });
 await t.test('Final transaction rechecks a reservation even if the earlier lookup did not see it',async()=>{
 await query("INSERT INTO registration_otps VALUES(3,'child3@fixture.test',NOW(),NOW()+INTERVAL '1 hour')");
 let skipped=false;context.query=async(sql,args)=>{if(!skipped&&sql.includes('SELECT child.member_id, child.system_id')){skipped=true;return {rows:[]};}return query(sql,args);};
 const files={applicantDocument:[{originalname:'fixture.pdf',mimetype:'application/pdf',size:100,buffer:Buffer.from('isolated test')}]};
 const result=await invoke(handler,{record:JSON.stringify(record(3))},files);context.query=query;
 assert.equal(result.status,409);assert.equal(result.data.code,'REGISTRATION_RESERVATION_CLAIM_REQUIRED');assert.equal((await query('SELECT otp_id FROM registration_otps WHERE otp_id=3')).rows.length,1);assert.equal((await query("SELECT * FROM registrations WHERE id_number='isolated-3'")).rows.length,0);
 });
 await t.test('Approval cannot activate an older application that bypassed a reservation',async()=>{
 const region=source.slice(source.indexOf("  '/api/registrations/:registrationId/approve'"),source.indexOf('// ADMIN AUTHENTICATION'));
 const fn=vm.runInNewContext('('+region.slice(region.indexOf('async (req, res) => {'),region.lastIndexOf('\n);'))+')',context);
 const inserted=await query("INSERT INTO registrations(applicant_system_id,full_name,parent_full_name,parent_system_id,status,id_number) VALUES('GFT-GEN5-999','Fixture Child 4','Fixture Parent','GFT-GEN4-001','PENDING','legacy-fixture') RETURNING registration_id");
 let status=200,body;const res={status(n){status=n;return this;},json(v){body=v;return this;}};await fn({params:{registrationId:String(inserted.rows[0].registration_id)},body:{},admin:{}},res);assert.equal(status,409);assert.match(body.error,/reserved child record/);assert.equal((await query("SELECT status FROM registrations WHERE id_number='legacy-fixture'")).rows[0].status,'PENDING');
 });
 await t.test('No code issued, ambiguous reservations, nested reservations and existing official entries',async()=>{
 await query("UPDATE beneficiary_family_members SET registration_code_hash=NULL,registration_code_expires_at=NULL WHERE member_id='child2'");await assert.rejects(requireDescendantClaim(record(2),query),{code:'REGISTRATION_RESERVATION_CLAIM_REQUIRED'});
 await query("INSERT INTO beneficiary_family_members VALUES('duplicate','owner','GFT-GEN5-099','Fixture Child 2','DESCENDANT','GFT-GEN4-001',NULL,5,NULL,NULL)");await assert.rejects(requireDescendantClaim(record(2),query,{claimedSystemId:'GFT-GEN5-002'}));await query("DELETE FROM beneficiary_family_members WHERE member_id='duplicate'");
 await query("INSERT INTO beneficiary_family_members VALUES('nested','owner','GFT-GEN6-001','Fixture Grandchild','DESCENDANT',NULL,'child2',6,NULL,NULL)");await assert.rejects(requireDescendantClaim({fullName:'Fixture Grandchild',parentName:'Fixture Child 2'},query));
 await query("INSERT INTO family_people(system_id,full_name,parent_system_id,generation) VALUES('GFT-GEN5-002','Fixture Child 2','GFT-GEN4-001',5)");await requireDescendantClaim(record(2),query);
 });
 await db.close();
});
