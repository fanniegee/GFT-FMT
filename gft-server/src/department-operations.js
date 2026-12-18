import { randomUUID } from 'node:crypto';

const channelNames = {
  business_enterprise: 'Business & Enterprise TV',
  lifestyle_living: 'Lifestyle & Living',
  technology_innovation: 'Technology & Innovation',
  documentary_world: 'Documentary World',
  children_family: 'Children & Family TV',
  agriculture_environment: 'Agriculture & Environment TV',
  wildlife_safari: 'Wildlife & Safari TV',
  travel_discovery: 'Travel & Discovery TV',
  health_wellness: 'Health & Wellness TV',
  news_current_affairs: 'News & Current Affairs',
  sports_world: 'Guvaza Sports World',
  sports_news: 'World Sports News',
  world_music: 'World Music Channel',
  world_religion: 'World Religious Channel',
  movie_world: 'Movie World',
  drama_lab: 'The Drama Lab'
};
const slug = /^[a-z0-9-]{2,80}$/;
const id = /^[0-9a-f-]{36}$/i;
const clean = (v, max = 180) => typeof v === 'string' ? v.trim().slice(0, max) : '';

export function installDepartmentOperations(app, { query, getAuthenticatedAdmin, getCookie, sha256, ensureProfiles, ensureWorkrooms, ensurePublishing, ensureMarketplace, ensureMarketing }) {
  app.get('/api/library/public-collections', async (_req,res) => {
    res.set('Cache-Control','public, max-age=60');
    try {
      await ensurePublishing();
      await ensure();
      const result=await query(`SELECT c.collection_id,c.title,c.description,c.slug,
        COALESCE(jsonb_agg(jsonb_build_object(
          'id',p.publication_id,'title',p.title,'description',p.description,'project_type',p.project_type,
          'category',p.publication_class_label,'language',p.language,'profile',p.profile_snapshot,
          'mediaUrl','/api/spotlight/publishing/media/'||p.publication_id
        ) ORDER BY i.sort_order,p.published_at DESC) FILTER (WHERE p.publication_id IS NOT NULL),'[]'::jsonb) AS items
        FROM gft_library_collections c
        LEFT JOIN gft_library_collection_items i ON i.collection_id=c.collection_id
        LEFT JOIN spotlight_publications p ON p.publication_id=i.publication_id AND p.destination='library' AND p.status='approved'
        WHERE c.status='active' AND c.visibility='public'
        GROUP BY c.collection_id HAVING COUNT(p.publication_id)>0
        ORDER BY c.sort_order,c.title LIMIT 30`);
      res.json({ok:true,collections:result.rows});
    } catch (error) {
      console.error('Public Library collections failed',error.code||error.name);
      res.status(503).json({ok:false,error:'Library collections are temporarily unavailable.'});
    }
  });

  app.get('/api/gft-tv/public-operations', async (_req,res) => {
    res.set('Cache-Control','public, max-age=30');
    try {
      await ensurePublishing();
      await ensure();
      const [channels,programming] = await Promise.all([
        query(`SELECT channel,display_name,description,enabled,featured FROM gft_tv_channel_settings WHERE channel <> 'entertainment_world' ORDER BY display_name`),
        query(`SELECT s.slot_id,s.channel,s.starts_at,s.ends_at,s.slot_label,p.title,p.publication_id
          FROM gft_tv_programming s JOIN spotlight_publications p ON p.publication_id=s.publication_id
          JOIN gft_tv_channel_settings ch ON ch.channel=s.channel AND ch.enabled=TRUE\n          WHERE s.status='scheduled' AND s.ends_at>NOW() AND p.destination='tv' AND p.status='approved'
          ORDER BY s.starts_at ASC LIMIT 100`)
      ]);
      res.json({ok:true,channels:channels.rows,programming:programming.rows});
    } catch (error) {
      console.error('Public GFT.TV operations config failed',error.code||error.name);
      res.status(503).json({ok:false,error:'GFT.TV operations data is temporarily unavailable.'});
    }
  });
  const cookieName = 'gft_department_session';
  let schema;
  const ensure = () => schema ??= query(`
    CREATE TABLE IF NOT EXISTS gft_department_staff (id TEXT PRIMARY KEY, department TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, password_hash TEXT, invite_hash TEXT UNIQUE, invite_expires TIMESTAMPTZ, invited_by TEXT NOT NULL, UNIQUE(department,email));\n    CREATE TABLE IF NOT EXISTS gft_department_sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES gft_department_staff ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL);\n    ALTER TABLE gft_department_staff ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';\n    CREATE TABLE IF NOT EXISTS gft_department_audit_events (event_id TEXT PRIMARY KEY, department TEXT NOT NULL, actor_id TEXT NOT NULL, actor_email TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, target_id TEXT, details JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());\n    CREATE TABLE IF NOT EXISTS gft_library_members (member_id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password_hash TEXT NOT NULL);\n    CREATE TABLE IF NOT EXISTS gft_library_reading (member_id TEXT NOT NULL REFERENCES gft_library_members ON DELETE CASCADE,book_id TEXT NOT NULL,progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(member_id,book_id));\n    CREATE TABLE IF NOT EXISTS gft_library_newsletter (email TEXT PRIMARY KEY,subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW());\n    CREATE TABLE IF NOT EXISTS gft_library_support_cases (case_id UUID PRIMARY KEY,member_id TEXT NOT NULL REFERENCES gft_library_members(member_id) ON DELETE CASCADE,subject TEXT NOT NULL,details TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());\n    CREATE TABLE IF NOT EXISTS gft_library_collections (
      collection_id UUID PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      slug TEXT NOT NULL UNIQUE, visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
      sort_order INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
      created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS gft_library_collection_items (
      collection_id UUID NOT NULL REFERENCES gft_library_collections(collection_id) ON DELETE CASCADE,
      publication_id UUID NOT NULL REFERENCES spotlight_publications(publication_id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0, added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(collection_id, publication_id)
    );
    CREATE TABLE IF NOT EXISTS gft_tv_channel_settings (
      channel TEXT PRIMARY KEY, display_name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT TRUE, featured BOOLEAN NOT NULL DEFAULT FALSE,
      updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS gft_tv_programming (
      slot_id UUID PRIMARY KEY, channel TEXT NOT NULL, publication_id UUID NOT NULL REFERENCES spotlight_publications(publication_id),
      starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL, slot_label TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','cancelled','completed')),
      created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), CHECK(ends_at > starts_at)
    );
    CREATE INDEX IF NOT EXISTS gft_tv_programming_channel_time_idx ON gft_tv_programming(channel, starts_at);
  `).then(async () => {
    for (const [channel, name] of Object.entries(channelNames)) {
      await query(`INSERT INTO gft_tv_channel_settings(channel,display_name,updated_by)
        VALUES($1,$2,'system') ON CONFLICT(channel) DO NOTHING`, [channel, name]);
    }
  }).catch(e => { schema = undefined; throw e; });
  async function actor(req, res, department) {
    const founder = await getAuthenticatedAdmin(req);
    const session = getCookie(req, cookieName);
    let staff = null;
    if (session) {
      const r = await query(`SELECT a.id,a.email,a.name,a.role FROM gft_department_sessions s
        JOIN gft_department_staff a ON a.id=s.staff_id
        WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.department=$2 AND a.status='ACTIVE'`, [sha256(session), department]);
      staff = r.rows[0] || null;
    }
    const isFounder = String(founder?.role || '').toUpperCase() === 'FOUNDER';
    if (!isFounder && staff?.role !== 'SUPER_ADMIN') {
      res.status(staff ? 403 : 401).json({ error: 'Department Super Admin access is required.' });
      return null;
    }
    return { id: isFounder ? founder.admin_id : staff.id, email: isFounder ? founder.email : staff.email };
  }
  function route(method, path, department, handler) {
    app[method]('/api/staff-admin/' + department + '/operations' + path, async (req,res) => {
      res.set('Cache-Control','private, no-store');
      try { await ensurePublishing(); if(department==='spotlight'){ await ensureProfiles(); await ensureWorkrooms(); await ensureMarketplace(); await ensureMarketing(); } await ensure(); const who=await actor(req,res,department); if(!who)return; await handler(req,res,who); }
      catch (e) { console.error('Department operations failed', e.code || e.name); res.status(500).json({error:'Unable to complete this operations request.'}); }
    });
  }
  async function audit(who, department, action, target, details={}) {
    await query(`INSERT INTO gft_department_audit_events(event_id,department,actor_id,actor_email,action,target_id,details)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`, ['DEA-'+randomUUID(),department,who.id,who.email,action,target,JSON.stringify(details)]);
  }

  route('get','', 'spotlight', async (_req,res) => {
    const [creators,collaborations,listings,enquiries,campaigns,reports,distributions] = await Promise.all([
      query(`SELECT profile_id,display_name,department,status,workroom_listed,workroom_suspended,updated_at FROM spotlight_profiles WHERE status<>'archived' ORDER BY updated_at DESC LIMIT 100`),
      query(`SELECT collaboration_id,department,sender_name,recipient_name,kind,subject,status,updated_at FROM spotlight_collaborations ORDER BY updated_at DESC LIMIT 100`),
      query(`SELECT l.listing_id,l.title,l.category,l.department,l.status,l.pricing_model,l.currency,l.price_amount,l.created_at,p.display_name AS creator FROM spotlight_marketplace_listings l LEFT JOIN spotlight_profiles p ON p.profile_id=l.profile_id ORDER BY l.updated_at DESC LIMIT 100`),
      query(`SELECT e.enquiry_id,e.buyer_name,e.seller_name,e.message,e.status,e.created_at,l.title AS listing_title FROM spotlight_marketplace_enquiries e JOIN spotlight_marketplace_listings l ON l.listing_id=e.listing_id ORDER BY e.created_at DESC LIMIT 100`),
      query(`SELECT c.campaign_id,c.title,c.objective,c.audience,c.status,c.execution_status,c.start_date,c.end_date,p.display_name AS creator FROM spotlight_marketing_campaigns c LEFT JOIN spotlight_profiles p ON p.profile_id=c.profile_id ORDER BY c.updated_at DESC LIMIT 100`),
      query(`SELECT r.report_id,r.campaign_id,r.report_date,r.metrics,r.source_note,r.created_at FROM spotlight_marketing_reports r ORDER BY r.report_date DESC,r.created_at DESC LIMIT 100`),
      query(`SELECT d.distribution_id,d.campaign_id,d.publication_id,d.channel,d.status,d.submitted_at,d.reviewed_at FROM spotlight_marketing_distributions d ORDER BY d.created_at DESC LIMIT 100`)
    ]);
    res.json({creators:creators.rows,collaborations:collaborations.rows,listings:listings.rows,enquiries:enquiries.rows,campaigns:campaigns.rows,reports:reports.rows,distributions:distributions.rows});
  });

  route('post','/creators/:id/visibility','spotlight',async(req,res,who)=>{
    const listed=req.body?.listed;if(typeof listed!=='boolean')return res.status(400).json({error:'Choose listed or unlisted.'});
    const r=await query(`UPDATE spotlight_profiles SET workroom_listed=$2,updated_at=NOW()
      WHERE profile_id=$1 AND status='draft' RETURNING profile_id,display_name,workroom_listed`,[req.params.id,listed]);
    if(!r.rowCount)return res.status(404).json({error:'Only an existing draft profile can have its workroom visibility changed.'});
    await audit(who,'spotlight','CREATOR_WORKROOM_VISIBILITY_CHANGED',req.params.id,{listed});
    res.json({ok:true,item:r.rows[0]});
  });
  route('post','/creators/:id/moderation','spotlight',async(req,res,who)=>{
    const suspended=req.body?.suspended;if(typeof suspended!=='boolean')return res.status(400).json({error:'Choose whether this profile should appear in Creator Workrooms.'});
    const r=await query(`UPDATE spotlight_profiles SET workroom_suspended=$2,updated_at=NOW() WHERE profile_id=$1
      RETURNING profile_id,display_name,workroom_suspended`,[req.params.id,suspended]);
    if(!r.rowCount)return res.status(404).json({error:'Creator profile not found.'});
    await audit(who,'spotlight','CREATOR_WORKROOM_MODERATION_CHANGED',req.params.id,{suspended});
    res.json({ok:true,item:r.rows[0]});
  });
  route('post','/collaborations/:id/close','spotlight',async(req,res,who)=>{
    if(!id.test(req.params.id))return res.sendStatus(400);
    const r=await query(`UPDATE spotlight_collaborations SET status='closed',updated_at=NOW()
      WHERE collaboration_id=$1 AND status IN ('pending','accepted') RETURNING collaboration_id,status`,[req.params.id]);
    if(!r.rowCount)return res.status(404).json({error:'Open collaboration not found.'});
    await audit(who,'spotlight','COLLABORATION_CLOSED_BY_ADMIN',req.params.id);
    res.json({ok:true,item:r.rows[0]});
  });
  route('post','/listings/:id/status','spotlight',async(req,res,who)=>{
    const status=req.body?.status;if(!['active','paused'].includes(status)||!id.test(req.params.id))return res.status(400).json({error:'Choose active or paused.'});
    const r=await query(`UPDATE spotlight_marketplace_listings SET status=$2,updated_at=NOW() WHERE listing_id=$1 RETURNING listing_id,status`,[req.params.id,status]);
    if(!r.rowCount)return res.status(404).json({error:'Marketplace listing not found.'});
    await audit(who,'spotlight','MARKETPLACE_LISTING_STATUS_CHANGED',req.params.id,{status});
    res.json({ok:true,item:r.rows[0]});
  });
  route('post','/enquiries/:id/status','spotlight',async(req,res,who)=>{
    const status=req.body?.status;if(!['new','closed'].includes(status)||!id.test(req.params.id))return res.status(400).json({error:'Department oversight may only reopen or close an enquiry; buyer and seller decisions remain theirs.'});
    const r=await query(`UPDATE spotlight_marketplace_enquiries SET status=$2,updated_at=NOW() WHERE enquiry_id=$1 RETURNING enquiry_id,status`,[req.params.id,status]);
    if(!r.rowCount)return res.status(404).json({error:'Marketplace enquiry not found.'});
    await audit(who,'spotlight','MARKETPLACE_ENQUIRY_STATUS_CHANGED',req.params.id,{status});
    res.json({ok:true,item:r.rows[0]});
  });
  route('post','/campaigns/:id/execution','spotlight',async(req,res,who)=>{
    const status=req.body?.status;if(!['planning','scheduled','active','paused','completed'].includes(status)||!id.test(req.params.id))return res.status(400).json({error:'Invalid campaign execution state.'});
    const r=await query(`UPDATE spotlight_marketing_campaigns SET execution_status=$2,updated_at=NOW()
      WHERE campaign_id=$1 AND status='approved' RETURNING campaign_id,execution_status`,[req.params.id,status]);
    if(!r.rowCount)return res.status(409).json({error:'Only an already-approved campaign can be operationally managed.'});
    await audit(who,'spotlight','APPROVED_CAMPAIGN_EXECUTION_CHANGED',req.params.id,{status});
    res.json({ok:true,item:r.rows[0]});
  });

  route('get','', 'library', async (_req,res) => {
    const [collections,works,readers,newsletter,cases,curatedItems] = await Promise.all([
      query(`SELECT c.collection_id,c.title,c.description,c.slug,c.visibility,c.sort_order,c.status,c.created_at,COUNT(i.publication_id)::int AS item_count
        FROM gft_library_collections c LEFT JOIN gft_library_collection_items i ON i.collection_id=c.collection_id
        GROUP BY c.collection_id ORDER BY c.sort_order,c.title`),
      query(`SELECT publication_id,title,project_type,publication_class_label,language,published_at,profile_snapshot
        FROM spotlight_publications WHERE destination='library' AND status='approved' ORDER BY published_at DESC LIMIT 200`),
      query(`SELECT m.member_id,m.name,m.email,COUNT(r.book_id)::int AS saved_titles,MAX(r.updated_at) AS last_reading_activity
        FROM gft_library_members m LEFT JOIN gft_library_reading r ON r.member_id=m.member_id
        GROUP BY m.member_id ORDER BY last_reading_activity DESC NULLS LAST LIMIT 200`),
      query(`SELECT email,subscribed_at FROM gft_library_newsletter ORDER BY subscribed_at DESC LIMIT 200`),
      query(`SELECT s.case_id,s.member_id,m.name,m.email,s.subject,s.details,s.status,s.created_at,s.updated_at
        FROM gft_library_support_cases s JOIN gft_library_members m ON m.member_id=s.member_id ORDER BY s.updated_at DESC LIMIT 200`),
      query(`SELECT i.collection_id,i.publication_id,c.title AS collection_title,p.title AS publication_title,i.sort_order
        FROM gft_library_collection_items i JOIN gft_library_collections c ON c.collection_id=i.collection_id
        JOIN spotlight_publications p ON p.publication_id=i.publication_id ORDER BY c.sort_order,i.sort_order,p.title`)
    ]);
    res.json({collections:collections.rows,works:works.rows,readers:readers.rows,newsletter:newsletter.rows,cases:cases.rows,curatedItems:curatedItems.rows});
  });
  route('post','/collections','library',async(req,res,who)=>{
    const title=clean(req.body?.title,120),description=clean(req.body?.description,1000),visibility=req.body?.visibility==='private'?'private':'public';
    const collectionSlug=clean(req.body?.slug,80).toLowerCase();
    if(!title||!slug.test(collectionSlug))return res.status(400).json({error:'Enter a title and a short URL slug using lowercase letters, numbers or hyphens.'});
    const r=await query(`INSERT INTO gft_library_collections(collection_id,title,description,slug,visibility,created_by)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING collection_id,title,slug,visibility,status`,[randomUUID(),title,description,collectionSlug,visibility,who.id]);
    await audit(who,'library','LIBRARY_COLLECTION_CREATED',r.rows[0].collection_id,{title,visibility});
    res.status(201).json({ok:true,item:r.rows[0]});
  });
  route('post','/collections/:id/items','library',async(req,res,who)=>{
    const publicationId=req.body?.publicationId;
    if(!id.test(req.params.id)||!id.test(publicationId||''))return res.status(400).json({error:'Choose a valid collection and approved publication.'});
    const r=await query(`INSERT INTO gft_library_collection_items(collection_id,publication_id)
      SELECT $1,p.publication_id FROM gft_library_collections c CROSS JOIN spotlight_publications p
      WHERE c.collection_id=$1 AND c.status='active' AND p.publication_id=$2 AND p.destination='library' AND p.status='approved'
      ON CONFLICT DO NOTHING RETURNING collection_id,publication_id`,[req.params.id,publicationId]);
    if(!r.rowCount)return res.status(409).json({error:'Collection unavailable or work is not approved for the Library.'});
    await audit(who,'library','APPROVED_WORK_ADDED_TO_COLLECTION',publicationId,{collectionId:req.params.id});
    res.status(201).json({ok:true,item:r.rows[0]});
  });
  route('delete','/collections/:id/items/:publicationId','library',async(req,res,who)=>{
    if(!id.test(req.params.id)||!id.test(req.params.publicationId))return res.sendStatus(400);
    const r=await query('DELETE FROM gft_library_collection_items WHERE collection_id=$1 AND publication_id=$2 RETURNING collection_id,publication_id',[req.params.id,req.params.publicationId]);
    if(!r.rowCount)return res.status(404).json({error:'Collection item not found.'});
    await audit(who,'library','APPROVED_WORK_REMOVED_FROM_COLLECTION',req.params.publicationId,{collectionId:req.params.id});
    res.json({ok:true});
  });
  route('post','/readers/:id/support','library',async(req,res,who)=>{
    const subject=clean(req.body?.subject,160),details=clean(req.body?.details,2000);
    if(!subject||!details)return res.status(400).json({error:'Enter a support subject and details.'});
    const r=await query(`INSERT INTO gft_library_support_cases(case_id,member_id,subject,details,created_by)
      SELECT $1,member_id,$3,$4,$5 FROM gft_library_members WHERE member_id=$2
      RETURNING case_id,member_id,subject,details,status,created_at`,[randomUUID(),req.params.id,subject,details,who.id]);
    if(!r.rowCount)return res.status(404).json({error:'Reader account not found.'});
    await audit(who,'library','READER_SUPPORT_CASE_CREATED',r.rows[0].case_id,{memberId:req.params.id});
    res.status(201).json({ok:true,item:r.rows[0]});
  });
  route('post','/support/:id/status','library',async(req,res,who)=>{
    const status=req.body?.status;if(!['open','closed'].includes(status)||!id.test(req.params.id))return res.status(400).json({error:'Choose open or closed.'});
    const r=await query(`UPDATE gft_library_support_cases SET status=$2,updated_at=NOW() WHERE case_id=$1 RETURNING case_id,status`,[req.params.id,status]);
    if(!r.rowCount)return res.status(404).json({error:'Reader support case not found.'});
    await audit(who,'library','READER_SUPPORT_CASE_STATUS_CHANGED',req.params.id,{status});
    res.json({ok:true,item:r.rows[0]});
  });
  route('post','/collections/:id/status','library',async(req,res,who)=>{
    const status=req.body?.status;if(!['active','archived'].includes(status)||!id.test(req.params.id))return res.status(400).json({error:'Choose active or archived.'});
    const r=await query(`UPDATE gft_library_collections SET status=$2,updated_at=NOW() WHERE collection_id=$1 RETURNING collection_id,status`,[req.params.id,status]);
    if(!r.rowCount)return res.status(404).json({error:'Collection not found.'});
    await audit(who,'library','LIBRARY_COLLECTION_STATUS_CHANGED',req.params.id,{status});
    res.json({ok:true,item:r.rows[0]});
  });

  route('get','', 'tv', async (_req,res) => {
    const [channels,programming,placements,events,works] = await Promise.all([
      query(`SELECT channel,display_name,description,enabled,featured,updated_at FROM gft_tv_channel_settings WHERE channel <> 'entertainment_world' ORDER BY display_name`),
      query(`SELECT s.slot_id,s.channel,s.starts_at,s.ends_at,s.slot_label,s.status,p.title,p.publication_id
        FROM gft_tv_programming s JOIN spotlight_publications p ON p.publication_id=s.publication_id
        ORDER BY s.starts_at DESC LIMIT 200`),
      query(`SELECT d.distribution_id,d.channel,d.status,d.created_at,p.title,p.publication_id,c.title AS campaign_title
        FROM spotlight_marketing_distributions d JOIN spotlight_publications p ON p.publication_id=d.publication_id
        LEFT JOIN spotlight_marketing_campaigns c ON c.campaign_id=d.campaign_id ORDER BY d.created_at DESC LIMIT 200`),
      query(`SELECT d.channel,e.event_type,COUNT(*)::int AS total,DATE_TRUNC('day',e.created_at) AS day
        FROM spotlight_marketing_analytics_events e JOIN spotlight_marketing_distributions d ON d.distribution_id=e.distribution_id
        GROUP BY d.channel,e.event_type,DATE_TRUNC('day',e.created_at) ORDER BY day DESC LIMIT 180`),
      query(`SELECT publication_id,title FROM spotlight_publications WHERE destination='tv' AND status='approved' ORDER BY published_at DESC LIMIT 200`),
      query(`SELECT publication_id,title FROM spotlight_publications WHERE destination='tv' AND status='approved' ORDER BY published_at DESC LIMIT 200`)
    ]);
    res.json({channels:channels.rows,programming:programming.rows,placements:placements.rows,analytics:events.rows,works:works.rows});
  });
  route('patch','/channels/:channel','tv',async(req,res,who)=>{
    const channel=req.params.channel;if(!channelNames[channel])return res.status(404).json({error:'Unknown GFT.TV channel.'});
    const displayName=clean(req.body?.displayName,120),description=clean(req.body?.description,1000);
    const enabled=req.body?.enabled,featured=req.body?.featured;
    if(!displayName||typeof enabled!=='boolean'||typeof featured!=='boolean')return res.status(400).json({error:'Provide a channel name, enabled and featured settings.'});
    const r=await query(`UPDATE gft_tv_channel_settings SET display_name=$2,description=$3,enabled=$4,featured=$5,updated_by=$6,updated_at=NOW()
      WHERE channel=$1 RETURNING channel,display_name,description,enabled,featured`,[channel,displayName,description,enabled,featured,who.id]);
    await audit(who,'tv','TV_CHANNEL_SETTINGS_UPDATED',channel,{displayName,enabled,featured});
    res.json({ok:true,item:r.rows[0]});
  });
  route('post','/programming','tv',async(req,res,who)=>{
    const channel=req.body?.channel,publicationId=req.body?.publicationId,label=clean(req.body?.label,160);
    const starts=new Date(req.body?.startsAt),ends=new Date(req.body?.endsAt);
    if(!channelNames[channel]||!id.test(publicationId||'')||!Number.isFinite(+starts)||!Number.isFinite(+ends)||ends<=starts)return res.status(400).json({error:'Choose a channel, approved TV work and a valid start/end time.'});
    const r=await query(`INSERT INTO gft_tv_programming(slot_id,channel,publication_id,starts_at,ends_at,slot_label,created_by)
      SELECT $1,$2,p.publication_id,$4,$5,$6,$7 FROM spotlight_publications p
      WHERE p.publication_id=$3 AND p.destination='tv' AND p.status='approved'
        AND EXISTS (SELECT 1 FROM gft_tv_channel_settings c WHERE c.channel=$2 AND c.enabled=TRUE)
        AND NOT EXISTS (SELECT 1 FROM gft_tv_programming s WHERE s.channel=$2 AND s.status='scheduled' AND s.starts_at < $5 AND s.ends_at > $4)
      RETURNING slot_id,channel,publication_id,starts_at,ends_at,slot_label,status`,[randomUUID(),channel,publicationId,starts,ends,label,who.id]);
    if(!r.rowCount)return res.status(409).json({error:'The work must be approved for GFT.TV and the requested channel time must be free.'});
    await audit(who,'tv','TV_PROGRAMMING_SLOT_CREATED',r.rows[0].slot_id,{channel,publicationId});
    res.status(201).json({ok:true,item:r.rows[0]});
  });
  route('post','/programming/:id/status','tv',async(req,res,who)=>{
    const status=req.body?.status;if(!['scheduled','cancelled','completed'].includes(status)||!id.test(req.params.id))return res.status(400).json({error:'Invalid programming status.'});
    const r=await query(`UPDATE gft_tv_programming SET status=$2 WHERE slot_id=$1 RETURNING slot_id,status`,[req.params.id,status]);
    if(!r.rowCount)return res.status(404).json({error:'Programming slot not found.'});
    await audit(who,'tv','TV_PROGRAMMING_STATUS_CHANGED',req.params.id,{status});
    res.json({ok:true,item:r.rows[0]});
  });
}
