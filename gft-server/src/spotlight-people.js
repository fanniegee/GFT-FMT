import { randomBytes, createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import rateLimit from 'express-rate-limit';

const digest = value => createHash('sha256').update(String(value)).digest('hex');
const clean = (value, max=500) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const roles = new Set(['ADMIN','GENERAL_STAFF','EDITORIAL','MARKETING','PRODUCTION','PUBLISHING','SUPPORT']);
const statuses = new Set(['OPEN','IN_PROGRESS','RESOLVED','CLOSED']);

export function installSpotlightPeople(app,{query,getCookie,sha256,createPasswordHash,verifyPassword,deliverInvitation}) {
  let schema;
  const ensure=()=>schema??=query(`
    CREATE TABLE IF NOT EXISTS spotlight_staff (
      id UUID PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL, department TEXT NOT NULL DEFAULT 'general',
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACTIVE','SUSPENDED')),
      password_hash TEXT, created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE spotlight_staff ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
    ALTER TABLE spotlight_staff ALTER COLUMN status SET DEFAULT 'PENDING';
    ALTER TABLE spotlight_staff DROP CONSTRAINT IF EXISTS spotlight_staff_status_check;
    ALTER TABLE spotlight_staff ADD CONSTRAINT spotlight_staff_status_check CHECK(status IN ('PENDING','ACTIVE','SUSPENDED'));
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
    CREATE INDEX IF NOT EXISTS spotlight_staff_sessions_expiry_idx ON spotlight_staff_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS spotlight_messages_thread_idx ON spotlight_office_messages(thread_id,created_at);
    CREATE INDEX IF NOT EXISTS spotlight_messages_created_idx ON spotlight_office_messages(created_at DESC);
  `).catch(error=>{schema=undefined;throw error;});

  const sessionCookie='spotlight_staff_session';
  const sessionSecret=()=>randomBytes(32).toString('base64url');
  const setSession=(res,token)=>res.setHeader('Set-Cookie',sessionCookie+'='+encodeURIComponent(token)+'; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=28800');
  const clearSession=res=>res.setHeader('Set-Cookie',sessionCookie+'=; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=0');
  const authLimit=rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:true,legacyHeaders:false});
  async function superAdmin(req,res){
    const token=getCookie(req,'gft_department_session_spotlight');
    if(!token)return null;
    const r=await query(`SELECT s.id,s.name,s.email,s.role FROM gft_department_sessions x
      JOIN gft_department_staff s ON s.id=x.staff_id
      WHERE x.token_hash=$1 AND x.expires_at>NOW() AND s.department='spotlight' AND s.status='ACTIVE'`,[sha256(token)]);
    const a=r.rows[0];
    return a?.role==='SUPER_ADMIN'?{id:a.id,email:a.email,name:a.name,role:'SPOTLIGHT_SUPER_ADMIN',kind:'superadmin'}:null;
  }
  async function staffActor(req){
    const token=getCookie(req,sessionCookie);if(!token)return null;
    const r=await query(`SELECT s.id,s.name,s.email,s.role,s.department,s.status
      FROM spotlight_staff_sessions x JOIN spotlight_staff s ON s.id=x.staff_id
      WHERE x.token_hash=$1 AND x.expires_at>NOW() AND s.status='ACTIVE'`,[digest(token)]);
    const a=r.rows[0];return a?{...a,kind:'staff'}:null;
  }
  async function actorFor(req,res,{adminOnly=false}={}){
    const admin=await superAdmin(req,res);if(admin)return admin;
    if(adminOnly){res.status(401).json({ok:false,error:'Spotlight Super Admin access is required.'});return null;}
    const staff=await staffActor(req);if(!staff)res.status(401).json({ok:false,error:'Sign in with your Spotlight staff account.'});
    return staff;
  }
  async function audit(actor,action,target,details={}){
    await query('INSERT INTO spotlight_people_audit(id,actor_id,actor_email,action,target_id,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
      [randomUUID(),actor.id,actor.email,action,target||null,JSON.stringify(details)]);
  }
  function route(method,path,handler,{adminOnly=false}={}){
    app[method]('/api/spotlight-control'+path,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      try{await ensure();const actor=await actorFor(req,res,{adminOnly});if(!actor)return;await handler(req,res,actor);}
      catch(error){console.error('Spotlight people/communications error:',error.code||error.name);res.status(500).json({ok:false,error:'Spotlight service is temporarily unavailable.'});}
    });
  }

  app.post('/api/spotlight-control/accept',authLimit,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      await ensure();const token=clean(req.body?.token,100),password=String(req.body?.password||'');
      if(!/^[A-Za-z0-9_-]{40,60}$/.test(token)||password.length<12||password.length>200)return res.status(400).json({ok:false,error:'Use your private invitation and a password of 12 to 200 characters.'});
      const candidate=await query(`SELECT i.id,i.staff_id FROM spotlight_staff_invitations i
        JOIN spotlight_staff s ON s.id=i.staff_id WHERE i.token_hash=$1 AND i.expires_at>NOW()
        AND i.accepted_at IS NULL AND s.status='PENDING' AND s.password_hash IS NULL`,[digest(token)]);
      if(!candidate.rowCount)return res.status(400).json({ok:false,error:'This Spotlight invitation is invalid, expired or already used.'});
      const passwordHash=await createPasswordHash(password);
      const consumed=await query(`UPDATE spotlight_staff_invitations SET accepted_at=NOW() WHERE id=$1 AND accepted_at IS NULL AND expires_at>NOW() RETURNING staff_id`,[candidate.rows[0].id]);
      if(!consumed.rowCount)return res.status(400).json({ok:false,error:'This Spotlight invitation has already been used.'});
      await query(`UPDATE spotlight_staff SET password_hash=$2,status='ACTIVE',updated_at=NOW() WHERE id=$1`,[consumed.rows[0].staff_id,passwordHash]);
      res.json({ok:true,message:'Your Spotlight staff account is active. Sign in to open your staff workspace.',redirect:'/spotlight-staff-login.html'});
    }catch(error){console.error('Spotlight invitation acceptance failed:',error.code||error.name);res.status(500).json({ok:false,error:'Unable to accept this Spotlight invitation.'});}
  });

  app.post('/api/spotlight-control/login',authLimit,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      await ensure();const email=clean(req.body?.email,254).toLowerCase(),password=String(req.body?.password||'');
      const r=await query(`SELECT id,password_hash FROM spotlight_staff WHERE LOWER(email)=$1 AND status='ACTIVE'`,[email]);
      const member=r.rows[0];
      if(!member?.password_hash||!password||password.length>200||!await verifyPassword(password,member.password_hash))return res.status(401).json({ok:false,error:'Email or password is incorrect.'});
      const token=sessionSecret();
      await query(`INSERT INTO spotlight_staff_sessions(token_hash,staff_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '8 hours')`,[digest(token),member.id]);
      await query('UPDATE spotlight_staff SET last_login_at=NOW() WHERE id=$1',[member.id]);
      setSession(res,token);res.json({ok:true,redirect:'/spotlight-staff-workspace.html'});
    }catch(error){console.error('Spotlight staff login failed:',error.code||error.name);res.status(500).json({ok:false,error:'Unable to sign in at this time.'});}
  });
  app.post('/api/spotlight-control/logout',async(req,res)=>{
    try{await ensure();const token=getCookie(req,sessionCookie);if(token)await query('DELETE FROM spotlight_staff_sessions WHERE token_hash=$1',[digest(token)]);clearSession(res);res.json({ok:true});}
    catch{clearSession(res);res.status(500).json({ok:false,error:'Unable to complete sign out.'});}
  });

  app.get('/api/spotlight-control/me',async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{await ensure();const actor=await superAdmin(req,res)||await staffActor(req);if(!actor)return res.status(401).json({ok:false,error:'Sign in to Spotlight.'});res.json({ok:true,actor,scope:'SPOTLIGHT_ONLY'});}
    catch{res.status(500).json({ok:false,error:'Spotlight service is temporarily unavailable.'});}
  });

  route('get','/team',async(_req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can manage staff.'});
    const {rows}=await query(`SELECT id,name,email,role,department,status,created_at,last_login_at FROM spotlight_staff ORDER BY created_at DESC`);
    res.json({ok:true,members:rows});
  });
  route('post','/invite',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can invite staff.'});
    const name=clean(req.body?.name,160),email=clean(req.body?.email,254).toLowerCase(),role=clean(req.body?.role,40).toUpperCase(),department=clean(req.body?.department,60)||'general';
    if(!name||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)||!roles.has(role))return res.status(400).json({ok:false,error:'Enter a valid name, email and Spotlight role.'});
    const id=randomUUID(),raw=randomBytes(32).toString('base64url'),expires=new Date(Date.now()+48*60*60*1000);
    try{
      await query(`INSERT INTO spotlight_staff(id,name,email,role,department,status,created_by) VALUES($1,$2,$3,$4,$5,'PENDING',$6)`,[id,name,email,role,department,actor.id]);
      await query(`INSERT INTO spotlight_staff_invitations(id,staff_id,token_hash,expires_at,created_by) VALUES($1,$2,$3,$4,$5)`,[randomUUID(),id,digest(raw),expires,actor.id]);
    }catch(error){if(error.code==='23505')return res.status(409).json({ok:false,error:'A Spotlight staff account with this email already exists.'});throw error;}
    await audit(actor,'STAFF_INVITED',id,{email,role,department});
    const path='/spotlight-staff.html#invite='+raw;
    let delivery=null;if(deliverInvitation){try{delivery=await deliverInvitation({email,name,role:'Spotlight '+role,notes:'Department: '+department,path});}catch{delivery={email:{status:'FAILED',reason:'DELIVERY_FAILED'}};}}
    res.status(201).json({ok:true,member:{id,name,email,role,department,status:'PENDING'},path,expiresAt:expires.toISOString(),delivery});
  },{adminOnly:true});
  route('patch','/team/:id/status',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can manage staff.'});
    const status=req.body?.status;if(!['ACTIVE','SUSPENDED'].includes(status))return res.status(400).json({ok:false,error:'Invalid staff status.'});
    const r=await query('UPDATE spotlight_staff SET status=$2,updated_at=NOW() WHERE id=$1 AND id<>$3 RETURNING id,name,email,role,department,status',[req.params.id,status,actor.id]);
    if(!r.rowCount)return res.status(404).json({ok:false,error:'Spotlight staff member not found.'});
    if(status==='SUSPENDED')await query('DELETE FROM spotlight_staff_sessions WHERE staff_id=$1',[req.params.id]);
    await audit(actor,'STAFF_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,member:r.rows[0]});
  },{adminOnly:true});

  route('get','/messages',async(req,res,actor)=>{
    const status=clean(req.query.status,20).toUpperCase();
    const params=[],filters=[];
    if(statuses.has(status)){params.push(status);filters.push(`m.status=$${params.length}`);}
    if(actor.kind==='staff'){
      params.push(actor.role,actor.id);
      const roleIndex=params.length-1;
      filters.push(`(m.recipient_role IS NULL OR m.recipient_role=$${roleIndex} OR m.sender_id=$${roleIndex+1})`);
    }
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+roleParam+' OR m.sender_id=
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+senderParam+')');
    }
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+roleParam+' OR m.sender_id=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+roleParam+' OR m.sender_id=
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+senderParam+')');
    }
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+senderParam+')');
    }
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+roleParam+' OR m.sender_id=
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
+senderParam+')');
    }
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const {rows}=await query(`SELECT m.* FROM spotlight_office_messages m ${where} ORDER BY m.created_at DESC LIMIT 300`,params);
    res.json({ok:true,messages:rows});
  });
  route('post','/messages',async(req,res,actor)=>{
    const subject=clean(req.body?.subject,180),body=clean(req.body?.body,10000),recipientRole=clean(req.body?.recipientRole,40).toUpperCase()||null;
    if(!subject||!body|| (recipientRole&&!roles.has(recipientRole)))return res.status(400).json({ok:false,error:'Enter a subject, message and valid Spotlight recipient.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,recipient_role,subject,body) VALUES($1,$1,$2,$3,$4,$5,$6,$7)`,[id,actor.id,actor.name,actor.role,recipientRole,subject,body]);
    await audit(actor,'OFFICE_MESSAGE_CREATED',id,{subject,recipientRole});res.status(201).json({ok:true,id});
  });
  route('post','/messages/:id/reply',async(req,res,actor)=>{
    const body=clean(req.body?.body,10000);if(!body)return res.status(400).json({ok:false,error:'A reply is required.'});
    const parent=await query('SELECT id,thread_id,subject,recipient_role,sender_id FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!parent.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const p=parent.rows[0];
    if(actor.kind==='staff'&&p.recipient_role&&p.recipient_role!==actor.role&&p.sender_id!==actor.id)return res.status(403).json({ok:false,error:'This message is assigned to another Spotlight team.'});
    const id=randomUUID();await query(`INSERT INTO spotlight_office_messages(id,thread_id,sender_id,sender_name,sender_role,subject,body,parent_id,recipient_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,p.thread_id,actor.id,actor.name,actor.role,p.subject,body,p.id,p.recipient_role]);
    await audit(actor,'OFFICE_MESSAGE_REPLIED',id,{threadId:p.thread_id});res.status(201).json({ok:true,id});
  });
  route('patch','/messages/:id/status',async(req,res,actor)=>{
    const status=req.body?.status;if(!statuses.has(status))return res.status(400).json({ok:false,error:'Invalid message status.'});
    const found=await query('SELECT id,sender_id,recipient_role FROM spotlight_office_messages WHERE id=$1',[req.params.id]);
    if(!found.rowCount)return res.status(404).json({ok:false,error:'Message not found.'});
    const m=found.rows[0];if(actor.kind==='staff'&&m.sender_id!==actor.id&&m.recipient_role&&m.recipient_role!==actor.role)return res.status(403).json({ok:false,error:'This message belongs to another Spotlight team.'});
    await query('UPDATE spotlight_office_messages SET status=$2 WHERE thread_id=(SELECT thread_id FROM spotlight_office_messages WHERE id=$1)',[req.params.id,status]);
    await audit(actor,'OFFICE_MESSAGE_STATUS_CHANGED',req.params.id,{status});res.json({ok:true,status});
  });
  route('get','/audit',async(req,res,actor)=>{
    if(actor.kind!=='superadmin')return res.status(403).json({ok:false,error:'Only the Spotlight Super Admin can view the full audit trail.'});
    const {rows}=await query('SELECT * FROM spotlight_people_audit ORDER BY created_at DESC LIMIT 300');res.json({ok:true,events:rows});
  });
}
