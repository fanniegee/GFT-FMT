import { createHash, randomBytes, randomUUID } from 'node:crypto';

const OFFICES = {
  author_final: { name:'Author Final Publishing Office', workroom:'WORKROOM 01 – Authors’ Workroom', destination:'library', types:['book'] },
  music_final: { name:'Music Final Publishing Office', workroom:'Music Production Workroom (including Artist Workroom music projects)', destination:'library', types:['audio'] },
  film_final: { name:'Film Production Final Publishing Office', workroom:'Film Production Workroom', destination:'tv', types:['film','drama','comedy','video'] }
};
const secret=()=>randomBytes(32).toString('base64url');
const clean=(v,n=500)=>typeof v==='string'?v.trim().slice(0,n):'';

export function installFinalPublishingControl(app,{query,withTransaction,ensurePublishing,requireReviewer,getCookie,sha256,createPasswordHash,verifyPassword,deliverInvitation}) {
  let ready;
  const ensure=()=>ready??=withTransaction(async client=>{
    await ensurePublishing();
    await client.query(`
      CREATE TABLE IF NOT EXISTS spotlight_final_publishing_appointments(
        appointment_id UUID PRIMARY KEY, office_key TEXT NOT NULL CHECK(office_key IN ('music_final','film_final')),
        name TEXT NOT NULL,email TEXT NOT NULL,role_title TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING',password_hash TEXT,invite_hash TEXT UNIQUE,invite_expires TIMESTAMPTZ,
        invited_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),activated_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(office_key,email));
      CREATE TABLE IF NOT EXISTS spotlight_final_publishing_sessions(
        token_hash TEXT PRIMARY KEY,appointment_id UUID NOT NULL REFERENCES spotlight_final_publishing_appointments(appointment_id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL);
      CREATE TABLE IF NOT EXISTS spotlight_final_publishing_authorisations(
        request_id UUID PRIMARY KEY,publication_id UUID NOT NULL REFERENCES spotlight_publications(publication_id) ON DELETE CASCADE,
        office_key TEXT NOT NULL CHECK(office_key IN ('author_final','music_final','film_final')),
        originating_workroom TEXT NOT NULL,office_name TEXT NOT NULL,submitted_by_appointment_id TEXT NOT NULL,
        submitted_by_name TEXT NOT NULL,submitted_by_email TEXT NOT NULL,package_fingerprint TEXT NOT NULL,
        package_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','AUTHORISED','RETURNED','REJECTED','ON_HOLD','PUBLISHED')),
        decision_by_id TEXT,decision_by_name TEXT,decision_by_email TEXT,decision_note TEXT NOT NULL DEFAULT '',
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),decided_at TIMESTAMPTZ,published_at TIMESTAMPTZ,
        founder_decision TEXT,super_admin_decision TEXT,founder_decided_at TIMESTAMPTZ,super_admin_decided_at TIMESTAMPTZ,
        founder_decision_note TEXT NOT NULL DEFAULT '',super_admin_decision_note TEXT NOT NULL DEFAULT '');
      ALTER TABLE spotlight_final_publishing_authorisations ADD COLUMN IF NOT EXISTS founder_decision TEXT;
      ALTER TABLE spotlight_final_publishing_authorisations ADD COLUMN IF NOT EXISTS super_admin_decision TEXT;
      ALTER TABLE spotlight_final_publishing_authorisations ADD COLUMN IF NOT EXISTS founder_decided_at TIMESTAMPTZ;
      ALTER TABLE spotlight_final_publishing_authorisations ADD COLUMN IF NOT EXISTS super_admin_decided_at TIMESTAMPTZ;
      ALTER TABLE spotlight_final_publishing_authorisations ADD COLUMN IF NOT EXISTS founder_decision_note TEXT NOT NULL DEFAULT '';
      ALTER TABLE spotlight_final_publishing_authorisations ADD COLUMN IF NOT EXISTS super_admin_decision_note TEXT NOT NULL DEFAULT '';
      CREATE UNIQUE INDEX IF NOT EXISTS spotlight_final_publishing_open_request_idx
        ON spotlight_final_publishing_authorisations(publication_id) WHERE status IN ('PENDING','AUTHORISED','ON_HOLD');
      CREATE INDEX IF NOT EXISTS spotlight_final_publishing_queue_idx ON spotlight_final_publishing_authorisations(status,submitted_at DESC);
      CREATE TABLE IF NOT EXISTS spotlight_final_publishing_audit(
        event_id UUID PRIMARY KEY,request_id UUID,publication_id UUID,office_key TEXT NOT NULL,
        actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,actor_email TEXT NOT NULL,action TEXT NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS final_authorisation_id UUID;
      ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS published_by_office_key TEXT;
      ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS published_by_office_appointment_id TEXT;
    `);
  }).catch(e=>{ready=undefined;throw e;});

  const snapshot=row=>({title:row.title,project_type:row.project_type,destination:row.destination,publication_class:row.publication_class,
    publication_class_label:row.publication_class_label,tv_face:row.tv_face,tv_face_label:row.tv_face_label,file_name:row.file_name,
    media_type:row.media_type,profile_id:row.profile_id,owner_system_id:row.owner_system_id,credits:row.credits,profile_snapshot:row.profile_snapshot,rights_confirmed:row.rights_confirmed,release_type:row.release_type});
  const fingerprint=row=>createHash('sha256').update(JSON.stringify(snapshot(row))).update(Buffer.from(row.media_bytes)).digest('hex');
  async function officeIdentity(req){
    const authorToken=getCookie(req,'gft_spotlight_author_office_session');
    if(authorToken){
      const r=await query(`SELECT a.id AS appointment_id,a.name,a.email,a.role_title
        FROM spotlight_author_office_sessions s JOIN spotlight_author_office_invites a ON a.id=s.appointment_id
        WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.workroom_scope='AUTHOR_WORKROOM_01'
          AND a.office_key='publishing_qa' AND a.status='ACTIVE' AND a.password_hash IS NOT NULL
          AND a.capabilities @> '[\"library.publish.final\"]'::jsonb`,[sha256(authorToken)]);
      if(r.rows[0])return {...r.rows[0],office_key:'author_final'};
    }
    const token=getCookie(req,'gft_spotlight_final_publishing_session');if(!token)return null;
    const r=await query(`SELECT a.appointment_id,a.name,a.email,a.role_title,a.office_key
      FROM spotlight_final_publishing_sessions s JOIN spotlight_final_publishing_appointments a ON a.appointment_id=s.appointment_id
      WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.status='ACTIVE' AND a.password_hash IS NOT NULL`,[sha256(token)]);
    return r.rows[0]||null;
  }
  const officeAuth=(req,res,next)=>ensure().then(async()=>{req.finalOffice=await officeIdentity(req);if(!req.finalOffice)return res.status(401).json({ok:false,error:'Active Final Publishing Office sign-in required.'});next();}).catch(e=>{console.error('Final office auth:',e.code||e.name);res.status(500).json({ok:false,error:'Unable to verify office access.'});});
  const adminAuth=(req,res,next)=>requireReviewer(req,res,next);
  const audit=async(client,actor,office,action,requestId,publicationId,details={})=>client.query(
    `INSERT INTO spotlight_final_publishing_audit(event_id,request_id,publication_id,office_key,actor_id,actor_name,actor_email,action,details)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [randomUUID(),requestId||null,publicationId||null,office,actor.appointment_id||actor.admin_id||'admin',actor.name||'',actor.email||'',action,JSON.stringify(details)]);

  app.get('/api/spotlight/final-publishing/offices',adminAuth,async(_req,res)=>{
    await ensure();const [r,authors]=await Promise.all([query(`SELECT appointment_id,office_key,name,email,role_title,phone,status,created_at,activated_at FROM spotlight_final_publishing_appointments ORDER BY office_key,name`),query(`SELECT id AS appointment_id,name,email,role_title,phone,status,created_at,activated_at FROM spotlight_author_office_invites WHERE workroom_scope='AUTHOR_WORKROOM_01' AND office_key='publishing_qa' ORDER BY name`)]);
    res.json({ok:true,offices:Object.entries(OFFICES).map(([office_key,v])=>({office_key,...v,appointments:office_key==='author_final'?authors.rows:r.rows.filter(x=>x.office_key===office_key)}))});
  });
  app.post('/api/spotlight/final-publishing/offices/:officeKey/invite',adminAuth,async(req,res)=>{
    await ensure();const key=req.params.officeKey;if(!['music_final','film_final'].includes(key))return res.status(400).json({ok:false,error:'Author Final Publishing Office appointments remain in the existing WORKROOM 01 system.'});
    const name=clean(req.body?.name,160),email=clean(req.body?.email,254).toLowerCase(),role=clean(req.body?.roleTitle,120),phone=clean(req.body?.phone,40);
    if(!name||!email.includes('@')||!role)return res.status(400).json({ok:false,error:'Name, valid email and role title are required.'});
    const token=secret(),id=randomUUID(),admin=req.admin||{};
    try{await query(`INSERT INTO spotlight_final_publishing_appointments(appointment_id,office_key,name,email,role_title,phone,invite_hash,invite_expires,invited_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,NOW()+INTERVAL '7 days',$8)`,[id,key,name,email,role,phone,sha256(token),admin.admin_id||admin.email||'Spotlight Admin']);}
    catch(e){if(e.code==='23505')return res.status(409).json({ok:false,error:'This email already has an appointment in that office.'});throw e;}
    const dashboard=key==='music_final'?'/spotlight-music-final-publishing-dashboard.html':'/spotlight-film-final-publishing-dashboard.html';
    const path=dashboard+'#invite='+token;
    let delivery={email:{status:'NOT_CONFIGURED'}};
    try{if(deliverInvitation)delivery=await deliverInvitation({email,phone,name,role,notes:[OFFICES[key].name,OFFICES[key].workroom,'Final publication may be authorised by either the Founder or Spotlight Super Admin; one approval is sufficient.'].join(' · '),path});}catch{delivery={email:{status:'FAILED'}};}
    await withTransaction(client=>audit(client,{admin_id:admin.admin_id,name:admin.name||'Spotlight Admin',email:admin.email||''},key,'OFFICE_INVITED',null,null,{appointmentId:id,email,delivery}));
    res.status(201).json({ok:true,appointmentId:id,path,delivery,invitationToken:token});
  });
  app.post('/api/spotlight/final-publishing/office/accept',async(req,res)=>{
    await ensure();const token=String(req.body?.token||''),password=String(req.body?.password||'');
    if(token.length!==43||password.length<12||password.length>200)return res.status(400).json({ok:false,error:'A valid invitation and password of at least 12 characters are required.'});
    const accepted=await withTransaction(async c=>{const r=await c.query(`SELECT appointment_id,office_key,name FROM spotlight_final_publishing_appointments WHERE invite_hash=$1 AND invite_expires>NOW() AND password_hash IS NULL AND status='PENDING' FOR UPDATE`,[sha256(token)]);if(!r.rows[0])return null;const a=r.rows[0];await c.query(`UPDATE spotlight_final_publishing_appointments SET password_hash=$1,invite_hash=NULL,invite_expires=NULL,status='ACTIVE',activated_at=NOW() WHERE appointment_id=$2`,[await createPasswordHash(password),a.appointment_id]);const session=secret();await c.query(`INSERT INTO spotlight_final_publishing_sessions VALUES($1,$2,NOW()+INTERVAL '8 hours')`,[sha256(session),a.appointment_id]);return {...a,session};});
    if(!accepted)return res.status(400).json({ok:false,error:'Invitation expired, revoked or already used.'});
    res.cookie('gft_spotlight_final_publishing_session',accepted.session,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/',maxAge:28800000});
    const dashboard=accepted.office_key==='music_final'?'/spotlight-music-final-publishing-dashboard.html':'/spotlight-film-final-publishing-dashboard.html';
    res.json({ok:true,office:OFFICES[accepted.office_key].name,path:dashboard});
  });
  app.post('/api/spotlight/final-publishing/office/login',async(req,res)=>{
    await ensure();const email=clean(req.body?.email,254).toLowerCase(),password=String(req.body?.password||'');
    const r=await query(`SELECT appointment_id,office_key,password_hash FROM spotlight_final_publishing_appointments WHERE email=$1 AND office_key=$2 AND status='ACTIVE'`,[email,clean(req.body?.officeKey,30)]);
    const a=r.rows.find(x=>x.password_hash&&password.length<=200);if(!a||!await verifyPassword(password,a.password_hash))return res.status(401).json({ok:false,error:'Email or password is incorrect.'});
    const session=secret();await query(`INSERT INTO spotlight_final_publishing_sessions VALUES($1,$2,NOW()+INTERVAL '8 hours')`,[sha256(session),a.appointment_id]);
    res.cookie('gft_spotlight_final_publishing_session',session,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/',maxAge:28800000});
    const dashboard=a.office_key==='music_final'?'/spotlight-music-final-publishing-dashboard.html':'/spotlight-film-final-publishing-dashboard.html';
    res.json({ok:true,path:dashboard});
  });
  app.post('/api/spotlight/final-publishing/office/logout',async(req,res)=>{const t=getCookie(req,'gft_spotlight_final_publishing_session');if(t)await query('DELETE FROM spotlight_final_publishing_sessions WHERE token_hash=$1',[sha256(t)]);res.clearCookie('gft_spotlight_final_publishing_session',{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/'}).json({ok:true});});
  app.get('/api/spotlight/final-publishing/office/me',officeAuth,(req,res)=>res.json({ok:true,office:req.finalOffice,definition:OFFICES[req.finalOffice.office_key]}));

  app.get('/api/spotlight/final-publishing/office/queue',officeAuth,async(req,res)=>{
    const a=req.finalOffice,s=OFFICES[a.office_key];const r=await query(`SELECT p.publication_id,p.project_type,p.destination,p.tv_face,p.tv_face_label,p.title,p.description,p.language,p.publication_class_label,p.credits,p.profile_snapshot,p.file_name,p.media_type,p.status,p.submitted_at
      FROM spotlight_publications p WHERE p.destination=$1 AND p.project_type=ANY($2::text[]) AND p.status IN ('submitted','changes_required')
      AND ($3::text<>'music_final' OR p.tv_face='world_music') ORDER BY p.submitted_at DESC LIMIT 100`,[s.destination,s.types,a.office_key]);
    res.json({ok:true,items:r.rows});
  });
  app.get('/api/spotlight/final-publishing/office/media/:publicationId',officeAuth,async(req,res)=>{const a=req.finalOffice,p=await getPublicationForOffice(req.params.publicationId,a.office_key);if(!p||!['submitted','changes_required'].includes(p.status))return res.sendStatus(404);res.set({'Cache-Control':'private, no-store','Content-Type':p.media_type,'Content-Disposition':'inline; filename='+JSON.stringify(String(p.file_name).replace(/[\r\n"\\]/g,'_')),'X-Content-Type-Options':'nosniff'});return res.send(p.media_bytes);});
  app.post('/api/spotlight/final-publishing/office/request/:publicationId',officeAuth,async(req,res)=>{
    const a=req.finalOffice,s=OFFICES[a.office_key];const r=await query('SELECT * FROM spotlight_publications WHERE publication_id=$1',[req.params.publicationId]);const p=r.rows[0];
    if(!p||p.destination!==s.destination||!s.types.includes(p.project_type)||(a.office_key==='music_final'&&p.tv_face!=='world_music')||!['submitted','changes_required'].includes(p.status))return res.status(404).json({ok:false,error:'This work is not awaiting final publication in your office.'});
    const c=req.body?.checklist,required=['fileChecked','rightsConfirmed','metadataChecked','professionalReviews'];
    if(!c||required.some(k=>c[k]!==true))return res.status(400).json({ok:false,error:'Complete all four final-office checks first.'});
    const id=randomUUID(),fp=fingerprint(p),snap={...snapshot(p),checklist:c};
    try{await query(`INSERT INTO spotlight_final_publishing_authorisations(request_id,publication_id,office_key,originating_workroom,office_name,submitted_by_appointment_id,submitted_by_name,submitted_by_email,package_fingerprint,package_snapshot)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,[id,p.publication_id,a.office_key,s.workroom,s.name,a.appointment_id,a.name,a.email,fp,JSON.stringify(snap)]);}
    catch(e){if(e.code==='23505')return res.status(409).json({ok:false,error:'An active authorisation request already exists for this publication.'});throw e;}
    await withTransaction(client=>audit(client,a,a.office_key,'AUTHORISATION_REQUESTED',id,p.publication_id,snap));
    res.status(201).json({ok:true,requestId:id,status:'PENDING',message:'Submitted to Founder and Spotlight Super Admin for independent final publication authorisation.'});
  });
  app.get('/api/spotlight/final-publishing/office/requests',officeAuth,async(req,res)=>{
    const a=req.finalOffice;const r=await query(`SELECT r.request_id,r.publication_id,r.status,r.decision_note,r.founder_decision,r.super_admin_decision,r.submitted_at,r.decided_at,r.published_at,p.title,p.file_name FROM spotlight_final_publishing_authorisations r JOIN spotlight_publications p ON p.publication_id=r.publication_id WHERE r.office_key=$1 AND r.submitted_by_appointment_id=$2 ORDER BY r.submitted_at DESC LIMIT 100`,[a.office_key,a.appointment_id]);res.json({ok:true,items:r.rows});
  });
  app.get('/api/spotlight/final-publishing/media/:publicationId',adminAuth,async(req,res)=>{await ensure();const p=(await query(`SELECT p.media_type,p.file_name,p.media_bytes FROM spotlight_publications p JOIN spotlight_final_publishing_authorisations r ON r.publication_id=p.publication_id WHERE p.publication_id=$1 AND r.status IN ('PENDING','ON_HOLD','AUTHORISED')`,[req.params.publicationId])).rows[0];if(!p)return res.sendStatus(404);res.set({'Cache-Control':'private, no-store','Content-Type':p.media_type,'Content-Disposition':'inline; filename='+JSON.stringify(String(p.file_name).replace(/[\r\n"\\]/g,'_')),'X-Content-Type-Options':'nosniff'});return res.send(p.media_bytes);});
  app.get('/api/spotlight/final-publishing/authorisations',adminAuth,async(_req,res)=>{
    await ensure();const r=await query(`SELECT r.request_id,r.publication_id,r.office_key,r.originating_workroom,r.office_name,r.submitted_by_name,r.submitted_by_email,r.package_snapshot,r.status,r.decision_note,r.founder_decision,r.super_admin_decision,r.founder_decision_note,r.super_admin_decision_note,r.submitted_at,r.decided_at,r.published_at,p.title,p.project_type,p.destination,p.tv_face_label,p.publication_class_label,p.file_name,p.media_type,p.profile_snapshot,p.status AS publication_status FROM spotlight_final_publishing_authorisations r JOIN spotlight_publications p ON p.publication_id=r.publication_id ORDER BY CASE r.status WHEN 'PENDING' THEN 0 WHEN 'ON_HOLD' THEN 1 WHEN 'AUTHORISED' THEN 2 ELSE 3 END,r.submitted_at DESC LIMIT 300`);res.json({ok:true,items:r.rows});
  });
  app.post('/api/spotlight/final-publishing/authorisations/:id/decision',adminAuth,async(req,res)=>{
    await ensure();const decision=String(req.body?.decision||''),note=clean(req.body?.note,2000);if(!['AUTHORISE','RETURN','REJECT','HOLD'].includes(decision))return res.status(400).json({ok:false,error:'Invalid decision.'});if(decision!=='AUTHORISE'&&note.length<8)return res.status(400).json({ok:false,error:'A clear reason is required.'});
    const actor=req.admin||{},role=String(actor.role||'').toUpperCase();
    const column=role==='FOUNDER'?'founder':role==='SPOTLIGHT_SUPER_ADMIN'?'super_admin':'';
    if(!column)return res.status(403).json({ok:false,error:'Only the Founder or Spotlight Super Admin may make final publication decisions.'});
    const result=await withTransaction(async c=>{
      const q=await c.query('SELECT * FROM spotlight_final_publishing_authorisations WHERE request_id=$1 FOR UPDATE',[req.params.id]);const r=q.rows[0];if(!r||!['PENDING','ON_HOLD','RETURNED','REJECTED'].includes(r.status))return {error:'This request is no longer awaiting a decision.',status:409};
      const pub=(await c.query('SELECT * FROM spotlight_publications WHERE publication_id=$1 FOR UPDATE',[r.publication_id])).rows[0];if(!pub||fingerprint(pub)!==r.package_fingerprint)return {error:'The publication package changed. The office must request authorisation again.',status:409};
      const ownDecision=r[column+'_decision'];if(ownDecision&&ownDecision!=='HOLD')return {error:'Your authority has already recorded a decision for this request.',status:409};
      let status,founderDecision=r.founder_decision,superAdminDecision=r.super_admin_decision;
      if(decision==='AUTHORISE'){
        if(column==='founder')founderDecision='AUTHORISE';else superAdminDecision='AUTHORISE';
        status='AUTHORISED';
        const sql=`UPDATE spotlight_final_publishing_authorisations SET ${column}_decision='AUTHORISE',${column}_decided_at=NOW(),${column}_decision_note=$1,status=$2,decision_by_id=$3,decision_by_name=$4,decision_by_email=$5,decision_note=$1,decided_at=NOW() WHERE request_id=$6`;
        await c.query(sql,[note,status,actor.admin_id||'admin',actor.name||role,actor.email||'',req.params.id]);
        await c.query(`UPDATE spotlight_publications SET status='changes_required',reviewer_note=NULL,reviewed_at=NULL WHERE publication_id=$1 AND status='rejected'`,[r.publication_id]);
      }else{
        const otherDecision=column==='founder'?r.super_admin_decision:r.founder_decision;
        status=otherDecision==='AUTHORISE'?'AUTHORISED':decision==='HOLD'?'ON_HOLD':(otherDecision==='REJECT'?'REJECTED':otherDecision==='RETURN'?'RETURNED':'PENDING');
        const sql=`UPDATE spotlight_final_publishing_authorisations SET ${column}_decision=$1,${column}_decided_at=NOW(),${column}_decision_note=$2,status=$3,decision_by_id=$4,decision_by_name=$5,decision_by_email=$6,decision_note=$2,decided_at=NOW() WHERE request_id=$7`;
        await c.query(sql,[decision,note,status,actor.admin_id||'admin',actor.name||role,actor.email||'',req.params.id]);
        if(status!=='AUTHORISED'&&decision==='RETURN')await c.query(`UPDATE spotlight_publications SET status='changes_required',reviewer_note=$1 WHERE publication_id=$2`,[note,r.publication_id]);
        if(status!=='AUTHORISED'&&decision==='REJECT')await c.query(`UPDATE spotlight_publications SET status='rejected',reviewer_note=$1,reviewed_at=NOW() WHERE publication_id=$2`,[note,r.publication_id]);
      }
      await audit(c,{...actor,name:actor.name||role},r.office_key,column+'_DECISION_'+decision,req.params.id,r.publication_id,{note,status});
      return {ok:true,status,founderDecision:column==='founder'?decision:r.founder_decision,superAdminDecision:column==='super_admin'?decision:r.super_admin_decision,message:status==='AUTHORISED'?'A final authority has authorised this publication. That approval overrides any contrary decision. The originating office may now publish.':'Your decision is recorded. The other authority may independently override it by authorising the package.'};
    });
    if(result.error)return res.status(result.status).json({ok:false,error:result.error});res.json(result);
  });
  app.post('/api/spotlight/final-publishing/authorisations/:id/publish',adminAuth,async(req,res)=>{
    const actor=req.admin||{};
    if(String(actor.role||'').toUpperCase()!=='SPOTLIGHT_SUPER_ADMIN')return res.status(403).json({ok:false,error:'Spotlight Super Admin publishing authority is required for this action.'});
    await ensure();
    const result=await withTransaction(async client=>{
      const q=await client.query('SELECT * FROM spotlight_final_publishing_authorisations WHERE request_id=$1 FOR UPDATE',[req.params.id]);
      const r=q.rows[0];if(!r||r.status!=='AUTHORISED')return {error:'An approval from either authority is required before publishing.',status:403};
      const p=(await client.query('SELECT * FROM spotlight_publications WHERE publication_id=$1 FOR UPDATE',[r.publication_id])).rows[0];
      if(!p||fingerprint(p)!==r.package_fingerprint)return {error:'The publication package changed after authorisation. Request authorisation again.',status:409};
      const office=OFFICES[r.office_key];
      if(!office||p.destination!==office.destination||!office.types.includes(p.project_type)||(r.office_key==='music_final'&&p.tv_face!=='world_music'))return {error:'This publication is outside its originating office scope.',status:403};
      const update=await client.query(`UPDATE spotlight_publications SET status='approved',reviewer_note='Published by Spotlight Super Admin following final authorisation.',reviewed_at=NOW(),published_at=NOW(),final_authorisation_id=$2,published_by_office_key=$3,published_by_office_appointment_id=$4 WHERE publication_id=$1 AND status IN ('submitted','changes_required')`,[p.publication_id,r.request_id,r.office_key,'super_admin:'+String(actor.admin_id||actor.email||'')]);
      if(!update.rowCount)return {error:'Publication is no longer awaiting release.',status:409};
      await client.query(`UPDATE spotlight_final_publishing_authorisations SET status='PUBLISHED',published_at=NOW() WHERE request_id=$1 AND status='AUTHORISED'`,[r.request_id]);
      await audit(client,actor,r.office_key,'PUBLISHED_BY_SPOTLIGHT_SUPER_ADMIN',r.request_id,p.publication_id,{destination:p.destination,tvFace:p.tv_face});
      return {ok:true,publicationId:p.publication_id,message:'Published by Spotlight Super Admin to the originating workroom’s authorised destination.'};
    });
    if(result.error)return res.status(result.status).json({ok:false,error:result.error});
    res.json(result);
  });
  app.post('/api/spotlight/final-publishing/office/publish/:requestId',officeAuth,async(req,res)=>{
    const a=req.finalOffice,result=await withTransaction(async c=>{
      const q=await c.query('SELECT * FROM spotlight_final_publishing_authorisations WHERE request_id=$1 AND office_key=$2 FOR UPDATE',[req.params.requestId,a.office_key]);const r=q.rows[0];if(!r||r.status!=='AUTHORISED')return {error:'Approval from either the Founder or Spotlight Super Admin is required before publishing.',status:403};
      const p=(await c.query('SELECT * FROM spotlight_publications WHERE publication_id=$1 FOR UPDATE',[r.publication_id])).rows[0];if(!p||fingerprint(p)!==r.package_fingerprint)return {error:'The publication package changed after authorisation. Request authorisation again.',status:409};
      const s=OFFICES[a.office_key];if(p.destination!==s.destination||!s.types.includes(p.project_type)||(a.office_key==='music_final'&&p.tv_face!=='world_music'))return {error:'This publication is outside your office scope.',status:403};
      const update=await c.query(`UPDATE spotlight_publications SET status='approved',reviewer_note='Published following Founder or Spotlight Super Admin authorisation.',reviewed_at=NOW(),published_at=NOW(),final_authorisation_id=$2,published_by_office_key=$3,published_by_office_appointment_id=$4 WHERE publication_id=$1 AND status IN ('submitted','changes_required')`,[p.publication_id,r.request_id,a.office_key,a.appointment_id]);if(!update.rowCount)return {error:'Publication is no longer awaiting release.',status:409};
      await c.query(`UPDATE spotlight_final_publishing_authorisations SET status='PUBLISHED',published_at=NOW() WHERE request_id=$1 AND status='AUTHORISED'`,[r.request_id]);await audit(c,a,a.office_key,'PUBLISHED',r.request_id,p.publication_id,{destination:p.destination,tvFace:p.tv_face});return {ok:true,publicationId:p.publication_id,message:'Published to the authorised public destination.'};
    });
    if(result.error)return res.status(result.status).json({ok:false,error:result.error});res.json(result);
  });
  app.get('/api/spotlight/final-publishing/audit',adminAuth,async(_req,res)=>{await ensure();const r=await query('SELECT * FROM spotlight_final_publishing_audit ORDER BY created_at DESC LIMIT 500');res.json({ok:true,events:r.rows});});
  app.post('/api/spotlight/final-publishing/appointments/:id/status',adminAuth,async(req,res)=>{await ensure();if(typeof req.body?.active!=='boolean')return res.sendStatus(400);const r=await query(`UPDATE spotlight_final_publishing_appointments SET status=$1,updated_at=NOW() WHERE appointment_id=$2 RETURNING appointment_id,office_key,status`,[req.body.active?'ACTIVE':'SUSPENDED',req.params.id]);if(!r.rows[0])return res.sendStatus(404);if(!req.body.active)await query('DELETE FROM spotlight_final_publishing_sessions WHERE appointment_id=$1',[req.params.id]);res.json({ok:true,appointment:r.rows[0]});});
  return ensure;
}
