import { randomBytes, randomUUID } from 'node:crypto';
import rateLimit from 'express-rate-limit';

const clean=(value,max=500)=>typeof value==='string'?value.trim().slice(0,max):'';
const offices={
  book:{key:'BOOK_FINAL_PUBLISHING',name:'Book Final Publishing Office',scope:'library',types:['book'],roles:['Final Publishing Officer','Senior Publishing Officer','Publishing Manager']},
  music:{key:'MUSIC_FINAL_PUBLISHING',name:'Music Final Publishing Office',scope:'library',types:['audio'],roles:['Final Publishing Officer','Senior Publishing Officer','Publishing Manager']}
};

export function installSpotlightFinalPublishing(app,{query,withTransaction,getCookie,sha256,createPasswordHash,verifyPassword,deliverInvitation,requireReviewer}){
  let schema;
  const ensure=()=>schema??=withTransaction(async client=>{
    await client.query(`CREATE TABLE IF NOT EXISTS spotlight_final_publishing_appointments(
      appointment_id UUID PRIMARY KEY, office_key TEXT NOT NULL CHECK(office_key IN ('BOOK_FINAL_PUBLISHING','MUSIC_FINAL_PUBLISHING')),
      office_name TEXT NOT NULL, role_title TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL,
      assigned_work TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACTIVE','SUSPENDED','REVOKED')),
      password_hash TEXT, invitation_hash TEXT UNIQUE, invitation_expires TIMESTAMPTZ,
      invited_by TEXT NOT NULL, invitation_delivery JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), activated_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(office_key,email)
    )`);
    await client.query(`CREATE TABLE IF NOT EXISTS spotlight_final_publishing_sessions(
      token_hash TEXT PRIMARY KEY, appointment_id UUID NOT NULL REFERENCES spotlight_final_publishing_appointments(appointment_id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await client.query('CREATE INDEX IF NOT EXISTS spotlight_final_publishing_sessions_expiry_idx ON spotlight_final_publishing_sessions(expires_at)');
    await client.query('CREATE INDEX IF NOT EXISTS spotlight_final_publishing_appointments_idx ON spotlight_final_publishing_appointments(office_key,status,created_at DESC)');
    await client.query(`CREATE TABLE IF NOT EXISTS spotlight_final_publishing_audit(event_id UUID PRIMARY KEY,appointment_id UUID NOT NULL REFERENCES spotlight_final_publishing_appointments(appointment_id),office_key TEXT NOT NULL,action TEXT NOT NULL,publication_id UUID NOT NULL,details JSONB NOT NULL DEFAULT '{}'::jsonb,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await client.query('CREATE INDEX IF NOT EXISTS spotlight_final_publishing_audit_created_idx ON spotlight_final_publishing_audit(created_at DESC)');
  }).catch(error=>{schema=undefined;throw error;});
  const token=()=>randomBytes(32).toString('base64url');
  const cookieName='spotlight_final_publishing_session';
  const cookieOptions={httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/'};
  const authLimit=rateLimit({windowMs:15*60*1000,limit:12,standardHeaders:true,legacyHeaders:false});
  async function current(req){
    const raw=getCookie(req,cookieName);if(!raw)return null;
    const result=await query(`SELECT a.appointment_id,a.office_key,a.office_name,a.role_title,a.name,a.email,a.assigned_work
      FROM spotlight_final_publishing_sessions s JOIN spotlight_final_publishing_appointments a ON a.appointment_id=s.appointment_id
      WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.status='ACTIVE' AND a.password_hash IS NOT NULL`,[sha256(raw)]);
    return result.rows[0]||null;
  }
  function requireOffice(key){
    return async(req,res,next)=>{
      res.set('Cache-Control','private, no-store');
      try{await ensure();const actor=await current(req);if(!actor)return res.status(401).json({ok:false,error:'Sign in with an active Final Publishing Office appointment.'});
        if(key&&actor.office_key!==key)return res.status(403).json({ok:false,error:'This action is reserved for the matching Final Publishing Office.'});
        req.finalPublishingOffice=actor;return next();
      }catch(error){console.error('Spotlight final publishing access:',error.code||error.name);return res.status(500).json({ok:false,error:'Unable to verify Final Publishing Office access.'});}
    };
  }
  app.get('/api/spotlight/final-publishing/offices',requireReviewer,async(_req,res)=>{
    await ensure();
    const {rows}=await query(`SELECT appointment_id,office_key,office_name,role_title,name,email,assigned_work,status,invitation_expires,invitation_delivery,created_at,activated_at
      FROM spotlight_final_publishing_appointments ORDER BY office_key,name`);
    res.set('Cache-Control','private, no-store').json({ok:true,offices:Object.values(offices).map(o=>({key:o.key,name:o.name,roles:o.roles})),appointments:rows});
  });
  app.post('/api/spotlight/final-publishing/invitations',requireReviewer,async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();
    const office=offices[clean(req.body?.office,10)],role=clean(req.body?.role,80),name=clean(req.body?.name,160),email=clean(req.body?.email,254).toLowerCase(),assignedWork=clean(req.body?.assignedWork,1200);
    if(!office||!office.roles.includes(role)||!name||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return res.status(400).json({ok:false,error:'Choose a valid office, appointment role, full name and email address.'});
    const raw=token(),id=randomUUID();
    try{await query(`INSERT INTO spotlight_final_publishing_appointments(appointment_id,office_key,office_name,role_title,name,email,assigned_work,invitation_hash,invitation_expires,invited_by,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW()+INTERVAL '48 hours',$9,'PENDING')`,[id,office.key,office.name,role,name,email,assignedWork,sha256(raw),req.admin?.admin_id||req.admin?.id||'spotlight-super-admin']);}
    catch(error){if(error.code==='23505')return res.status(409).json({ok:false,error:'An appointment already exists for this email in the selected office.'});throw error;}
    let delivery={email:{status:'NOT_CONFIGURED'}};
    if(deliverInvitation){try{delivery=await deliverInvitation({email,name,role,notes:[office.name,assignedWork].filter(Boolean).join(' · '),path:'/spotlight-final-publishing-login.html#invite='+raw});}catch{delivery={email:{status:'FAILED'}};}}
    await query('UPDATE spotlight_final_publishing_appointments SET invitation_delivery=$1::jsonb WHERE appointment_id=$2',[JSON.stringify(delivery),id]);
    res.status(201).json({ok:true,appointment:{appointment_id:id,office_key:office.key,office_name:office.name,role_title:role,name,email,status:'PENDING'},delivery});
  });
  app.patch('/api/spotlight/final-publishing/appointments/:id/status',requireReviewer,async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();
    const active=req.body?.active;if(typeof active!=='boolean')return res.status(400).json({ok:false,error:'Choose an active or suspended status.'});
    const {rows:[item]}=await query(`UPDATE spotlight_final_publishing_appointments SET status=$2,updated_at=NOW()
      WHERE appointment_id=$1 AND status IN ('ACTIVE','SUSPENDED') AND password_hash IS NOT NULL
      RETURNING appointment_id,office_key,office_name,role_title,name,email,status`,[req.params.id,active?'ACTIVE':'SUSPENDED']);
    if(!item)return res.status(404).json({ok:false,error:'Activated Final Publishing Office appointment not found.'});
    if(!active)await query('DELETE FROM spotlight_final_publishing_sessions WHERE appointment_id=$1',[item.appointment_id]);
    res.json({ok:true,appointment:item});
  });
  app.delete('/api/spotlight/final-publishing/appointments/:id',requireReviewer,async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();
    const {rowCount}=await query(`DELETE FROM spotlight_final_publishing_appointments WHERE appointment_id=$1 AND status='PENDING' AND password_hash IS NULL`,[req.params.id]);
    if(!rowCount)return res.status(404).json({ok:false,error:'Pending invitation not found.'});
    res.json({ok:true});
  });
  app.post('/api/spotlight/final-publishing/accept',authLimit,async(req,res)=>{
    res.set('Cache-Control','no-store');await ensure();
    const raw=clean(req.body?.token,100),password=String(req.body?.password||'');
    if(!/^[A-Za-z0-9_-]{43}$/.test(raw)||password.length<12||password.length>200)return res.status(400).json({ok:false,error:'Use your valid invitation and a password of at least 12 characters.'});
    const session=token();
    const accepted=await withTransaction(async client=>{
      const {rows:[a]}=await client.query(`SELECT appointment_id,office_key,office_name,role_title FROM spotlight_final_publishing_appointments
        WHERE invitation_hash=$1 AND invitation_expires>NOW() AND status='PENDING' AND password_hash IS NULL FOR UPDATE`,[sha256(raw)]);
      if(!a)return null;
      await client.query(`UPDATE spotlight_final_publishing_appointments SET password_hash=$1,invitation_hash=NULL,invitation_expires=NULL,status='ACTIVE',activated_at=NOW(),updated_at=NOW() WHERE appointment_id=$2`,[await createPasswordHash(password),a.appointment_id]);
      await client.query('INSERT INTO spotlight_final_publishing_sessions(token_hash,appointment_id,expires_at) VALUES($1,$2,NOW()+INTERVAL \'8 hours\')',[sha256(session),a.appointment_id]);
      return a;
    });
    if(!accepted)return res.status(400).json({ok:false,error:'This invitation is expired, revoked or already used.'});
    res.cookie(cookieName,session,{...cookieOptions,maxAge:28800000}).json({ok:true,office:accepted.office_name,role:accepted.role_title,redirect:'/spotlight-final-publishing.html'});
  });
  app.post('/api/spotlight/final-publishing/login',authLimit,async(req,res)=>{
    res.set('Cache-Control','no-store');await ensure();
    const email=clean(req.body?.email,254).toLowerCase(),password=String(req.body?.password||'');
    const {rows:[a]}=await query(`SELECT appointment_id,password_hash FROM spotlight_final_publishing_appointments WHERE LOWER(email)=$1 AND status='ACTIVE' AND password_hash IS NOT NULL`,[email]);
    if(!a?.password_hash||!password||password.length>200||!await verifyPassword(password,a.password_hash))return res.status(401).json({ok:false,error:'Email or password is incorrect, or the appointment is inactive.'});
    const session=token();await query('INSERT INTO spotlight_final_publishing_sessions(token_hash,appointment_id,expires_at) VALUES($1,$2,NOW()+INTERVAL \'8 hours\')',[sha256(session),a.appointment_id]);
    res.cookie(cookieName,session,{...cookieOptions,maxAge:28800000}).json({ok:true,redirect:'/spotlight-final-publishing.html'});
  });
  app.post('/api/spotlight/final-publishing/logout',async(req,res)=>{
    const raw=getCookie(req,cookieName);if(raw){await ensure();await query('DELETE FROM spotlight_final_publishing_sessions WHERE token_hash=$1',[sha256(raw)]);}
    res.clearCookie(cookieName,cookieOptions).json({ok:true});
  });
  app.get('/api/spotlight/final-publishing/me',async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();const actor=await current(req);
    if(!actor)return res.status(401).json({ok:false,error:'Final Publishing Office sign-in required.'});
    res.json({ok:true,appointment:{officeKey:actor.office_key,office:actor.office_name,role:actor.role_title,name:actor.name,email:actor.email,assignedWork:actor.assigned_work}});
  });
  app.get('/api/spotlight/final-publishing/queue',async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();const actor=await current(req);
    if(!actor)return res.status(401).json({ok:false,error:'Final Publishing Office sign-in required.'});
    const type=actor.office_key==='BOOK_FINAL_PUBLISHING'?'book':'audio',sourceDepartment=type==='book'?'author':'music';
    const {rows}=await query(`SELECT publication_id,project_type,destination,publication_class,publication_class_label,title,description,language,credits,profile_snapshot,file_name,media_type,status,created_at,submitted_at,reviewer_note
      FROM spotlight_publications WHERE destination='library' AND project_type=$1 AND profile_snapshot->>'department'=$2 AND status IN ('submitted','changes_required') ORDER BY submitted_at NULLS LAST,created_at`,[type,sourceDepartment]);
    res.json({ok:true,office:actor.office_name,appointment:{name:actor.name,role:actor.role_title,email:actor.email},projectType:type,items:rows});
  });
  app.get('/api/spotlight/final-publishing/media/:id',async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();const actor=await current(req);
    if(!actor)return res.status(401).json({ok:false,error:'Final Publishing Office sign-in required.'});
    const type=actor.office_key==='BOOK_FINAL_PUBLISHING'?'book':'audio',sourceDepartment=type==='book'?'author':'music';
    const {rows:[item]}=await query(`SELECT file_name,media_type,media_bytes FROM spotlight_publications WHERE publication_id=$1 AND destination='library' AND project_type=$2 AND profile_snapshot->>'department'=$3 AND status IN ('submitted','changes_required')`,[req.params.id,type,sourceDepartment]);
    if(!item)return res.sendStatus(404);
    const safeName=String(item.file_name||'publication').replace(/[\\r\\n"\\\\]/g,'_');
    res.set({'Content-Type':item.media_type,'Content-Disposition':'inline; filename="'+safeName+'"','X-Content-Type-Options':'nosniff'});
    res.send(item.media_bytes);
  });
  app.post('/api/spotlight/final-publishing/:id/publish',async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();const actor=await current(req);
    if(!actor)return res.status(401).json({ok:false,error:'Final Publishing Office sign-in required.'});
    const type=actor.office_key==='BOOK_FINAL_PUBLISHING'?'book':'audio',sourceDepartment=type==='book'?'author':'music';
    const result=await withTransaction(async client=>{
      const {rows:[item]}=await client.query(`SELECT publication_id,title,rights_confirmed,status FROM spotlight_publications
        WHERE publication_id=$1 AND destination='library' AND project_type=$2 AND profile_snapshot->>'department'=$3 FOR UPDATE`,[req.params.id,type,sourceDepartment]);
      if(!item)return {error:'This release does not belong to your Final Publishing Office.',status:404};
      if(!item.rights_confirmed)return {error:'Documented publishing rights must be confirmed before final publication.',status:409};
      if(!['submitted','changes_required'].includes(item.status))return {error:'This release is no longer awaiting final publication.',status:409};
      await client.query(`UPDATE spotlight_publications SET status='approved',reviewer_id=$2,reviewer_note='',reviewed_at=NOW(),published_at=NOW() WHERE publication_id=$1`,[item.publication_id,actor.appointment_id]);
      await client.query(`INSERT INTO spotlight_final_publishing_audit(event_id,appointment_id,office_key,action,publication_id,details)
        VALUES($1,$2,$3,'FINAL_PUBLISHED',$4,$5::jsonb)`,[randomUUID(),actor.appointment_id,actor.office_key,item.publication_id,JSON.stringify({title:item.title,destination:'library',projectType:type})]);
      return {ok:true,item:{publication_id:item.publication_id,title:item.title,status:'approved',destination:'library',project_type:type,published_at:new Date().toISOString()}};
    });
    if(result.error)return res.status(result.status).json({ok:false,error:result.error});
    res.json(result);
  });
  app.post('/api/spotlight/final-publishing/:id/return',async(req,res)=>{
    res.set('Cache-Control','private, no-store');await ensure();const actor=await current(req);
    if(!actor)return res.status(401).json({ok:false,error:'Final Publishing Office sign-in required.'});
    const type=actor.office_key==='BOOK_FINAL_PUBLISHING'?'book':'audio',sourceDepartment=type==='book'?'author':'music',note=clean(req.body?.note,2000);
    if(note.length<8)return res.status(400).json({ok:false,error:'Provide a clear note explaining what must be corrected.'});
    const result=await withTransaction(async client=>{
      const {rows:[item]}=await client.query(`SELECT publication_id,title,status FROM spotlight_publications WHERE publication_id=$1 AND destination='library' AND project_type=$2 AND profile_snapshot->>'department'=$3 FOR UPDATE`,[req.params.id,type,sourceDepartment]);
      if(!item)return {error:'This release does not belong to your Final Publishing Office.',status:404};
      if(!['submitted','changes_required'].includes(item.status))return {error:'This release is no longer awaiting final publication.',status:409};
      await client.query(`UPDATE spotlight_publications SET status='changes_required',reviewer_id=$2,reviewer_note=$3,reviewed_at=NOW() WHERE publication_id=$1`,[item.publication_id,actor.appointment_id,note]);
      await client.query(`INSERT INTO spotlight_final_publishing_audit(event_id,appointment_id,office_key,action,publication_id,details)
        VALUES($1,$2,$3,'CHANGES_REQUESTED',$4,$5::jsonb)`,[randomUUID(),actor.appointment_id,actor.office_key,item.publication_id,JSON.stringify({title:item.title,note})]);
      return {ok:true};
    });
    if(result.error)return res.status(result.status).json({ok:false,error:result.error});
    res.json(result);
  });
  const requireAnyOffice=async(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    try{await ensure();const actor=await current(req);if(!actor)return res.redirect('/spotlight-final-publishing-login.html');req.finalPublishingOffice=actor;return next();}
    catch(error){console.error('Final Publishing Office page access:',error.code||error.name);return res.status(503).type('text').send('Final Publishing Office is temporarily unavailable.');}
  };
  return {ensure,requireOffice,requireAnyOffice,offices};
}
