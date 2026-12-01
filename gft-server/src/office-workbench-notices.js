import {randomUUID} from 'node:crypto';
const roles={MANAGEMENT:['Companies Admin','companies:manage'],ACCOUNTING:['Accountant','bookkeeping:manage'],FINANCE:['Finance Admin','finances:manage']};
export function createOfficeNotices({query,withTransaction,sendEmail,isEmailConfigured=()=>false}){
 let ready;
 const ensure=()=>ready??=(query("CREATE TABLE IF NOT EXISTS office_work_notices(id UUID PRIMARY KEY,recipient_key TEXT NOT NULL,email TEXT NOT NULL,office TEXT NOT NULL,record_id TEXT NOT NULL,event TEXT NOT NULL,title TEXT NOT NULL,read_at TIMESTAMPTZ,delivery TEXT NOT NULL DEFAULT 'PENDING',provider_id TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(recipient_key,record_id,event))").catch(e=>{ready=undefined;throw e;}));
 async function recipients(c,key){
  if(key==='FOUNDER')return (await c.query("SELECT 'trust:'||admin_id AS key,email,'trust' AS office FROM gft_admin_accounts WHERE UPPER(role)='FOUNDER' AND active AND UPPER(status)='ACTIVE'")).rows;
  if(key==='ROLE:ROOT_ADMIN')return (await c.query("SELECT 'trust:'||admin_id AS key,email,'trust' AS office FROM gft_admin_accounts WHERE role='Super Admin' AND active AND UPPER(status)='ACTIVE'")).rows;
  if(key.startsWith('ROLE:')){const r=roles[key.slice(5)];return r?(await c.query("SELECT 'trust:'||admin_id AS key,email,'trust' AS office FROM gft_admin_accounts WHERE role=$1 AND active AND UPPER(status)='ACTIVE' AND deployment->'permissions' ? $2",r)).rows:[];}
  const [kind,id]=key.split(':');
  if(kind==='trust')return (await c.query("SELECT 'trust:'||admin_id AS key,email,'trust' AS office FROM gft_admin_accounts WHERE admin_id=$1 AND active AND UPPER(status)='ACTIVE'",[id])).rows;
  if(kind==='company')return (await c.query("SELECT 'company:'||s.id::text AS key,s.email,'company' AS office FROM company_office_staff s JOIN companies c ON c.company_id=s.company_id WHERE s.id=$1 AND s.active AND UPPER(c.status)='ACTIVE'",[id])).rows;
  if(kind==='employee')return (await c.query("SELECT 'employee:'||id::text AS key,email,'employee' AS office FROM gft_general_employees WHERE id=$1 AND active",[id])).rows;
  if(kind==='department')return (await c.query("SELECT 'department:'||id AS key,email,department AS office FROM gft_department_staff WHERE id=$1 AND password_hash IS NOT NULL",[id])).rows;
  if(kind==='clinic')return (await c.query("SELECT 'clinic:'||staff_id AS key,email,'clinic' AS office FROM clinic_staff_users WHERE staff_id=$1 AND status='ACTIVE'",[id])).rows;
  return [];
 }
 async function queue(c,keys,id,event,title){
  for(const key of [...new Set(keys)])for(const r of await recipients(c,key)){
   if(!r.email)continue;
   await c.query('INSERT INTO office_work_notices(id,recipient_key,email,office,record_id,event,title) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(recipient_key,record_id,event) DO NOTHING',[randomUUID(),r.key,r.email,r.office,String(id),event,title]);
  }
 }
 async function dispatch(){
  if(!isEmailConfigured()||!sendEmail)return;
  await ensure();
  for(let i=0;i<10;i++){
   const r=await withTransaction(async c=>{const {rows:[row]}=await c.query("SELECT * FROM office_work_notices WHERE delivery='PENDING' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED");if(row)await c.query("UPDATE office_work_notices SET delivery='SENDING' WHERE id=$1",[row.id]);return row;});
   if(!r)return;
   try{const result=await sendEmail({to:r.email,subject:'GFT · '+r.title,text:'There is an update in your GFT office workbench. Sign in using your own account to review it.\n\nhttps://guvazafamilytrust.com/office-workbench.html?office='+encodeURIComponent(r.office)+'\n\nBanking details and private documents are not included in this email.'});if(!result?.id)throw Error('Provider acceptance unconfirmed');await query("UPDATE office_work_notices SET delivery='ACCEPTED',provider_id=$1 WHERE id=$2",[result.id,r.id]);}
   catch{await query("UPDATE office_work_notices SET delivery='UNCONFIRMED' WHERE id=$1",[r.id]);}
  }
 }
 return {ensure,queue,dispatch,configured:isEmailConfigured};
}
