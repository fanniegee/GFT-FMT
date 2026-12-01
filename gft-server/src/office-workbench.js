import {createTrustWorkforce,trustWorkforceSchema} from './office-trust-workforce.js';
import {readFileSync} from 'node:fs';
import {createOfficeNotices} from './office-workbench-notices.js';
import {renderGftPayslip,loadPayslipBranding} from './gft-payslip.js';
import {randomUUID,createHash} from 'node:crypto';
import multer from 'multer';
import sharp from 'sharp';
import {z} from 'zod';
import {createVault} from './gpts-money-security.js';
import {fail,cents,money,day,period,kinds,operationInput,validateOperation,parseStatement,periodSchema,lockPeriod,manualFor} from './office-workbench-domain.js';
const iso=v=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
const digest=v=>createHash('sha256').update(v).digest('hex');
const heads={'Companies Admin':['MANAGEMENT','companies:manage'],Accountant:['ACCOUNTING','bookkeeping:manage'],'Finance Admin':['FINANCE','finances:manage']};
const countryMethods={ZW:{name:'Zimbabwe',currencies:['USD','ZWG'],methods:['Bank transfer','EcoCash']},ZA:{name:'South Africa',currencies:['ZAR'],methods:['Bank transfer','FNB eWallet']},BW:{name:'Botswana',currencies:['BWP'],methods:['Bank transfer','Orange Money']},ZM:{name:'Zambia',currencies:['ZMW'],methods:['Bank transfer','Airtel Money']},MZ:{name:'Mozambique',currencies:['MZN'],methods:['Bank transfer','M-Pesa']},MW:{name:'Malawi',currencies:['MWK'],methods:['Bank transfer','Airtel Money']}};
const residenceNames=new Intl.DisplayNames(['en'],{type:'region'});
// Country-currency data: Unicode CLDR, distributed with its Unicode licence in src/data.
const currencyRegions=JSON.parse(readFileSync(new URL('./data/currency-regions.json',import.meta.url),'utf8')).supplemental.currencyData.region;
function residenceCurrencies(code){const today=new Date().toISOString().slice(0,10);const local=(currencyRegions[code]||[]).flatMap(r=>Object.entries(r).filter(([c,v])=>v._tender!=='false'&&(!v._from||v._from<=today)&&(!v._to||v._to>=today)).map(([c])=>c));return [...new Set([...local,'USD'])];}
for(const code of 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '))if(!countryMethods[code])countryMethods[code]={name:residenceNames.of(code),currencies:residenceCurrencies(code),methods:['Bank transfer']};
export function installOfficeWorkbench(app,{query,withTransaction,getAdmin,getCompanyStaff,getClinicStaff,getEmployee,getCookie,ensureCompanyOffices,ensureEmployment,ensureEmployees,sendEmail,isEmailConfigured=()=>false,startNotificationWorker=false,vault=createVault()}){
 const notices=createOfficeNotices({query,withTransaction,sendEmail,isEmailConfigured});
 let ready,imageWork=0,uploadsInFlight=0;
 async function ensure(){
  return ready??=(async()=>{await ensureCompanyOffices();await ensureEmployment();await ensureEmployees();await withTransaction(async c=>{await c.query(`
   ${periodSchema};
   CREATE TABLE IF NOT EXISTS office_work_documents(id UUID PRIMARY KEY,owner_key TEXT NOT NULL,owner_name TEXT NOT NULL,scope TEXT NOT NULL,supervisor_key TEXT NOT NULL,category TEXT NOT NULL,title TEXT NOT NULL,institution TEXT NOT NULL,expiry DATE,mime TEXT NOT NULL,filename TEXT NOT NULL,bytes BYTEA NOT NULL,checksum TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'SUBMITTED',reviewer TEXT,review_note TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE UNIQUE INDEX IF NOT EXISTS office_document_repeat ON office_work_documents(owner_key,checksum,category) WHERE status<>'RETURNED';
   CREATE TABLE IF NOT EXISTS office_work_operations(id UUID PRIMARY KEY,owner_key TEXT NOT NULL,owner_name TEXT NOT NULL,scope TEXT NOT NULL,supervisor_key TEXT NOT NULL,company_id UUID,request_id UUID NOT NULL,payload_hash TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,period TEXT NOT NULL,due_date DATE NOT NULL,subject JSONB NOT NULL,route JSONB NOT NULL,step INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'SUBMITTED',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(owner_key,request_id));
   CREATE UNIQUE INDEX IF NOT EXISTS office_operation_reference ON office_work_operations(scope,kind,(subject->>'reference')) WHERE status<>'RETURNED';
   CREATE TABLE IF NOT EXISTS office_work_audit(id UUID PRIMARY KEY,actor TEXT NOT NULL,scope TEXT NOT NULL,action TEXT NOT NULL,record_id TEXT,details JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS office_work_terms_history(id UUID PRIMARY KEY,employment_id UUID NOT NULL,company_id UUID NOT NULL,terms JSONB NOT NULL,status TEXT NOT NULL,actor TEXT NOT NULL,note TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS office_work_policy_history(id UUID PRIMARY KEY,company_id UUID NOT NULL,policy JSONB NOT NULL,actor TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS office_work_terms(employment_id UUID PRIMARY KEY,company_id UUID NOT NULL,prepared_by TEXT NOT NULL,terms JSONB NOT NULL,status TEXT NOT NULL DEFAULT 'SUBMITTED',reviewed_by TEXT,review_note TEXT,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS office_work_people(account_key TEXT PRIMARY KEY,company_id UUID NOT NULL,employment_id UUID NOT NULL UNIQUE,linked_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS office_work_salary(owner_key TEXT PRIMARY KEY,owner_name TEXT NOT NULL,scope TEXT NOT NULL,supervisor_key TEXT NOT NULL,residence TEXT NOT NULL,method TEXT NOT NULL,currency TEXT NOT NULL,masked TEXT NOT NULL,encrypted BYTEA NOT NULL,status TEXT NOT NULL DEFAULT 'SUBMITTED',version INTEGER NOT NULL DEFAULT 1,review_note TEXT,reviewer TEXT,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS office_work_salary_versions(owner_key TEXT NOT NULL,version INTEGER NOT NULL,encrypted BYTEA NOT NULL,status TEXT NOT NULL DEFAULT 'SUBMITTED',reviewer TEXT,review_note TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(owner_key,version));
   CREATE TABLE IF NOT EXISTS office_work_chart(company_id UUID NOT NULL,code TEXT NOT NULL,name TEXT NOT NULL,category TEXT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,PRIMARY KEY(company_id,code));
   CREATE TABLE IF NOT EXISTS office_work_statements(id UUID PRIMARY KEY,company_id UUID NOT NULL,period TEXT NOT NULL,reference TEXT NOT NULL,checksum TEXT NOT NULL,created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),status TEXT NOT NULL DEFAULT 'ACTIVE');
   CREATE UNIQUE INDEX IF NOT EXISTS office_statement_active_file ON office_work_statements(company_id,checksum) WHERE status='ACTIVE';
   CREATE TABLE IF NOT EXISTS office_work_statement_rows(id UUID PRIMARY KEY,statement_id UUID NOT NULL REFERENCES office_work_statements(id),company_id UUID NOT NULL,date DATE NOT NULL,reference TEXT NOT NULL,currency TEXT NOT NULL,amount NUMERIC(16,2) NOT NULL,entry_id UUID UNIQUE,reviewed_by TEXT,review_note TEXT,status TEXT NOT NULL DEFAULT 'UNMATCHED');
   CREATE TABLE IF NOT EXISTS office_work_policies(company_id UUID PRIMARY KEY,policy JSONB NOT NULL,updated_by TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS office_work_payslips(id UUID PRIMARY KEY,operation_id UUID NOT NULL REFERENCES office_work_operations(id),employment_id UUID NOT NULL,account_key TEXT,company_id UUID,employer_key TEXT NOT NULL,period TEXT NOT NULL,snapshot JSONB NOT NULL,status TEXT NOT NULL DEFAULT 'AUTHORISED',settlement_reference TEXT,settled_by TEXT,settled_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(operation_id,employment_id));
   CREATE UNIQUE INDEX IF NOT EXISTS office_payslip_once_per_cycle ON office_work_payslips(employer_key,employment_id,(snapshot->>'payPeriodStart'),(snapshot->>'payPeriodEnd'),(snapshot->>'currency')) WHERE status<>'VOID';
  `);});await query(trustWorkforceSchema);await notices.ensure();})().catch(e=>{ready=undefined;throw e;});
 }
 const audit=(c,a,action,id,details={})=>c.query('INSERT INTO office_work_audit(id,actor,scope,action,record_id,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[randomUUID(),a.key,a.scope,action,id,JSON.stringify(details)]);
 async function actor(req,office){
  if(office==='trust'){
   const r=await getAdmin(req);if(!r)fail(401,'Sign in to Trust Admin or Founder.');
   const h=heads[r.role],perms=r.deployment?.permissions||[];
   return {key:'trust:'+r.admin_id,id:String(r.admin_id),name:r.name,email:r.email,scope:'trust',supervisor:'FOUNDER',role:r.role,line:h&&perms.includes(h[1])?h[0]:null,founder:String(r.role).toUpperCase()==='FOUNDER',central:r.role==='Super Admin'||String(r.role).toUpperCase()==='FOUNDER',kind:'trust'};
  }
  if(office==='company'){
   const r=await getCompanyStaff(req);if(!r)fail(401,'Sign in to your company office.');
   const {rows:[s]}=await query('SELECT invited_by FROM company_office_staff WHERE id=$1 AND active',[r.id]);
   return {key:'company:'+r.id,id:String(r.id),name:r.name,email:r.email,scope:'company:'+r.company_id,companyId:r.company_id,supervisor:'trust:'+s.invited_by,role:r.line,line:r.line,kind:'company'};
  }
  if(office==='employee'){
   const r=await getEmployee(req);if(!r)fail(401,'Sign in to your employee workspace.');
   const prefix=r.scope.startsWith('company:')?'company:':r.scope.startsWith('department:')?'department:':r.scope.startsWith('clinic:')?'clinic:':'trust:';
   return {key:'employee:'+r.id,id:String(r.id),name:r.name,email:r.email,scope:r.scope,companyId:r.scope.startsWith('company:')?r.scope.slice(8):null,supervisor:prefix+r.supervisor_id,role:r.job_title,kind:'employee'};
  }
  if(office==='clinic'){
   const r=await getClinicStaff(req);if(!r)fail(401,'Sign in to Clinic staff.');
   const {rows:[s]}=await query('SELECT invited_by,invited_by_role FROM clinic_staff_users WHERE staff_id=$1',[r.staff_id]);
   return {key:'clinic:'+r.staff_id,id:String(r.staff_id),name:r.full_name,email:r.email,scope:'clinic:'+(r.department||'main'),supervisor:['FOUNDER','TRUST_ADMIN'].includes(s.invited_by_role)?'trust:'+s.invited_by:'clinic:'+s.invited_by,role:r.role,manager:['GGC_SUPER_ADMIN','CLINIC_ADMIN'].includes(r.role),kind:'clinic'};
  }
  if(['tv','library','spotlight'].includes(office)){
   const token=getCookie(req,'gft_department_session');
   const {rows:[r]}=token?await query('SELECT a.* FROM gft_department_sessions s JOIN gft_department_staff a ON a.id=s.staff_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.department=$2 AND a.password_hash IS NOT NULL',[digest(token),office]):{rows:[]};
   if(!r)fail(401,'Sign in to your department.');
   return {key:'department:'+r.id,id:String(r.id),name:r.name,email:r.email,scope:'department:'+office,supervisor:r.role==='SUPER_ADMIN'?'FOUNDER':'department:'+r.invited_by,role:r.role,manager:['SUPER_ADMIN','ADMIN'].includes(r.role),kind:'department'};
  }
  fail(404,'Unknown office.');
 }
 const documentAccess=(a,d)=>Boolean(a.central||d.owner_key===a.key||d.supervisor_key===a.key||d.supervisor_key==='FOUNDER'&&a.founder||a.kind==='trust'&&a.line==='MANAGEMENT'&&d.scope.startsWith('company:')||a.kind==='company'&&a.line==='MANAGEMENT'&&d.scope===a.scope||a.kind==='department'&&a.role==='SUPER_ADMIN'&&d.scope===a.scope||a.kind==='clinic'&&a.role==='GGC_SUPER_ADMIN'&&d.scope.startsWith('clinic:'));
 const permittedScope=(a,row)=>a.central||a.key===row.owner_key||a.key===row.supervisor_key||(a.kind==='trust'&&a.line&&(row.company_id||row.route.includes(a.line)));
 const trustWorkforce=createTrustWorkforce({query,withTransaction,audit,notices});
 const canReview=(a,row)=>{
  if(a.key===row.owner_key||row.status!=='SUBMITTED')return false;
  const target=row.route[row.step];
  if(target==='FOUNDER')return a.founder;
  if(target==='ROOT_ADMIN')return a.kind==='trust'&&a.role==='Super Admin';
  if(target==='SUPERVISOR')return a.key===row.supervisor_key||(row.supervisor_key==='FOUNDER'&&a.founder);
  return a.kind==='trust'&&a.line===target;
 };
 async function companyAccess(a,id,line,selfService=false){
  if(!selfService&&!a.line&&!a.central)fail(403,'Company office authority is required.');
  if(!id)fail(400,'Select the company.');
  if(a.companyId!==id&&!a.central&&!(a.kind==='trust'&&a.line))fail(403,'This company is outside your assignment.');
  if(line&&!a.founder&&a.line!==line)fail(403,'This action belongs to the '+line+' office.');
  const {rows:[c]}=await query("SELECT company_id,name,system_id FROM companies WHERE company_id=$1 AND UPPER(status)='ACTIVE'",[id]);if(!c)fail(404,'Active company unavailable.');return c;
 }
 function route(method,base,suffix,fn){
  app[method](base+suffix,async(req,res)=>{
   res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');
   try{if(method==='post'){const origin=req.get('origin');if(origin&&new URL(origin).host!==req.get('host'))fail(403,'Use this office website.');if(!suffix.endsWith('/upload')&&!req.is('application/json'))return res.sendStatus(415);}
    await ensure();const a=await actor(req,req.officeKind);const out=await fn(req,res,a);if(!res.headersSent)res.json({ok:true,...out});
   }catch(e){res.status(e instanceof z.ZodError?400:e.code==='23505'?409:e.status||500).json({error:e instanceof z.ZodError?'Check the submitted fields.':e.code==='23505'?'This reference or record already exists.':e.status?e.message:'Unable to complete the office action.'});}
  });
 }
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:8}}).single('document');
 for(const office of ['trust','company','employee','clinic','tv','library','spotlight']){
  const base=['tv','library','spotlight'].includes(office)?'/api/staff-admin/'+office+'/workbench':office==='employee'?'/api/general-employees/workbench':'/api/office-workbench/'+office;
  app.use(base,(req,res,next)=>{req.officeKind=office;next();});
  trustWorkforce.install(route,base);
  route('get',base,'/me',async(req,res,a)=>{
   const {rows:companies}=await query("SELECT company_id,name FROM companies WHERE UPPER(status)='ACTIVE' AND ($1::boolean OR company_id=$2::uuid) ORDER BY name",[Boolean(a.central||a.kind==='trust'&&a.line),a.companyId||null]);
   const {rows:own}=await query('SELECT * FROM office_work_salary WHERE owner_key=$1',[a.key]);
   const {rows:links}=await query('SELECT p.employment_id,p.company_id,e.employee_number,e.details,e.status,t.terms,t.status AS terms_status FROM office_work_people p JOIN company_employees e ON e.id=p.employment_id LEFT JOIN office_work_terms t ON t.employment_id=e.id WHERE p.account_key=$1',[a.key]);
   return {actor:{key:a.key,name:a.name,role:a.role,line:a.line,founder:Boolean(a.founder),central:Boolean(a.central),kind:a.kind,companyId:a.companyId},companies,manual:manualFor(a),countries:countryMethods,secureSalaryStorage:vault.configured(),salary:own[0]?{residence:own[0].residence,method:own[0].method,currency:own[0].currency,masked:own[0].masked,status:own[0].status,version:own[0].version,reviewNote:own[0].review_note}:null,employment:links[0]||null,trustEmployment:(await query('SELECT employee_number,details,status FROM office_trust_employees WHERE account_key=$1',[a.key])).rows[0]||null,kinds:Object.entries(kinds).filter(([k,v])=>k!=='TRUST_EMPLOYMENT'&&(k!=='TRUST_PAYROLL'||a.kind==='trust')&&(!v.line||a.line===v.line||a.founder)).map(([k])=>k)};
  });
  route('get',base,'/documents',async(req,res,a)=>{
   const {rows}=await query('SELECT id,owner_key,owner_name,scope,supervisor_key,category,title,institution,expiry,mime,status,review_note,created_at FROM office_work_documents WHERE owner_key=$1 OR supervisor_key=$1 OR $2::boolean OR (supervisor_key=\'FOUNDER\' AND $3::boolean) OR ($4::boolean AND scope LIKE \'company:%\') OR ($5::text IS NOT NULL AND scope=$5) OR ($6::boolean AND scope LIKE \'clinic:%\') ORDER BY created_at DESC LIMIT 300',[a.key,Boolean(a.central),Boolean(a.founder),Boolean(a.kind==='trust'&&a.line==='MANAGEMENT'),a.kind==='company'&&a.line==='MANAGEMENT'||a.kind==='department'&&a.role==='SUPER_ADMIN'?a.scope:null,Boolean(a.kind==='clinic'&&a.role==='GGC_SUPER_ADMIN')]);
   return {documents:rows.map(d=>({...d,canReview:d.owner_key!==a.key&&documentAccess(a,d)}))};
  });
  route('post',base,'/documents/upload',async(req,res,a)=>{
   if(uploadsInFlight>=2)fail(429,'Document uploads are busy. Retry shortly.');uploadsInFlight++;try{
   try{await new Promise((resolve,reject)=>upload(req,res,e=>e?reject(e):resolve()));}catch{fail(400,'Choose one PDF, JPEG or PNG file up to 5 MB.');}
   const v=z.object({category:z.enum(['CV','QUALIFICATION','IDENTITY','CONTRACT','SUPPORTING']),title:z.string().trim().min(2).max(180),institution:z.string().trim().max(180),expiry:z.union([day,z.literal('')])}).strict().parse(req.body);
   if(!req.file?.buffer?.length)fail(400,'Choose a document.');
   let bytes=req.file.buffer,mime,ext;
   if(bytes.subarray(0,5).toString()==='%PDF-'){if(!bytes.includes(Buffer.from('%%EOF')))fail(400,'Incomplete PDF document.');mime='application/pdf';ext='pdf';}
   else if(bytes[0]===0xff&&bytes[1]===0xd8||bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){if(imageWork>=1)fail(429,'Another image is being processed. Retry shortly.');imageWork++;try{bytes=await sharp(bytes,{limitInputPixels:20000000}).rotate().resize({width:4096,height:4096,fit:'inside',withoutEnlargement:true}).jpeg({quality:90}).toBuffer();}catch{fail(400,'Invalid image document.');}finally{imageWork--;}mime='image/jpeg';ext='jpg';}else fail(400,'Only PDF, JPEG and PNG documents are supported.');
   const id=randomUUID();await withTransaction(async c=>{const {rows:[count]}=await c.query('SELECT COUNT(*)::int AS n FROM office_work_documents WHERE owner_key=$1',[a.key]);if(count.n>=50)fail(409,'Your document limit is reached. Ask the office administrator for help.');await c.query('INSERT INTO office_work_documents(id,owner_key,owner_name,scope,supervisor_key,category,title,institution,expiry,mime,filename,bytes,checksum) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[id,a.key,a.name,a.scope,a.supervisor,v.category,v.title,v.institution,v.expiry||null,mime,id+'.'+ext,bytes,digest(bytes)]);await audit(c,a,'DOCUMENT_SUBMITTED',id,{category:v.category});await notices.queue(c,[a.supervisor],id,'DOCUMENT_SUBMITTED','Document awaiting your review');});return {id};
   }finally{uploadsInFlight--;}
  });
  route('get',base,'/documents/:id/download',async(req,res,a)=>{
   const id=z.string().uuid().parse(req.params.id),{rows:[d]}=await query('SELECT * FROM office_work_documents WHERE id=$1',[id]);
   if(!d)fail(404,'Document unavailable.');
   let allowed=documentAccess(a,d);
   if(!allowed&&a.kind==='trust'&&a.line){const {rows}=await query("SELECT route FROM office_work_operations WHERE subject->>'documentId'=$1",[id]);allowed=rows.some(r=>r.route.includes(a.line));}
   if(!allowed&&a.kind==='trust'&&a.line==='ACCOUNTING'){const {rows}=await query("SELECT employment_id FROM office_work_terms WHERE terms->>'sourceDocumentId'=$1",[id]);allowed=rows.length>0;}
   if(!allowed)allowed=await trustWorkforce.mayReadEvidence(a,id);
   if(!allowed)fail(404,'Document unavailable.');
   await audit({query},a,'DOCUMENT_DOWNLOADED',id);res.set('Content-Security-Policy',"sandbox; default-src 'none'");res.type(d.mime).attachment(d.filename).send(Buffer.from(d.bytes));
  });
  route('post',base,'/documents/:id/review',async(req,res,a)=>{
   const v=z.object({status:z.enum(['VERIFIED','RETURNED']),note:z.string().trim().min(5).max(1000)}).strict().parse(req.body),id=z.string().uuid().parse(req.params.id);
   await withTransaction(async c=>{const {rows:[d]}=await c.query('SELECT * FROM office_work_documents WHERE id=$1 FOR UPDATE',[id]);if(!d||d.owner_key===a.key||!documentAccess(a,d))fail(403,'Independent supervising review is required.');if(d.status!=='SUBMITTED')fail(409,'Document already reviewed.');await c.query('UPDATE office_work_documents SET status=$1,reviewer=$2,review_note=$3 WHERE id=$4',[v.status,a.key,v.note,id]);await audit(c,a,'DOCUMENT_'+v.status,id);await notices.queue(c,[d.owner_key],id,'DOCUMENT_'+v.status,'Your document has a review update');});return {};
  });
  route('post',base,'/salary',async(req,res,a)=>{
   const v=z.object({residence:z.string().regex(/^[A-Z]{2}$/),method:z.string().max(100),currency:z.string().regex(/^[A-Z]{3}$/),provider:z.string().trim().min(2).max(120),holder:z.string().trim().min(2).max(180),number:z.string().trim().regex(/^[A-Za-z0-9+ ._-]{4,80}$/),branch:z.string().trim().max(100),consent:z.literal(true),version:z.number().int().nonnegative()}).strict().parse(req.body);
   const options=countryMethods[v.residence];if(!options||!options.methods.includes(v.method)||!options.currencies.includes(v.currency))fail(400,'Choose a payment method and currency available for the selected country.');
   if(v.method!=='Bank transfer'){const prefix={ZW:'+263',ZA:'+27',BW:'+267',ZM:'+260',MZ:'+258',MW:'+265'}[v.residence];const number=v.number.replace(/[ ()-]/g,'');if(!prefix||!number.startsWith(prefix)||!/^\+[1-9]\d{7,14}$/.test(number))fail(400,'Enter the mobile-wallet number with its country calling code.');v.number=number;v.provider=v.method;}
   const encrypted=vault.seal(v,'salary:'+a.key+':'+(v.version+1)),masked='••••'+v.number.slice(-4);
   await withTransaction(async c=>{const {rows:[old]}=await c.query('SELECT version FROM office_work_salary WHERE owner_key=$1 FOR UPDATE',[a.key]);if((old?.version||0)!==v.version)fail(409,'Payment details changed. Refresh before saving.');await c.query("INSERT INTO office_work_salary(owner_key,scope,supervisor_key,residence,method,currency,masked,encrypted,owner_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(owner_key) DO UPDATE SET residence=EXCLUDED.residence,method=EXCLUDED.method,currency=EXCLUDED.currency,masked=EXCLUDED.masked,encrypted=EXCLUDED.encrypted,status='SUBMITTED',version=office_work_salary.version+1,review_note=NULL,reviewer=NULL,updated_at=NOW()",[a.key,a.scope,a.supervisor,v.residence,v.method,v.currency,masked,encrypted,a.name]);await c.query('INSERT INTO office_work_salary_versions(owner_key,version,encrypted) VALUES($1,$2,$3)',[a.key,v.version+1,encrypted]);await audit(c,a,'SALARY_DESTINATION_CHANGED',a.key,{country:v.residence,method:v.method});await notices.queue(c,[a.key,a.supervisor,'ROLE:ACCOUNTING'],a.key,'SALARY_CHANGED_'+(v.version+1),'Salary receiving details changed');});return {};
  });
  route('get',base,'/salary-review',async(req,res,a)=>{
   const {rows}=await query('SELECT owner_key,owner_name,scope,supervisor_key,residence,method,currency,masked,status,version,review_note FROM office_work_salary ORDER BY updated_at DESC LIMIT 1000');
   return {destinations:rows.filter(r=>a.founder||a.key===r.supervisor_key||a.kind==='trust'&&['ACCOUNTING','FINANCE'].includes(a.line)||a.kind==='company'&&a.line==='ACCOUNTING'&&r.scope===a.scope).filter(r=>r.owner_key!==a.key)};
  });
  route('post',base,'/salary-review',async(req,res,a)=>{
   const v=z.object({ownerKey:z.string().max(160),version:z.number().int(),action:z.enum(['VIEW','VERIFIED','RETURNED']),note:z.string().trim().min(5).max(1000)}).strict().parse(req.body);
   return await withTransaction(async c=>{const {rows:[r]}=await c.query('SELECT * FROM office_work_salary WHERE owner_key=$1 FOR UPDATE',[v.ownerKey]);if(!r||r.owner_key===a.key||!(a.founder||a.key===r.supervisor_key||a.kind==='trust'&&['ACCOUNTING','FINANCE'].includes(a.line)||a.kind==='company'&&a.line==='ACCOUNTING'&&r.scope===a.scope))fail(403,'Payroll review is outside your authority.');if(r.version!==v.version)fail(409,'Payment details changed; review the current version.');await audit(c,a,'SALARY_DETAILS_'+v.action,r.owner_key,{version:r.version,reason:v.note});if(v.action==='VIEW')return {details:vault.open(r.encrypted,'salary:'+r.owner_key+':'+r.version)};await c.query('UPDATE office_work_salary_versions SET status=$1,reviewer=$2,review_note=$3 WHERE owner_key=$4 AND version=$5',[v.action,a.key,v.note,r.owner_key,r.version]);await c.query('UPDATE office_work_salary SET status=$1,reviewer=$2,review_note=$3 WHERE owner_key=$4',[v.action,a.key,v.note,r.owner_key]);return {};});
  });
  route('get',base,'/people',async(req,res,a)=>{
   const companyId=z.string().uuid().parse(req.query.companyId);await companyAccess(a,companyId);if(!a.founder&&!['MANAGEMENT','ACCOUNTING'].includes(a.line))fail(403,'People records require Management or Accounting.');
   const {rows:employment}=await query('SELECT id,employee_number,details,status FROM company_employees WHERE company_id=$1 ORDER BY employee_number',[companyId]);
   const {rows:accounts}=await query("SELECT 'employee:'||id::text AS key,name,email FROM gft_general_employees WHERE scope=$1 AND active UNION ALL SELECT 'company:'||id::text,name,email FROM company_office_staff WHERE company_id=$2 AND active",['company:'+companyId,companyId]);
   const {rows:links}=await query('SELECT account_key,employment_id FROM office_work_people WHERE company_id=$1',[companyId]);const {rows:terms}=await query('SELECT * FROM office_work_terms WHERE company_id=$1',[companyId]);return {employment,accounts,links,terms};
  });
  route('post',base,'/people/terms',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),employmentId:z.string().uuid(),occupation:z.string().trim().min(2).max(180),necGrade:z.string().trim().min(2).max(180),sourceDocumentId:z.string().uuid(),effectiveFrom:day,effectiveTo:day,currency:z.string().regex(/^[A-Z]{3}$/),minimumGross:z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),payFrequency:z.enum(['MONTHLY','FORTNIGHTLY','WEEKLY']),conditions:z.string().trim().min(10).max(4000)}).strict().parse(req.body);
   await companyAccess(a,v.companyId);if(!a.founder&&!['MANAGEMENT','ACCOUNTING'].includes(a.line))fail(403,'Management or Accounting must prepare employee terms.');if(v.effectiveTo<v.effectiveFrom)fail(400,'Employment term dates are reversed.');
   await withTransaction(async c=>{const {rows:[e]}=await c.query('SELECT id,version FROM company_employees WHERE id=$1 AND company_id=$2 FOR UPDATE',[v.employmentId,v.companyId]);if(!e)fail(404,'Employment record unavailable.');v.employmentVersion=e.version;const {rows:[d]}=await c.query('SELECT owner_key,status FROM office_work_documents WHERE id=$1',[v.sourceDocumentId]);if(!d||d.status!=='VERIFIED'||!(d.owner_key===a.key||a.central))fail(409,'Use your independently verified source document.');
    await c.query("INSERT INTO office_work_terms(employment_id,company_id,prepared_by,terms) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(employment_id) DO UPDATE SET prepared_by=EXCLUDED.prepared_by,terms=EXCLUDED.terms,status='SUBMITTED',reviewed_by=NULL,review_note=NULL,updated_at=NOW()",[v.employmentId,v.companyId,a.key,JSON.stringify(v)]);await c.query("INSERT INTO office_work_terms_history(id,employment_id,company_id,terms,status,actor) VALUES($1,$2,$3,$4::jsonb,'SUBMITTED',$5)",[randomUUID(),v.employmentId,v.companyId,JSON.stringify(v),a.key]);await audit(c,a,'EMPLOYMENT_TERMS_SUBMITTED',v.employmentId);});return {};
  });
  route('post',base,'/people/terms/review',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),employmentId:z.string().uuid(),status:z.enum(['VERIFIED','RETURNED']),note:z.string().trim().min(5).max(1000)}).strict().parse(req.body);await companyAccess(a,v.companyId,'ACCOUNTING');if(a.kind!=='trust')fail(403,'Independent central Accounting review is required.');
   await withTransaction(async c=>{const {rows:[r]}=await c.query('SELECT * FROM office_work_terms WHERE employment_id=$1 AND company_id=$2 FOR UPDATE',[v.employmentId,v.companyId]);if(!r||r.prepared_by===a.key)fail(403,'An independent central reviewer must verify the employee terms.');if(r.status!=='SUBMITTED')fail(409,'Terms were already reviewed.');await c.query('UPDATE office_work_terms SET status=$1,reviewed_by=$2,review_note=$3 WHERE employment_id=$4',[v.status,a.key,v.note,v.employmentId]);await c.query('INSERT INTO office_work_terms_history(id,employment_id,company_id,terms,status,actor,note) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7)',[randomUUID(),v.employmentId,v.companyId,JSON.stringify(r.terms),v.status,a.key,v.note]);await audit(c,a,'EMPLOYMENT_TERMS_'+v.status,v.employmentId,{reason:v.note});});return {};
  });
  route('post',base,'/people/link',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),employmentId:z.string().uuid(),accountKey:z.string().regex(/^(employee|company):[a-f0-9-]{36}$/)}).strict().parse(req.body);await companyAccess(a,v.companyId,'MANAGEMENT');
   await withTransaction(async c=>{const {rows:[e]}=await c.query('SELECT details FROM company_employees WHERE id=$1 AND company_id=$2 FOR UPDATE',[v.employmentId,v.companyId]);
    const [type,id]=v.accountKey.split(':'),{rows:[u]}=type==='employee'?await c.query('SELECT name,email FROM gft_general_employees WHERE id=$1 AND scope=$2 AND active',[id,'company:'+v.companyId]):await c.query('SELECT name,email FROM company_office_staff WHERE id=$1 AND company_id=$2 AND active',[id,v.companyId]);
    const normal=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
    if(!e||!u||!e.details.email||normal(e.details.email)!==normal(u.email)||normal(e.details.fullName)!==normal(u.name))fail(409,'The employment name and email must match this active company account exactly. Correct the formal employment record first.');
    await c.query('INSERT INTO office_work_people(account_key,company_id,employment_id,linked_by) VALUES($1,$2,$3,$4)',[v.accountKey,v.companyId,v.employmentId,a.key]);await audit(c,a,'EMPLOYMENT_ACCOUNT_LINKED',v.employmentId,{accountKey:v.accountKey});});return {};
  });
  route('get',base,'/payroll-employees',async(req,res,a)=>{
   const companyId=z.string().uuid().parse(req.query.companyId);await companyAccess(a,companyId,'ACCOUNTING');
   const {rows}=await query("SELECT e.id,e.employee_number,e.details->>'fullName' AS name,e.details->>'jobTitle' AS job_title,e.status,p.account_key,s.status AS salary_status,t.status AS terms_status FROM company_employees e LEFT JOIN office_work_people p ON p.employment_id=e.id LEFT JOIN office_work_salary s ON s.owner_key=p.account_key LEFT JOIN office_work_terms t ON t.employment_id=e.id WHERE e.company_id=$1 ORDER BY e.employee_number",[companyId]);return {employees:rows};
  });
  route('get',base,'/operations',async(req,res,a)=>{
   const {rows}=await query('SELECT * FROM office_work_operations ORDER BY created_at DESC LIMIT 1000');
   return {operations:rows.filter(r=>permittedScope(a,r)||canReview(a,r)).map(r=>({...r,canReview:canReview(a,r),overdue:r.status==='SUBMITTED'&&iso(r.due_date)<new Date().toISOString().slice(0,10)}))};
  });
  route('post',base,'/operations',async(req,res,a)=>{
   const v=operationInput.parse(req.body);validateOperation(v);if(v.kind==='TRUST_EMPLOYMENT')fail(400,'Use Trust staff appointments for contract-backed employment records.');if(v.kind==='TRUST_PAYROLL'&&v.companyId)fail(400,'Trust payroll must not be charged to a company workspace.');
   if(kinds[v.kind].line&&!a.founder&&a.line!==kinds[v.kind].line)fail(403,'Prepare this record in its assigned office.');
   if(v.companyId)await companyAccess(a,v.companyId,null,!kinds[v.kind].line);else if(kinds[v.kind].money&&v.kind!=='TRUST_PAYROLL')fail(400,'Select the company for this financial record.');
   const scope=v.companyId?'company:'+v.companyId:a.scope,id=randomUUID(),hash=digest(JSON.stringify(v));
   let routePlan=[...kinds[v.kind].route];if(a.kind==='trust')routePlan=routePlan.filter(x=>x!==a.line);if(!routePlan.length)routePlan=['FOUNDER'];if(a.founder&&!kinds[v.kind].line)routePlan=['ROOT_ADMIN'];
   if(a.founder&&routePlan.includes('FOUNDER'))fail(403,'A separate preparer must submit financial requests for Founder approval.');
   return await withTransaction(async c=>{
    const {rows:[old]}=await c.query('SELECT id,payload_hash FROM office_work_operations WHERE owner_key=$1 AND request_id=$2',[a.key,v.requestId]);if(old){if(old.payload_hash!==hash)fail(409,'Submission reference was already used with different details.');return {id:old.id,repeated:true};}
    if(v.companyId)await lockPeriod(c,v.companyId,v.period);else if(v.kind==='TRUST_PAYROLL')await trustWorkforce.preparePayroll(c,v,a);
    if(v.documentId){const {rows:[d]}=await c.query('SELECT owner_key FROM office_work_documents WHERE id=$1',[v.documentId]);if(!d||d.owner_key!==a.key)fail(403,'Attach your own submitted document.');}
    if(v.kind==='PAYROLL'){
     const {rows:[policy]}=await c.query('SELECT policy FROM office_work_policies WHERE company_id=$1',[v.companyId]);
     if(!policy?.policy?.legalBasisVerified)fail(409,'This company needs a verified Zimbabwe payroll rule pack and employment classification before payroll submission. Use Legal rules to record the applicable law, NEC agreement, grade and effective dates.');
     if(v.date<policy.policy.effectiveFrom||v.date>policy.policy.effectiveTo)fail(409,'The payroll policy does not cover this reporting period.');const cycleDays=(Date.parse(v.payPeriodEnd)-Date.parse(v.payPeriodStart))/86400000+1;const maximum={MONTHLY:31,FORTNIGHTLY:14,WEEKLY:7}[policy.policy.payFrequency];if(cycleDays>maximum)fail(400,'Payroll dates exceed the verified pay frequency.');
     for(const row of v.payroll){const {rows:[e]}=await c.query("SELECT e.id,e.version AS employment_version,p.account_key,s.status,s.currency,s.version FROM company_employees e LEFT JOIN office_work_people p ON p.employment_id=e.id LEFT JOIN office_work_salary s ON s.owner_key=p.account_key WHERE e.id=$1 AND e.company_id=$2 AND e.status='ACTIVE'",[row.employmentId,v.companyId]);if(!e?.account_key||e.status!=='VERIFIED')fail(409,'Each payroll employee must have an active employment record, linked account and independently verified salary destination.');
      if(e.currency!==v.currency)fail(409,'The verified salary destination must receive the payroll currency. No automatic currency conversion is assumed.');
      const {rows:[t]}=await c.query("SELECT terms FROM office_work_terms WHERE employment_id=$1 AND company_id=$2 AND status='VERIFIED'",[row.employmentId,v.companyId]);
      if(!t||t.terms.employmentVersion!==e.employment_version||v.payPeriodStart<t.terms.effectiveFrom||v.payPeriodEnd>t.terms.effectiveTo)fail(409,'Each payroll employee needs independently verified occupation/NEC terms covering this period.');
      if(t.terms.currency!==v.currency||t.terms.payFrequency!==policy.policy.payFrequency||cents(row.gross)<cents(t.terms.minimumGross))fail(409,'Payroll must meet the verified employee currency, pay frequency and minimum gross wage.');
      row.termsSnapshot=t.terms;row.destinationVersion=e.version;
     }
     v.policySnapshot=policy.policy;
    }
    await c.query('INSERT INTO office_work_operations(id,owner_key,owner_name,scope,supervisor_key,company_id,request_id,payload_hash,kind,title,period,due_date,subject,route) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb)',[id,a.key,a.name,scope,a.supervisor,v.companyId||null,v.requestId,hash,v.kind,v.title,v.period,v.dueDate,JSON.stringify(v),JSON.stringify(routePlan)]);await audit(c,a,'OPERATION_SUBMITTED',id,{kind:v.kind});await notices.queue(c,[routePlan[0]==='SUPERVISOR'?a.supervisor:routePlan[0]==='FOUNDER'?'FOUNDER':'ROLE:'+routePlan[0]],id,'STAGE_0','Office request awaiting review');return {id};
   });
  });
  route('post',base,'/operations/:id/review',async(req,res,a)=>{
   const v=z.object({decision:z.enum(['APPROVE','RETURN','REJECT']),note:z.string().trim().min(5).max(1000),step:z.number().int().nonnegative()}).strict().parse(req.body),id=z.string().uuid().parse(req.params.id);
   await withTransaction(async c=>{const {rows:[r]}=await c.query('SELECT * FROM office_work_operations WHERE id=$1 FOR UPDATE',[id]);if(!r||!canReview(a,r))fail(403,'This stage requires an independent authorised office.');if(r.step!==v.step)fail(409,'This request changed. Refresh before reviewing.');if(r.company_id)await lockPeriod(c,r.company_id,r.period);
    const next=r.step+1,done=next===r.route.length,status=v.decision==='RETURN'?'RETURNED':v.decision==='REJECT'?'REJECTED':done?(kinds[r.kind].money?'AUTHORISED':'APPROVED'):'SUBMITTED';
    await c.query('UPDATE office_work_operations SET step=$1,status=$2 WHERE id=$3',[v.decision==='APPROVE'?next:r.step,status,id]);await audit(c,a,'OPERATION_'+v.decision,id,{step:r.step,note:v.note,status});await notices.queue(c,[r.owner_key],id,'DECISION_'+r.step+'_'+v.decision,'Your office request has an update');if(status==='SUBMITTED'){const target=r.route[next];await notices.queue(c,[target==='SUPERVISOR'?r.supervisor_key:target==='FOUNDER'?'FOUNDER':'ROLE:'+target],id,'STAGE_'+next,'Office request awaiting review');}
    if(r.kind==='TRUST_EMPLOYMENT'&&status!=='SUBMITTED')await trustWorkforce.applyAppointment(c,r,status);
    if(r.kind==='TRUST_PAYROLL'&&status==='AUTHORISED')await trustWorkforce.issuePayslips(c,r);
    if(r.kind==='PAYROLL'&&status==='AUTHORISED'){
     const {rows:[company]}=await c.query('SELECT name FROM companies WHERE company_id=$1',[r.company_id]);
     for(const row of r.subject.payroll){const {rows:[e]}=await c.query('SELECT e.employee_number,e.version AS employment_version,e.status AS employment_status,e.details,p.account_key,s.version AS destination_version,s.status AS destination_status,s.method,s.masked,s.currency AS destination_currency FROM company_employees e JOIN office_work_people p ON p.employment_id=e.id JOIN office_work_salary s ON s.owner_key=p.account_key WHERE e.id=$1 AND e.company_id=$2 FOR UPDATE OF e,s',[row.employmentId,r.company_id]);if(!e||e.employment_status!=='ACTIVE'||e.employment_version!==row.termsSnapshot.employmentVersion||e.destination_status!=='VERIFIED'||e.destination_currency!==r.subject.currency)fail(409,'An employee salary destination is no longer verified. Return the payroll for correction.');
      if(e.destination_version!==row.destinationVersion)fail(409,'Salary receiving details changed after payroll preparation. Return the payroll for correction.');
      const {rows:[liveTerms]}=await c.query("SELECT terms FROM office_work_terms WHERE employment_id=$1 AND status='VERIFIED'",[row.employmentId]);
      if(!liveTerms||JSON.stringify(liveTerms.terms)!==JSON.stringify(row.termsSnapshot))fail(409,'Employee terms changed after payroll preparation. Return this payroll for correction.');
      const {rows:[overlap]}=await c.query("SELECT id FROM office_work_payslips WHERE employment_id=$1 AND company_id=$2 AND status<>'VOID' AND snapshot->>'currency'=$3 AND snapshot->>'payPeriodStart'<=$4 AND snapshot->>'payPeriodEnd'>=$5",[row.employmentId,r.company_id,r.subject.currency,r.subject.payPeriodEnd,r.subject.payPeriodStart]);if(overlap)fail(409,'An authorised payslip already covers these employee pay dates and currency.');
      const snapshot={employeeName:e.details.fullName,employeeNumber:e.employee_number,jobTitle:e.details.jobTitle,companyName:company.name,period:r.period,payPeriodStart:r.subject.payPeriodStart,payPeriodEnd:r.subject.payPeriodEnd,payFrequency:r.subject.policySnapshot.payFrequency,currency:r.subject.currency,gross:row.gross,deductions:row.deductions,net:money(cents(row.gross)-cents(row.deductions)),policy:r.subject.policySnapshot,destinationVersion:e.destination_version,paymentMethod:e.method,maskedDestination:e.masked,deductionItems:row.deductionItems||[]};
      await c.query('INSERT INTO office_work_payslips(id,operation_id,employment_id,account_key,company_id,period,snapshot,employer_key) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',[randomUUID(),id,row.employmentId,e.account_key,r.company_id,r.period,JSON.stringify(snapshot),r.scope]);
     }
    }
   });return {};
  });
  route('post',base,'/operations/:id/void-payroll',async(req,res,a)=>{
   if(!a.founder)fail(403,'Founder must void an authorised payroll.');
   const id=z.string().uuid().parse(req.params.id),{note}=z.object({note:z.string().trim().min(5).max(1000)}).strict().parse(req.body);
   await withTransaction(async c=>{const {rows:[r]}=await c.query('SELECT * FROM office_work_operations WHERE id=$1 FOR UPDATE',[id]);if(!r||!['PAYROLL','TRUST_PAYROLL'].includes(r.kind)||r.status!=='AUTHORISED')fail(409,'Only an authorised, unsettled payroll can be voided.');if(r.company_id)await lockPeriod(c,r.company_id,r.period);else await trustWorkforce.lock(c,r.period);const {rows:[paid]}=await c.query('SELECT id FROM office_work_payslips WHERE operation_id=$1 AND settled_at IS NOT NULL',[id]);if(paid)fail(409,'A settled payroll requires the existing verified refund or adjustment process.');await c.query("UPDATE office_work_operations SET status='VOID' WHERE id=$1",[id]);await c.query("UPDATE office_work_payslips SET status='VOID' WHERE operation_id=$1",[id]);await audit(c,a,'UNSETTLED_PAYROLL_VOIDED',id,{reason:note});});return {};
  });
  route('get',base,'/chart',async(req,res,a)=>{
   const companyId=z.string().uuid().parse(req.query.companyId);await companyAccess(a,companyId,'ACCOUNTING');return {accounts:(await query('SELECT * FROM office_work_chart WHERE company_id=$1 ORDER BY code',[companyId])).rows};
  });
  route('post',base,'/chart',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),code:z.string().regex(/^[A-Za-z0-9-]{1,30}$/),name:z.string().trim().min(2).max(100),category:z.enum(['ASSET','LIABILITY','EQUITY','INCOME','EXPENSE'])}).strict().parse(req.body);await companyAccess(a,v.companyId,'ACCOUNTING');await withTransaction(async c=>{await c.query('INSERT INTO office_work_chart(company_id,code,name,category) VALUES($1,$2,$3,$4)',[v.companyId,v.code,v.name,v.category]);await audit(c,a,'ACCOUNT_CREATED',v.code);});return {};
  });
  route('post',base,'/statements',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),period,reference:z.string().trim().min(2).max(160),csv:z.string().max(250000)}).strict().parse(req.body);await companyAccess(a,v.companyId,'ACCOUNTING');const rows=parseStatement(v.csv);if(rows.some(r=>r.date.slice(0,7)!==v.period))fail(400,'All statement lines must belong to the selected period.');
   const id=randomUUID();await withTransaction(async c=>{await lockPeriod(c,v.companyId,v.period);await c.query('INSERT INTO office_work_statements(id,company_id,period,reference,checksum,created_by) VALUES($1,$2,$3,$4,$5,$6)',[id,v.companyId,v.period,v.reference,digest(v.csv),a.key]);for(const row of rows)await c.query('INSERT INTO office_work_statement_rows(id,statement_id,company_id,date,reference,currency,amount) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),id,v.companyId,row.date,row.reference,row.currency,row.amount]);await audit(c,a,'STATEMENT_IMPORTED',id,{rows:rows.length});});return {id};
  });
  route('get',base,'/reconciliation',async(req,res,a)=>{
   const companyId=z.string().uuid().parse(req.query.companyId);await companyAccess(a,companyId,'ACCOUNTING');
   const rows=(await query("SELECT r.*,s.period,s.reference AS statement_reference FROM office_work_statement_rows r JOIN office_work_statements s ON s.id=r.statement_id WHERE r.company_id=$1 AND s.status='ACTIVE' ORDER BY r.date,r.id LIMIT 1000",[companyId])).rows;
   const entries=(await query("SELECT l.entry_id,l.reference,l.currency,CASE WHEN UPPER(TRIM(l.entry_type)) IN('CREDIT','DEPOSIT') THEN l.amount WHEN UPPER(TRIM(l.entry_type)) IN('DEBIT','WITHDRAWAL') THEN -l.amount END AS amount,l.created_at FROM ledger_entries l JOIN wallets w ON w.wallet_id=l.wallet_id JOIN companies c ON c.system_id=w.owner_system_id WHERE c.company_id=$1 AND NOT EXISTS(SELECT 1 FROM beneficiaries b WHERE b.system_id=w.owner_system_id) ORDER BY l.created_at DESC LIMIT 2000",[companyId])).rows;
   return {rows,entries,statements:(await query('SELECT id,reference,period,status,created_by FROM office_work_statements WHERE company_id=$1 ORDER BY created_at DESC LIMIT 300',[companyId])).rows};
  });
  route('post',base,'/statements/:id/void',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),note:z.string().trim().min(5).max(1000)}).strict().parse(req.body);await companyAccess(a,v.companyId,'ACCOUNTING');if(a.kind!=='trust')fail(403,'An independent central Accounting reviewer must void a statement.');
   await withTransaction(async c=>{const {rows:[r]}=await c.query('SELECT * FROM office_work_statements WHERE id=$1 AND company_id=$2 FOR UPDATE',[z.string().uuid().parse(req.params.id),v.companyId]);if(!r||r.status!=='ACTIVE')fail(409,'Active statement unavailable.');if(r.created_by===a.key)fail(403,'A different authorised office must review this cancellation.');await lockPeriod(c,v.companyId,r.period);const {rows:[used]}=await c.query("SELECT id FROM office_work_statement_rows WHERE statement_id=$1 AND status<>'UNMATCHED' LIMIT 1",[r.id]);if(used)fail(409,'A reconciled statement cannot be voided using this action.');await c.query("UPDATE office_work_statements SET status='VOID' WHERE id=$1",[r.id]);await audit(c,a,'UNMATCHED_STATEMENT_VOIDED',r.id,{reason:v.note});});return {};
  });
  route('post',base,'/reconciliation',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),rowId:z.string().uuid(),entryId:z.string().uuid(),note:z.string().trim().min(5).max(1000)}).strict().parse(req.body);await companyAccess(a,v.companyId,'ACCOUNTING');
   await withTransaction(async c=>{const {rows:[r]}=await c.query("SELECT r.* FROM office_work_statement_rows r JOIN office_work_statements s ON s.id=r.statement_id WHERE r.id=$1 AND r.company_id=$2 AND s.status='ACTIVE' FOR UPDATE OF r,s",[v.rowId,v.companyId]);if(!r)fail(404,'Statement line unavailable.');await lockPeriod(c,v.companyId,iso(r.date).slice(0,7));if(r.status!=='UNMATCHED')fail(409,'Statement line already reconciled.');
    const {rows:[entry]}=await c.query("SELECT l.reference,l.currency,CASE WHEN UPPER(TRIM(l.entry_type)) IN('CREDIT','DEPOSIT') THEN l.amount WHEN UPPER(TRIM(l.entry_type)) IN('DEBIT','WITHDRAWAL') THEN -l.amount END AS amount,l.created_at FROM ledger_entries l JOIN wallets w ON w.wallet_id=l.wallet_id JOIN companies c ON c.system_id=w.owner_system_id WHERE l.entry_id=$1 AND c.company_id=$2 AND NOT EXISTS(SELECT 1 FROM beneficiaries b WHERE b.system_id=w.owner_system_id)",[v.entryId,v.companyId]);
    if(!entry||entry.reference!==r.reference||entry.currency.trim()!==r.currency||Number(entry.amount)!==Number(r.amount)||new Date(entry.created_at).toISOString().slice(0,10)!==iso(r.date))fail(409,'The ledger entry must match this company, reference, currency, signed amount and date.');
    await c.query("UPDATE office_work_statement_rows SET entry_id=$1,status='RECONCILED',reviewed_by=$2,review_note=$3 WHERE id=$4",[v.entryId,a.key,v.note,v.rowId]);await audit(c,a,'STATEMENT_RECONCILED',v.rowId,{entryId:v.entryId,reason:v.note});});return {};
  });
  route('post',base,'/periods',async(req,res,a)=>{
   const v=z.object({companyId:z.string().uuid(),period,action:z.enum(['CLOSE','REOPEN']),note:z.string().trim().min(5).max(1000)}).strict().parse(req.body);await companyAccess(a,v.companyId,'ACCOUNTING');if(v.action==='REOPEN'&&!a.founder)fail(403,'Founder must reopen a closed reporting period.');
   await withTransaction(async c=>{await c.query('INSERT INTO office_work_periods(company_id,period) VALUES($1,$2) ON CONFLICT DO NOTHING',[v.companyId,v.period]);const {rows:[state]}=await c.query('SELECT status FROM office_work_periods WHERE company_id=$1 AND period=$2 FOR UPDATE',[v.companyId,v.period]);if(state.status===(v.action==='CLOSE'?'CLOSED':'OPEN'))fail(409,'Period already has that status.');
    if(v.action==='CLOSE'){
     const {rows:[pending]}=await c.query("SELECT (SELECT COUNT(*) FROM office_work_operations WHERE company_id=$1 AND period=$2 AND status='SUBMITTED')+(SELECT COUNT(*) FROM office_work_statement_rows r JOIN office_work_statements s ON s.id=r.statement_id WHERE r.company_id=$1 AND s.period=$2 AND s.status='ACTIVE' AND r.status='UNMATCHED')+(SELECT COUNT(*) FROM company_office_records WHERE company_id=$1 AND details->>'date' LIKE $2||'%' AND status='SUBMITTED') AS n",[v.companyId,v.period]);if(Number(pending.n))fail(409,'Resolve submitted office records and statement exceptions before closing.');
     const {rows}=await c.query("SELECT currency,SUM((x->>'debit')::numeric-(x->>'credit')::numeric) AS difference FROM company_office_records CROSS JOIN LATERAL jsonb_array_elements(details->'lines') x WHERE company_id=$1 AND kind='JOURNAL' AND status='REVIEWED' AND details->>'date' LIKE $2||'%' GROUP BY currency",[v.companyId,v.period]);if(rows.some(r=>Number(r.difference)!==0))fail(409,'Reviewed journals do not balance.');
    }
    await c.query('UPDATE office_work_periods SET status=$1,closed_by=$2,closed_at=NOW(),close_note=$3 WHERE company_id=$4 AND period=$5',[v.action==='CLOSE'?'CLOSED':'OPEN',a.key,v.note,v.companyId,v.period]);await audit(c,a,'PERIOD_'+v.action,v.companyId,{period:v.period,reason:v.note});});return {};
  });
  route('get',base,'/overview',async(req,res,a)=>{
   if(!a.line&&!a.central)fail(403,'Office management authority required.');
   const {rows}=await query("SELECT c.company_id,c.name,(SELECT COUNT(*) FROM company_office_staff s WHERE s.company_id=c.company_id AND s.active AND s.password_hash IS NOT NULL AND ($3::text IS NULL OR s.line=$3)) AS officers,(SELECT COUNT(*) FROM company_office_tasks t WHERE t.company_id=c.company_id AND t.status NOT IN('COMPLETED') AND t.due_date<CURRENT_DATE AND ($3::text IS NULL OR t.line=$3)) AS overdue_tasks,(SELECT COUNT(*) FROM company_office_records r WHERE r.company_id=c.company_id AND r.status='SUBMITTED' AND ($3::text IS NULL OR r.line=$3)) AS submitted_records FROM companies c WHERE UPPER(c.status)='ACTIVE' AND ($1::boolean OR c.company_id=$2::uuid) ORDER BY c.name",[Boolean(a.kind==='trust'&&a.line||a.central),a.companyId||null,a.line||null]);return {companies:rows};
  });
  route('get',base,'/reports',async(req,res,a)=>{
   const companyId=z.string().uuid().parse(req.query.companyId);await companyAccess(a,companyId);
   const {rows}=await query("SELECT kind,period,subject->>'currency' AS currency,SUM((subject->>'amount')::numeric) AS amount,COUNT(*) AS count FROM office_work_operations WHERE company_id=$1 AND status IN('AUTHORISED','APPROVED') GROUP BY kind,period,subject->>'currency' ORDER BY period DESC,kind",[companyId]);
   const {rows:periods}=await query('SELECT period,status,close_note FROM office_work_periods WHERE company_id=$1 ORDER BY period DESC',[companyId]);
   const {rows:deadlines}=await query("SELECT id,title,due_date,kind FROM office_work_operations WHERE company_id=$1 AND status='SUBMITTED' AND due_date<CURRENT_DATE ORDER BY due_date",[companyId]);
   const {rows:outflows}=await query("SELECT to_char(l.created_at AT TIME ZONE 'Africa/Harare','YYYY-MM') AS period,l.currency,SUM(l.amount) AS outflow FROM ledger_entries l JOIN wallets w ON w.wallet_id=l.wallet_id JOIN companies c ON c.system_id=w.owner_system_id WHERE c.company_id=$1 AND UPPER(TRIM(l.entry_type)) IN('DEBIT','WITHDRAWAL') AND NOT EXISTS(SELECT 1 FROM beneficiaries b WHERE b.system_id=w.owner_system_id) GROUP BY period,l.currency",[companyId]);
   const budgetVsActual=rows.filter(r=>r.kind==='BUDGET').map(r=>{const actual=outflows.find(x=>x.period===r.period&&x.currency.trim()===r.currency);return {period:r.period,currency:r.currency,budget:r.amount,recordedOutflow:actual?.outflow??null,variance:actual?String(Number(r.amount)-Number(actual.outflow)):null};});
   return {totals:rows,periods,overdue:deadlines,budgetVsActual,note:'Budget and approved spending commitments are office records. They are separate from real ledger balances and settled payments.'};
  });
  route('get',base,'/legal-rules',async(req,res,a)=>{
   const companyId=z.string().uuid().parse(req.query.companyId);await companyAccess(a,companyId);const {rows:[r]}=await query('SELECT policy,updated_at FROM office_work_policies WHERE company_id=$1',[companyId]);return {history:(await query('SELECT policy,actor,created_at FROM office_work_policy_history WHERE company_id=$1 ORDER BY created_at DESC LIMIT 20',[companyId])).rows,policy:r?.policy||null,sources:[{label:'ZIMRA PAYE guidance and current tax tables',url:'https://www.zimra.co.zw/domestic-taxes/individual/paye-explained'},{label:'NSSA contributions and industry-dependent compensation rates',url:'https://www.nssa.org.zw/contributions/'},{label:'Catering and Hotels NEC agreements (apply only to covered establishments and grades)',url:'https://neccatering.co.zw/notices/'}],notice:'Zimbabwe payroll depends on effective tax tables, currency, statutory exemptions and credits, NSSA eligibility and ceiling, employer industry, applicable NEC agreement, employee grade and contract. General website guidance alone is not a complete company payroll rule pack. Spending limits are Trust policy, not a universal statutory amount.'};
  });
  route('post',base,'/legal-rules',async(req,res,a)=>{
   if(!a.founder)fail(403,'Founder must record the verified company rule pack.');
   const v=z.object({companyId:z.string().uuid(),industry:z.string().trim().min(3).max(180),necAgreement:z.string().trim().min(5).max(500),effectiveFrom:day,effectiveTo:day,sourceDocumentId:z.string().uuid(),payFrequency:z.enum(['MONTHLY','FORTNIGHTLY','WEEKLY']),rules:z.string().trim().min(20).max(6000),legalBasisVerified:z.literal(true)}).strict().parse(req.body);await companyAccess(a,v.companyId);if(v.effectiveTo<v.effectiveFrom)fail(400,'Rule pack dates are reversed.');
   await withTransaction(async c=>{const {rows:[d]}=await c.query("SELECT owner_key,status FROM office_work_documents WHERE id=$1",[v.sourceDocumentId]);if(!d||d.status!=='VERIFIED')fail(409,'Attach an independently verified source document.');await c.query('INSERT INTO office_work_policies(company_id,policy,updated_by) VALUES($1,$2::jsonb,$3) ON CONFLICT(company_id) DO UPDATE SET policy=EXCLUDED.policy,updated_by=EXCLUDED.updated_by,updated_at=NOW()',[v.companyId,JSON.stringify(v),a.key]);await c.query('INSERT INTO office_work_policy_history(id,company_id,policy,actor) VALUES($1,$2,$3::jsonb,$4)',[randomUUID(),v.companyId,JSON.stringify(v),a.key]);await audit(c,a,'LEGAL_RULE_PACK_RECORDED',v.companyId);});return {};
  });
  route('get',base,'/payslips',async(req,res,a)=>{
   const {rows}=await query('SELECT id,account_key,company_id,period,snapshot,status,settlement_reference,settled_at FROM office_work_payslips WHERE account_key=$1 OR $2::boolean ORDER BY period DESC LIMIT 300',[a.key,Boolean(a.founder||a.kind==='trust'&&['ACCOUNTING','FINANCE'].includes(a.line))]);return {payslips:rows};
  });
  route('get',base,'/payslips/:id',async(req,res,a)=>{
   const {rows:[r]}=await query('SELECT * FROM office_work_payslips WHERE id=$1',[z.string().uuid().parse(req.params.id)]);if(!r||!(r.account_key===a.key||a.founder||a.kind==='trust'&&['ACCOUNTING','FINANCE'].includes(a.line)))fail(404,'Payslip unavailable.');await audit({query},a,'PAYSLIP_VIEWED',r.id);return {payslip:r};
  });
  route('get',base,'/payslips/:id/pdf',async(req,res,a)=>{
   const {rows:[r]}=await query('SELECT * FROM office_work_payslips WHERE id=$1',[z.string().uuid().parse(req.params.id)]);if(!r||!(r.account_key===a.key||a.founder||a.kind==='trust'&&['ACCOUNTING','FINANCE'].includes(a.line)))fail(404,'Payslip unavailable.');
   const pdf=await renderGftPayslip(r,await loadPayslipBranding(query));await audit({query},a,'PAYSLIP_DOWNLOADED',r.id);res.type('application/pdf').attachment('GFT-Payslip-'+r.period+'-'+r.id+'.pdf').send(pdf);
  });
  route('get',base,'/notices',async(req,res,a)=>({emailConfigured:notices.configured(),notices:(await query('SELECT id,title,event,read_at,delivery,created_at FROM office_work_notices WHERE recipient_key=$1 ORDER BY created_at DESC LIMIT 200',[a.key])).rows}));
  route('post',base,'/notices/:id/read',async(req,res,a)=>{const id=z.string().uuid().parse(req.params.id);await query('UPDATE office_work_notices SET read_at=NOW() WHERE id=$1 AND recipient_key=$2',[id,a.key]);return {};});
  route('get',base,'/audit',async(req,res,a)=>{
   const {rows}=await query('SELECT actor,action,record_id,details,created_at FROM office_work_audit WHERE actor=$1 OR $2::boolean ORDER BY created_at DESC LIMIT 200',[a.key,Boolean(a.founder)]);return {events:rows};
  });
 }
 async function processNotifications(){
  await ensure();
  await withTransaction(async c=>{const {rows}=await c.query("SELECT id,supervisor_key,route,step FROM office_work_operations WHERE status='SUBMITTED' AND due_date<(NOW() AT TIME ZONE 'Africa/Harare')::date ORDER BY due_date LIMIT 50");for(const r of rows){const target=r.route[r.step];await notices.queue(c,[target==='SUPERVISOR'?r.supervisor_key:target==='FOUNDER'?'FOUNDER':'ROLE:'+target],r.id,'OVERDUE_'+r.step,'Office request is overdue');}});
  await notices.dispatch();
 }
 if(startNotificationWorker){let processing=false;const timer=setInterval(()=>{if(processing)return;processing=true;processNotifications().catch(()=>{}).finally(()=>{processing=false;});},30000);timer.unref();}
 return {ensureSchema:ensure,processNotifications};
}
