import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import rateLimit from 'express-rate-limit';
const hash=v=>createHash('sha256').update(v).digest('hex');
const secret=()=>randomBytes(32).toString('base64url');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const text=(max)=>z.string().trim().min(2).max(max);
export function installGeneralEmployees(app,{query,withTransaction,getAdmin,getCompanyStaff,getClinicStaff,getCookie,createPasswordHash,verifyPassword,deliverInvitation,secure=process.env.NODE_ENV==='production'}){
  let ready;
  const ensure=()=>ready??=(withTransaction(async c=>{
    await c.query(`CREATE TABLE IF NOT EXISTS gft_general_employees(id UUID PRIMARY KEY,scope TEXT NOT NULL,office_label TEXT NOT NULL,supervisor_id TEXT NOT NULL,name TEXT NOT NULL,email TEXT NOT NULL,phone TEXT NOT NULL,job_title TEXT NOT NULL,instructions TEXT NOT NULL DEFAULT '',response TEXT NOT NULL DEFAULT '',active BOOLEAN NOT NULL DEFAULT TRUE,password_hash TEXT,invite_hash TEXT UNIQUE,invite_expires TIMESTAMPTZ,delivery JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(scope,email));
      CREATE TABLE IF NOT EXISTS gft_general_employee_sessions(token_hash TEXT PRIMARY KEY,employee_id UUID NOT NULL REFERENCES gft_general_employees(id),expires_at TIMESTAMPTZ NOT NULL);
      CREATE TABLE IF NOT EXISTS gft_general_employee_audit(id UUID PRIMARY KEY,employee_id UUID NOT NULL REFERENCES gft_general_employees(id),actor TEXT NOT NULL,action TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`);
  }).catch(e=>{ready=undefined;throw e;}));
  const audit=(c,id,actor,action)=>c.query('INSERT INTO gft_general_employee_audit(id,employee_id,actor,action) VALUES($1,$2,$3,$4)',[randomUUID(),id,actor,action]);
  const safe=e=>({id:e.id,name:e.name,email:e.email,phone:e.phone,jobTitle:e.job_title,instructions:e.instructions,response:e.response,active:e.active,accepted:Boolean(e.password_hash),office:e.office_label,delivery:e.delivery});
  async function authority(req,kind){
    if(kind==='trust'){
      const a=await getAdmin(req);
      if(a && (['FOUNDER','Super Admin'].includes(a.role) || a.role==='Companies Admin'&&a.deployment?.permissions?.includes('companies:manage')))
        return {id:a.admin_id,scope:'trust',label:'Trust Management',founder:a.role==='FOUNDER'};
    }else if(kind==='company'){
      const a=await getCompanyStaff(req);
      if(a?.line==='MANAGEMENT')return {id:a.id,scope:'company:'+a.company_id,label:'Company Management',founder:false};
    }else if(kind==='clinic'){
      const a=await getClinicStaff(req);
      if(a&&['GGC_SUPER_ADMIN','SUPER_ADMIN','CLINIC_ADMIN'].includes(a.role))return {id:a.staff_id,scope:'clinic:'+(a.department||'main'),label:'Clinic '+(a.department||'Management'),founder:false};
    }else if(['tv','library','spotlight'].includes(kind)){
      const token=getCookie(req,'gft_department_session');
      if(token){
        const {rows:[a]}=await query("SELECT a.id,a.role FROM gft_department_sessions s JOIN gft_department_staff a ON a.id=s.staff_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.department=$2 AND a.password_hash IS NOT NULL",[hash(token),kind]);
        if(a&&['SUPER_ADMIN','ADMIN'].includes(a.role))return {id:a.id,scope:'department:'+kind,label:kind+' Management',founder:false};
      }
    }
    fail(403,'Sign in to the management office for this team. Accounting, Finance and employee accounts cannot invite general employees.');
  }
  function route(method,path,fn,limited=false){
    app[method](path,...(limited?[rateLimit({windowMs:900000,limit:25,standardHeaders:true,legacyHeaders:false})]:[]),async(req,res)=>{
      res.set('Cache-Control','no-store');
      try{
        if(method==='post'){
          if(!req.is('application/json'))return res.sendStatus(415);
          const origin=req.get('origin');
          if(origin&&new URL(origin).host!==req.get('host'))return res.status(403).json({error:'Use this office website.'});
        }
        await ensure();return res.json({ok:true,...await fn(req,res)});
      }catch(e){return res.status(e instanceof z.ZodError?400:e.status||500).json({error:e instanceof z.ZodError?'Check the entered employee details.':e.status?e.message:'Unable to complete this employee request.'});}
    });
  }
  const cookies={httpOnly:true,sameSite:'strict',secure,path:'/api/general-employees'};
  async function employee(req){
    const token=getCookie(req,'gft_general_employee');if(!token)fail(401,'Sign in to your employee workspace.');
    const {rows:[e]}=await query('SELECT e.* FROM gft_general_employee_sessions s JOIN gft_general_employees e ON e.id=s.employee_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND e.active',[hash(token)]);
    if(!e)fail(401,'Sign in to your employee workspace.');return e;
  }
  async function send(id,token){
    const {rows:[e]}=await query('SELECT * FROM gft_general_employees WHERE id=$1 AND invite_hash=$2',[id,hash(token)]);
    const path='/general-employees.html?employee='+id+'#invite='+token;
    let delivery;
    try{delivery=await deliverInvitation({name:e.name,email:e.email,phone:e.phone,role:e.job_title+' · '+e.office_label,notes:e.instructions,path});}
    catch{delivery={email:{status:'FAILED'},whatsapp:{status:'FAILED'}};}
    await query('UPDATE gft_general_employees SET delivery=$1::jsonb WHERE id=$2 AND invite_hash=$3',[JSON.stringify(delivery),id,hash(token)]);
    return {path,delivery,recipient:{name:e.name,email:e.email,phone:e.phone}};
  }
  // Department cookies retain their existing API scope.
  for(const kind of ['trust','company','clinic','tv','library','spotlight']){
    const base=['tv','library','spotlight'].includes(kind)?'/api/staff-admin/'+kind+'/employees':'/api/general-employees/manage/'+kind;
    route('get',base,async req=>{
      const a=await authority(req,kind);
      const {rows}=await query('SELECT * FROM gft_general_employees WHERE scope=$1 OR $2::boolean ORDER BY created_at DESC LIMIT 500',[a.scope,a.founder]);
      return {office:a.label,employees:rows.map(safe)};
    });
    route('post',base+'/invite',async req=>{
      const a=await authority(req,kind);
      const input=z.object({name:text(160),email:z.string().trim().email().max(254),phone:z.string().trim().regex(/^\+[1-9]\d{7,14}$/),jobTitle:text(160),instructions:z.string().trim().max(2000)}).strict().parse(req.body);
      const id=randomUUID(),token=secret();
      await withTransaction(async c=>{
        const result=await c.query("INSERT INTO gft_general_employees(id,scope,office_label,supervisor_id,name,email,phone,job_title,instructions,invite_hash,invite_expires) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW()+INTERVAL '48 hours') ON CONFLICT(scope,email) DO NOTHING RETURNING id",[id,a.scope,a.label,String(a.id),input.name,input.email.toLowerCase(),input.phone,input.jobTitle,input.instructions,hash(token)]);
        if(!result.rows.length)fail(409,'This employee already exists in this office. Use Reissue invitation or reset access.');
        await audit(c,id,String(a.id),'INVITED');
      });
      return await send(id,token);
    });
    route('post',base+'/:id',async req=>{
      const a=await authority(req,kind),id=z.string().uuid().parse(req.params.id);
      const input=z.object({action:z.enum(['SUSPEND','RESTORE','REINVITE','RESET','UPDATE_ASSIGNMENT']),jobTitle:text(160).optional(),instructions:z.string().trim().max(2000).optional()}).strict().parse(req.body);
      if(input.action==='UPDATE_ASSIGNMENT'&&(input.jobTitle===undefined||input.instructions===undefined))fail(400,'Enter a job title and assignment instructions.');
      const token=secret();
      await withTransaction(async c=>{
        const {rows:[e]}=await c.query('SELECT * FROM gft_general_employees WHERE id=$1 AND (scope=$2 OR $3::boolean) FOR UPDATE',[id,a.scope,a.founder]);
        if(!e)fail(404,'Employee not found in this management office.');
        if(input.action==='UPDATE_ASSIGNMENT'){
          await c.query('UPDATE gft_general_employees SET job_title=$1,instructions=$2 WHERE id=$3',[input.jobTitle,input.instructions,id]);
        }else if(['REINVITE','RESET'].includes(input.action)){
          if(!e.active || input.action==='REINVITE'&&e.password_hash)fail(409,'Use reset access for an active account or restore suspended access first.');
          await c.query("UPDATE gft_general_employees SET password_hash=NULL,invite_hash=$1,invite_expires=NOW()+INTERVAL '48 hours',delivery='{}' WHERE id=$2",[hash(token),id]);
        }else{
          await c.query('UPDATE gft_general_employees SET active=$1,invite_hash=NULL WHERE id=$2',[input.action==='RESTORE',id]);
        }
        if(input.action!=='UPDATE_ASSIGNMENT')await c.query('DELETE FROM gft_general_employee_sessions WHERE employee_id=$1',[id]);
        await audit(c,id,String(a.id),input.action);
      });
      return ['REINVITE','RESET'].includes(input.action)?send(id,token):{};
    });
  }
  route('post','/api/general-employees/accept',async req=>{
    const {token,password}=z.object({token:z.string().regex(/^[\w-]{43}$/),password:z.string().min(12).max(200)}).strict().parse(req.body);
    await withTransaction(async c=>{
      const {rows:[e]}=await c.query('SELECT id FROM gft_general_employees WHERE invite_hash=$1 AND invite_expires>NOW() AND active AND password_hash IS NULL FOR UPDATE',[hash(token)]);
      if(!e)fail(400,'Invitation expired or already used.');
      await c.query('UPDATE gft_general_employees SET password_hash=$1,invite_hash=NULL,invite_expires=NULL WHERE id=$2',[await createPasswordHash(password),e.id]);
      await audit(c,e.id,e.id,'ACTIVATED');
    });return {};
  },true);
  route('post','/api/general-employees/login',async(req,res)=>{
    const {email,password,office}=z.object({email:z.string().trim().email(),password:z.string().min(1).max(200),office:z.string().uuid()}).strict().parse(req.body);
    const {rows:[e]}=await query('SELECT * FROM gft_general_employees WHERE id=$1 AND LOWER(email)=$2 AND active',[office,email.toLowerCase()]);
    if(!e?.password_hash||!await verifyPassword(password,e.password_hash))fail(401,'Email, employee ID or password is incorrect.');
    const token=secret();await query("INSERT INTO gft_general_employee_sessions VALUES($1,$2,NOW()+INTERVAL '8 hours')",[hash(token),e.id]);
    res.cookie('gft_general_employee',token,{...cookies,maxAge:28800000});return {employee:safe(e)};
  },true);
  route('get','/api/general-employees/me',async req=>({employee:safe(await employee(req))}));
  route('post','/api/general-employees/response',async req=>{
    const e=await employee(req),{response}=z.object({response:z.string().trim().max(2000)}).strict().parse(req.body);
    await withTransaction(async c=>{await c.query('UPDATE gft_general_employees SET response=$1 WHERE id=$2',[response,e.id]);await audit(c,e.id,e.id,'RESPONSE_UPDATED');});return {};
  });
  route('post','/api/general-employees/logout',async(req,res)=>{
    const token=getCookie(req,'gft_general_employee');if(token)await query('DELETE FROM gft_general_employee_sessions WHERE token_hash=$1',[hash(token)]);
    res.clearCookie('gft_general_employee',cookies);return {};
  });
  return {ensureSchema:ensure,getEmployee:async req=>{await ensure();try{return await employee(req);}catch(e){if(e.status===401)return null;throw e;}}};
}
