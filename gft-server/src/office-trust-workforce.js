import {randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import {fail,day,amount,cents,money} from './office-workbench-domain.js';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const trustWorkforceSchema=`
CREATE TABLE IF NOT EXISTS office_trust_employees(id UUID PRIMARY KEY,account_key TEXT NOT NULL UNIQUE,employee_number TEXT NOT NULL UNIQUE,name TEXT NOT NULL,email TEXT NOT NULL,details JSONB NOT NULL,status TEXT NOT NULL DEFAULT 'SUBMITTED',version INTEGER NOT NULL DEFAULT 0,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS office_trust_policy(id TEXT PRIMARY KEY DEFAULT 'TRUST',policy JSONB NOT NULL,updated_by TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS office_trust_policy_history(id UUID PRIMARY KEY,policy JSONB NOT NULL,actor TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS office_trust_periods(period TEXT PRIMARY KEY,status TEXT NOT NULL DEFAULT 'OPEN');`;
export function createTrustWorkforce({query,withTransaction,audit,notices}){
 async function accounts(c){return (await c.query("SELECT 'trust:'||admin_id AS key,name,email FROM gft_admin_accounts WHERE active AND UPPER(status)='ACTIVE' UNION ALL SELECT 'employee:'||id::text,name,email FROM gft_general_employees WHERE active UNION ALL SELECT 'company:'||id::text,name,email FROM company_office_staff WHERE active AND password_hash IS NOT NULL UNION ALL SELECT 'department:'||id,name,email FROM gft_department_staff WHERE password_hash IS NOT NULL UNION ALL SELECT 'clinic:'||staff_id,full_name,email FROM clinic_staff_users WHERE status='ACTIVE'")).rows;}
 const reader=a=>{if(!(a.kind==='trust'&&(a.line||a.central)))fail(403,'Trust office authority is required.');};
 async function lock(c,period){await c.query('INSERT INTO office_trust_periods(period) VALUES($1) ON CONFLICT DO NOTHING',[period]);const {rows:[r]}=await c.query('SELECT status FROM office_trust_periods WHERE period=$1 FOR UPDATE',[period]);if(r.status==='CLOSED')fail(409,'This Trust reporting period is closed.');}
 function install(route,base){
  route('get',base,'/trust-staff',async(req,res,a)=>{reader(a);return {accounts:await accounts({query}),employees:(await query('SELECT * FROM office_trust_employees ORDER BY employee_number')).rows};});
  route('post',base,'/trust-staff',async(req,res,a)=>{
   if(a.kind!=='trust'||a.line!=='MANAGEMENT')fail(403,'Trust Companies Management prepares Trust staff appointments; independent offices review them.');
   const v=z.object({requestId:z.string().uuid(),accountKey:z.string().max(180),employeeNumber:z.string().trim().min(2).max(60),jobTitle:z.string().trim().min(2).max(180),startDate:day,effectiveFrom:day,effectiveTo:day,payFrequency:z.enum(['MONTHLY','FORTNIGHTLY','WEEKLY']),currency:z.string().regex(/^[A-Z]{3}$/),minimumGross:amount,necGrade:z.string().trim().min(2).max(180),contractDocumentId:z.string().uuid(),conditions:z.string().trim().min(10).max(4000)}).strict().parse(req.body);
   if(v.effectiveTo<v.effectiveFrom||v.startDate>v.effectiveTo)fail(400,'Check the contract and effective dates.');
   return withTransaction(async c=>{
    const previous=(await c.query('SELECT id,payload_hash FROM office_work_operations WHERE owner_key=$1 AND request_id=$2',[a.key,v.requestId])).rows[0];if(previous){if(previous.payload_hash!==hash(v))fail(409,'Submission reference already used with different details.');return {id:previous.id,repeated:true};}
    const target=(await accounts(c)).find(u=>u.key===v.accountKey);if(!target)fail(404,'Choose an active account for this staff appointment.');
    const {rows:[d]}=await c.query('SELECT owner_key,status FROM office_work_documents WHERE id=$1',[v.contractDocumentId]);if(!d||d.status!=='VERIFIED'||d.owner_key!==a.key)fail(409,'Attach your independently verified signed contract or appointment document.');
    let employee=(await c.query('SELECT * FROM office_trust_employees WHERE account_key=$1 FOR UPDATE',[v.accountKey])).rows[0];
    if(!employee){const id=randomUUID();await c.query('INSERT INTO office_trust_employees(id,account_key,employee_number,name,email,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[id,v.accountKey,v.employeeNumber,target.name,target.email,JSON.stringify(v)]);employee={id,version:0};}
    const id=randomUUID(),date=new Date().toISOString().slice(0,10),subject={...v,employmentId:employee.id,baseVersion:employee.version,date,period:date.slice(0,7),dueDate:date,reference:'TRUST-HR-'+v.requestId,description:v.conditions,documentId:v.contractDocumentId,legalName:target.name,email:target.email};
    await c.query("INSERT INTO office_work_operations(id,owner_key,owner_name,scope,supervisor_key,request_id,payload_hash,kind,title,period,due_date,subject,route) VALUES($1,$2,$3,'trust','FOUNDER',$4,$5,'TRUST_EMPLOYMENT',$6,$7,$8,$9::jsonb,'[\"ROOT_ADMIN\",\"FOUNDER\"]')",[id,a.key,a.name,v.requestId,hash(v),'Trust staff appointment: '+target.name,date.slice(0,7),date,JSON.stringify(subject)]);await audit(c,a,'TRUST_APPOINTMENT_PROPOSED',employee.id);await notices.queue(c,['ROLE:ROOT_ADMIN'],id,'STAGE_0','Trust staff appointment requires review');return {id};
   });
  });
  route('get',base,'/trust-legal-rules',async(req,res,a)=>{reader(a);return {policy:(await query("SELECT policy FROM office_trust_policy WHERE id='TRUST'")).rows[0]?.policy||null};});
  route('post',base,'/trust-legal-rules',async(req,res,a)=>{
   if(!a.founder)fail(403,'Founder must record the verified Trust employer rules.');
   const v=z.object({employerName:z.string().trim().min(3).max(180),registrationReference:z.string().trim().min(3).max(180),registrationDocumentId:z.string().uuid(),industry:z.string().trim().min(3).max(180),necAgreement:z.string().trim().min(5).max(500),effectiveFrom:day,effectiveTo:day,sourceDocumentId:z.string().uuid(),payFrequency:z.enum(['MONTHLY','FORTNIGHTLY','WEEKLY']),rules:z.string().trim().min(20).max(6000),legalBasisVerified:z.literal(true)}).strict().parse(req.body);if(v.effectiveTo<v.effectiveFrom)fail(400,'Effective dates are reversed.');
   await withTransaction(async c=>{for(const id of [v.sourceDocumentId,v.registrationDocumentId]){const {rows:[d]}=await c.query("SELECT status FROM office_work_documents WHERE id=$1",[id]);if(d?.status!=='VERIFIED')fail(409,'Employer registration and legal sources must be independently verified.');}await c.query("INSERT INTO office_trust_policy(id,policy,updated_by) VALUES('TRUST',$1::jsonb,$2) ON CONFLICT(id) DO UPDATE SET policy=EXCLUDED.policy,updated_by=EXCLUDED.updated_by,updated_at=NOW()",[JSON.stringify(v),a.key]);await c.query('INSERT INTO office_trust_policy_history(id,policy,actor) VALUES($1,$2::jsonb,$3)',[randomUUID(),JSON.stringify(v),a.key]);await audit(c,a,'TRUST_EMPLOYER_RULES_RECORDED','TRUST');});return {};
  });
 }
 async function applyAppointment(c,r,status){
  const {rows:[e]}=await c.query('SELECT * FROM office_trust_employees WHERE id=$1 FOR UPDATE',[r.subject.employmentId]);if(!e||e.version!==r.subject.baseVersion)fail(409,'The staff appointment changed. Return this request for correction.');
  if(status==='APPROVED')await c.query("UPDATE office_trust_employees SET employee_number=$1,details=$2::jsonb,status=$4,name=$5,email=$6,version=version+1 WHERE id=$3",[r.subject.employeeNumber,JSON.stringify(r.subject),e.id,r.subject.startDate>new Date().toISOString().slice(0,10)?'APPOINTED':'ACTIVE',r.subject.legalName,r.subject.email]);
  else if(['RETURNED','REJECTED'].includes(status)&&e.status!=='ACTIVE')await c.query('UPDATE office_trust_employees SET status=$1 WHERE id=$2',[status,e.id]);
 }
 async function preparePayroll(c,v,a){
  if(a.kind!=='trust'||a.line!=='ACCOUNTING')fail(403,'The Trust Accountant prepares Trust staff payroll.');
  const {rows:[r]}=await c.query("SELECT policy FROM office_trust_policy WHERE id='TRUST'");if(!r?.policy?.legalBasisVerified)fail(409,'Founder must record the independently verified Trust employer registration and payroll rules first.');
  const p=r.policy;if(v.date<p.effectiveFrom||v.date>p.effectiveTo)fail(409,'Trust payroll rules do not cover this pay date.');
  const maximum={MONTHLY:31,FORTNIGHTLY:14,WEEKLY:7}[p.payFrequency];if((Date.parse(v.payPeriodEnd)-Date.parse(v.payPeriodStart))/86400000+1>maximum)fail(400,'Pay dates exceed the verified frequency.');
  await lock(c,v.period);v.policySnapshot=p;
  for(const row of v.payroll){const {rows:[e]}=await c.query("SELECT e.*,s.version AS destination_version,s.status AS destination_status,s.currency AS destination_currency FROM office_trust_employees e JOIN office_work_salary s ON s.owner_key=e.account_key WHERE e.id=$1 AND e.status='ACTIVE'",[row.employmentId]);if(!e||e.destination_status!=='VERIFIED'||e.destination_currency!==v.currency)fail(409,'Each Trust payroll employee needs an approved appointment and independently verified salary destination in this currency.');if(v.payPeriodStart<e.details.startDate||v.payPeriodStart<e.details.effectiveFrom||v.payPeriodEnd>e.details.effectiveTo||v.currency!==e.details.currency||p.payFrequency!==e.details.payFrequency||cents(row.gross)<cents(e.details.minimumGross))fail(409,'Payroll must meet the approved contract dates, currency, frequency and minimum gross wage.');row.employmentVersion=e.version;row.destinationVersion=e.destination_version;}
 }
 async function issuePayslips(c,r){
  await lock(c,r.period);
  for(const row of r.subject.payroll){const {rows:[e]}=await c.query("SELECT e.*,s.version AS destination_version,s.status AS destination_status,s.currency AS destination_currency,s.method,s.masked FROM office_trust_employees e JOIN office_work_salary s ON s.owner_key=e.account_key WHERE e.id=$1 FOR UPDATE OF e,s",[row.employmentId]);if(!e||e.status!=='ACTIVE'||e.version!==row.employmentVersion||e.destination_status!=='VERIFIED'||e.destination_version!==row.destinationVersion||e.destination_currency!==r.subject.currency)fail(409,'Trust employment or salary details changed after preparation. Return the payroll for correction.');
   const {rows:[overlap]}=await c.query("SELECT id FROM office_work_payslips WHERE employment_id=$1 AND status<>'VOID' AND snapshot->>'currency'=$2 AND snapshot->>'payPeriodStart'<=$3 AND snapshot->>'payPeriodEnd'>=$4",[e.id,r.subject.currency,r.subject.payPeriodEnd,r.subject.payPeriodStart]);if(overlap)fail(409,'An authorised payslip already covers these Trust employee pay dates.');
   const snapshot={employeeName:e.name,employeeNumber:e.employee_number,jobTitle:e.details.jobTitle,companyName:r.subject.policySnapshot.employerName,period:r.period,payPeriodStart:r.subject.payPeriodStart,payPeriodEnd:r.subject.payPeriodEnd,payFrequency:r.subject.policySnapshot.payFrequency,currency:r.subject.currency,gross:row.gross,deductions:row.deductions,net:money(cents(row.gross)-cents(row.deductions)),deductionItems:row.deductionItems,policy:r.subject.policySnapshot,destinationVersion:e.destination_version,paymentMethod:e.method,maskedDestination:e.masked};
   await c.query("INSERT INTO office_work_payslips(id,operation_id,employment_id,account_key,employer_key,period,snapshot) VALUES($1,$2,$3,$4,'trust',$5,$6::jsonb)",[randomUUID(),r.id,e.id,e.account_key,r.period,JSON.stringify(snapshot)]);
  }
 }
 async function mayReadEvidence(a,id){
  const {rows}=await query("SELECT account_key FROM office_trust_employees WHERE details->>'contractDocumentId'=$1",[id]);return rows.some(r=>r.account_key===a.key)||rows.length>0&&a.kind==='trust'&&['MANAGEMENT','ACCOUNTING','FINANCE'].includes(a.line);
 }
 return {install,lock,preparePayroll,issuePayslips,applyAppointment,mayReadEvidence};
}
