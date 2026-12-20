import { randomBytes, createHash, randomUUID } from 'node:crypto';

const digest = value => createHash('sha256').update(String(value)).digest('hex');
const clean = (value, max=500) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const roles = new Set(['ADMIN','GENERAL_STAFF','EDITORIAL','MARKETING','PRODUCTION','PUBLISHING','SUPPORT']);

export function installSpotlightPeople(app,{query,getCookie,sha256,createPasswordHash,verifyPassword,deliverInvitation}) {
  let schema;
  const ensure=()=>schema??=query(`
    CREATE TABLE IF NOT EXISTS spotlight_staff (
      id UUID PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL, department TEXT NOT NULL DEFAULT 'general',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','SUSPENDED')),
      password_hash TEXT, created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS spotlight_staff_invitations (
      id UUID PRIMARY KEY, staff_id UUID NOT NULL REFERENCES spotlight_staff(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL,
      accepted_at TIMESTAMPTZ, created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS spotlight_staff_sessions (
      token_hash TEXT PRIMARY KEY, staff_id UUID NOT NULL REFERENCES spotlight_staff(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS spotlight_office_messages (
      id UUID PRIMARY KEY, thread_id UUID NOT NULL, sender_id TEXT NOT NULL, sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL, recipient_role TEXT, subject TEXT NOT NULL, body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED')),
      parent_id UUID REFERENCES spotlight_office_messages(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS spotlight_people_audit (
      id UUID PRIMARY KEY, actor_id TEXT NOT NULL, actor_email TEXT NOT NULL,
      action TEXT NOT NULL, target_id TEXT, details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS spotlight_staff_created_idx ON spotlight_staff(created_at DESC);
    CREATE INDEX IF NOT EXISTS spotlight_messages_created_idx ON spotlight_office_messages(created_at DESC);
  `).catch(error=>{schema=undefined;throw error;});

  async function authority(req,res){
    const token=getCookie(req,'gft_department_session_spotlight');
    if(!token){res.status(401).json({ok:false,error:'Sign in through the GFT-issued Spotlight Super Admin account.'});return null;}
    const result=await query(`SELECT s.id,s.name,s.email,s.role FROM gft_department_sessions x
      JOIN gft_department_staff s ON s.id=x.staff_id
      WHERE x.token_hash=$1 AND x.expires_at>NOW() AND s.department='spotlight' AND s.status='ACTIVE'`,[sha256(token)]);
    const actor=result.rows[0];
    if(!actor||actor.role!=='SUPER_ADMIN'){res.status(403).json({ok:false,error:'Spotlight Super Admin access is required.'});return null;}
    return {id:actor.id,email:actor.email,name:actor.name,role:'SPOTLIGHT_SUPER_ADMIN'};
  }
  async function audit(actor,action,target,details={}) {
    await query('INSERT INTO spotlight_people_audit(id,actor_id,actor_email,action,target_id,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
      [randomUUID(),actor.id,actor.email,action,target||null,JSON.stringify(details)]);
  }
  app.post('/api/spotlight-control/accept',async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      await ensure();
      const token=clean(req.body?.token,100),password=String(req.body?.password||'');
      if(!token||password.length<12||password.length>200)return res.status(400).json({ok:false,error:'Use your private invitation and a password of at least 12 characters.'});
      const found=await query(`SELECT i.id AS invitation_id,i.staff_id,s.email,s.status FROM spotlight_staff_invitations i JOIN spotlight_staff s ON s.id=i.staff_id WHERE i.token_hash=$1 AND i.expires_at>NOW() AND i.accepted_at IS NULL`,[digest(token)]);
      if(!found.rowCount)return res.status(400).json({ok:false,error:'This Spotlight invitation is invalid, expired or already used.'});
      const passwordHash=await createPasswordHash(password);
      await query(`UPDATE spotlight_staff SET password_hash=$2,status='ACTIVE',updated_at=NOW() WHERE id=$1`,[found.rows[0].staff_id,passwordHash]);
      await query('UPDATE spotlight_staff_invitations SET accepted_at=NOW() WHERE id=$1',[found.rows[0].invitation_id]);
      res.json({ok:true,message:'Your Spotlight staff account is activated. Contact the Spotlight Super Admin for your staff sign-in workspace.'});
    }catch(error){console.error('Spotlight invitation acceptance failed:',error.code||error.name);res.status(500).json({ok:false,error:'Unable to accept this Spotlight invitation.'});}
  });
  const route=(method,path,handler)=>app[method]('/api/spotlight-control'+path,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{await ensure();const actor=await authority(req,res);if(!actor)return;await handler(req,res,actor);}
    catch(error){console.error('Spotlight people/communications error:',error.code||error.name);res.status(500).json({ok:false,error:'Spotlight service is temporarily unavailable.'});}
  });
  route('get','/me',async(_req,res,actor)=>res.json({ok:true,actor,scope:'SPOTLIGHT_ONLY'}));
  route('get','/team',async(_req,res)=>{const {rows}=await query(`SELECT id,name,email,role,department,status,created_at FROM spotlight_staff ORDER BY created_at DESC`);res.json({ok:true,members:rows});});
  route('post','/invite',async(req,res,actor)=>{
    const name=clean(req.body?.name,160),email=clean(req.body?.email,254).toLowerCase(),role=clean(req.body?.role,40).toUpperCase(),department=clean(req.body?.department,60)||'general';
    if(!name||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!roles.has(role))return res.status(400).json({ok:false,error:'Enter a valid name, email and Spotlight role.'});
    const id=randomUUID(),raw=randomBytes(32).toString('base64url'),expires=new Date(Date.now()+48*60*60*1000);
    await query(`INSERT INTO spotlight_staff(id,name,email,role,department,created_by) VALUES($1,$2,$3,$4,$5,$6)`,[id,name,email,role,department,actor.id]);
    await query(`INSERT INTO spotlight_staff_invitations(id,staff_id,token_hash,expires_at,created_by) VALUES($1,$2,$3,$4,$5)`,[randomUUID(),id,digest(raw),expires,actor.id]);
    await audit(actor,'STAFF_INVITED',id,{email,role,department});
    const path='/spotlight-staff.html#invite='+raw;
    let delivery=null;
    if(deliverInvitation){try{delivery=await deliverInvitation({email,name,phone:'',role:'Spotlight '+role,notes:'Department: '+department,path});}catch{delivery={email:{status:'FAILED',reason:'DELIVERY_FAILED'}};}}
    res.status(201).json({ok:true,member:{id,name,email,role,department},path,expiresAt:expires.toISOString(),delivery});
  });
  route('patch','/team/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;
    if(!['ACTIVE','SUSPENDED'].includes(status))return res.status(400).json({ok:false,error:'Invalid staff status.'});
    const result=await query('UPDATE spotlight_staff SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING id,name,email,role,department,status',[req.params.id,status]);
    if(!result.rowCount)return res.status(404).json({ok:false,error:'Spotlight staff member not found.'});
    await audit(actor,'STAFF_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,member:result.rows[0]});
  });
  route('get','/messages',async(req,res)=>{
    const status=clean(req.query.status,20).toUpperCase();
    const params=[];let where='';
    if(['OPEN','IN_PROGRESS','RESOLVED','CLOSED'].includes(status)){params.push(status);where='WHERE m.status=$1';}
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body)return res.status(400).json({ok:false,error:'A subject and message are required.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const id=randomUUID(),p=parent.rows[0];
    await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!['OPEN','IN_PROGRESS','RESOLVED','CLOSED'].includes(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const r=await query('UPDATE spotlight_office_messages SET status=$2 WHERE id=$1 RETURNING id,status',[req.params.id,status]);
    if(!r.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,message:r.rows[0]});
  });
  route('get','/audit',async(_req,res)=>{const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});});
}
