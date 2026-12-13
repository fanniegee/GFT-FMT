import { createHash, randomUUID } from 'node:crypto';

const departments = new Set(['author','artist','music','film']);
const statuses = new Set(['draft','submitted','changes_required','approved','rejected','withdrawn']);
const channels = new Set(['spotlight','gft_tv','social','email','website','press','external']);
const clean = (v,n) => typeof v === 'string' ? v.trim().slice(0,n) : '';
const validDate = v => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);
const validAsset = v => {
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; }
  catch { return false; }
};

export function installSpotlightMarketing(app,{query,withTransaction,ensureProfiles,requireReviewer}) {
  let ready;
  const ensure = () => ready ??= withTransaction(async client => {
    await ensureProfiles();
    await client.query(`
      CREATE TABLE IF NOT EXISTS spotlight_marketing_campaigns (
        campaign_id UUID PRIMARY KEY,
        owner_system_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        department TEXT NOT NULL CHECK(department IN ('author','artist','music','film')),
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        audience TEXT NOT NULL,
        description TEXT NOT NULL,
        channels JSONB NOT NULL DEFAULT '[]'::jsonb,
        assets JSONB NOT NULL DEFAULT '[]'::jsonb,
        start_date DATE,
        end_date DATE,
        status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','changes_required','approved','rejected','withdrawn')),
        execution_status TEXT NOT NULL DEFAULT 'planning',
        reviewer_id TEXT,
        reviewer_note TEXT,
        submitted_at TIMESTAMPTZ,
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK(end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
      );
      ALTER TABLE spotlight_marketing_campaigns ADD COLUMN IF NOT EXISTS execution_status TEXT NOT NULL DEFAULT 'planning';
      CREATE TABLE IF NOT EXISTS spotlight_marketing_reports (
        report_id UUID PRIMARY KEY,
        campaign_id UUID NOT NULL REFERENCES spotlight_marketing_campaigns(campaign_id) ON DELETE CASCADE,
        owner_system_id TEXT NOT NULL,
        report_date DATE NOT NULL DEFAULT CURRENT_DATE,
        metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
        source_note TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS spotlight_marketing_reports_campaign_idx
        ON spotlight_marketing_reports(campaign_id,report_date DESC,created_at DESC);
      CREATE INDEX IF NOT EXISTS spotlight_marketing_owner_idx
        ON spotlight_marketing_campaigns(owner_system_id,updated_at DESC);
      CREATE INDEX IF NOT EXISTS spotlight_marketing_review_idx
        ON spotlight_marketing_campaigns(status,submitted_at)
        WHERE status IN ('submitted','changes_required');
    `);
  }).catch(error => { ready = undefined; throw error; });

  async function identity(req) {
    const auth=String(req.get('authorization')||'');
    const bearer=auth.startsWith('Bearer ')?auth.slice(7):'';
    if(!/^[A-Za-z0-9_-]{43}$/.test(bearer))return null;
    const result=await query(`SELECT owner_system_id,department FROM spotlight_studio_api_tokens
      WHERE token_hash=$1 AND expires_at>NOW() LIMIT 1`,
      [createHash('sha256').update(bearer).digest('base64url')]);
    const user=result.rows[0];
    return user&&departments.has(user.department)?user:null;
  }
  const creator = handler => async(req,res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const user=await identity(req);
      if(!user)return res.status(401).json({ok:false,error:'Open Marketing Hub from your signed-in Spotlight Workroom.'});
      await ensure();
      return await handler(req,res,user);
    } catch(error) {
      console.error('Spotlight Marketing:',error.code||error.name);
      return res.status(500).json({ok:false,error:'Marketing Hub could not complete that request.'});
    }
  };
  function campaignInput(body) {
    const title=clean(body?.title,140),objective=clean(body?.objective,1000),
      audience=clean(body?.audience,1000),description=clean(body?.description,3000);
    const channelsIn=Array.isArray(body?.channels)?[...new Set(body.channels.filter(x=>channels.has(x)))].slice(0,7):[];
    const assetsIn=Array.isArray(body?.assets)?body.assets.slice(0,8).map(x=>({
      label:clean(x?.label,80),url:clean(x?.url,1000),kind:clean(x?.kind,30)
    })): [];
    const start=clean(body?.startDate,10)||null,end=clean(body?.endDate,10)||null;
    if(!title||!objective||!audience||!description||!channelsIn.length||
      !validDate(start)||!validDate(end)||(start&&end&&end<start)||
      assetsIn.some(a=>!a.label||!validAsset(a.url)||!['poster','trailer','press_kit','artwork','other'].includes(a.kind))) return null;
    return {title,objective,audience,description,channels:channelsIn,assets:assetsIn,start,end};
  }

  app.get('/api/spotlight/marketing/campaigns',creator(async(req,res,user)=>{
    const rows=await query(`SELECT campaign_id,profile_id,department,title,objective,audience,description,
      channels,assets,start_date,end_date,status,execution_status,reviewer_note,submitted_at,reviewed_at,created_at,updated_at,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('reportId',r.report_id,'reportDate',r.report_date,'metrics',r.metrics,'sourceNote',r.source_note,'createdAt',r.created_at) ORDER BY r.report_date DESC,r.created_at DESC)
        FROM spotlight_marketing_reports r WHERE r.campaign_id=spotlight_marketing_campaigns.campaign_id),'[]'::jsonb) AS reports
      FROM spotlight_marketing_campaigns WHERE owner_system_id=$1 AND department=$2
      ORDER BY updated_at DESC LIMIT 100`,[user.owner_system_id,user.department]);
    res.json({ok:true,items:rows.rows});
  }));
  app.post('/api/spotlight/marketing/campaigns',creator(async(req,res,user)=>{
    const profileId=clean(req.body?.profileId,100),data=campaignInput(req.body);
    if(!profileId||!data)return res.status(400).json({ok:false,error:'Complete all campaign details, select channels and provide valid HTTPS asset links and dates.'});
    const profile=await query(`SELECT profile_id FROM spotlight_profiles WHERE profile_id=$1
      AND owner_system_id=$2 AND department=$3 AND status IN ('draft','published')`,
      [profileId,user.owner_system_id,user.department]);
    if(!profile.rowCount)return res.status(403).json({ok:false,error:'Choose a saved profile that belongs to you in this workroom.'});
    const id=randomUUID();
    await query(`INSERT INTO spotlight_marketing_campaigns
      (campaign_id,owner_system_id,profile_id,department,title,objective,audience,description,channels,assets,start_date,end_date)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12)`,
      [id,user.owner_system_id,profileId,user.department,data.title,data.objective,data.audience,data.description,
       JSON.stringify(data.channels),JSON.stringify(data.assets),data.start,data.end]);
    res.status(201).json({ok:true,campaignId:id,status:'draft'});
  }));
  app.patch('/api/spotlight/marketing/campaigns/:id',creator(async(req,res,user)=>{
    const data=campaignInput(req.body);
    if(!data)return res.status(400).json({ok:false,error:'Check the campaign details, dates, channels and HTTPS asset links.'});
    const result=await query(`UPDATE spotlight_marketing_campaigns SET title=$3,objective=$4,audience=$5,
      description=$6,channels=$7::jsonb,assets=$8::jsonb,start_date=$9,end_date=$10,updated_at=NOW()
      WHERE campaign_id=$1 AND owner_system_id=$2 AND department=$11 AND status IN ('draft','changes_required')
      RETURNING campaign_id,status`,
      [req.params.id,user.owner_system_id,data.title,data.objective,data.audience,data.description,
       JSON.stringify(data.channels),JSON.stringify(data.assets),data.start,data.end,user.department]);
    if(!result.rowCount)return res.status(409).json({ok:false,error:'Only your draft or changes-requested campaigns can be edited.'});
    res.json({ok:true,item:result.rows[0]});
  }));
  app.post('/api/spotlight/marketing/campaigns/:id/submit',creator(async(req,res,user)=>{
    const result=await query(`UPDATE spotlight_marketing_campaigns SET status='submitted',submitted_at=NOW(),
      reviewer_note=NULL,updated_at=NOW() WHERE campaign_id=$1 AND owner_system_id=$2 AND department=$3
      AND status IN ('draft','changes_required') RETURNING campaign_id,status`,
      [req.params.id,user.owner_system_id,user.department]);
    if(!result.rowCount)return res.status(409).json({ok:false,error:'Save a draft or requested changes before submitting it for review.'});
    res.json({ok:true,item:result.rows[0]});
  }));
  app.post('/api/spotlight/marketing/campaigns/:id/withdraw',creator(async(req,res,user)=>{
    const result=await query(`UPDATE spotlight_marketing_campaigns SET status='withdrawn',updated_at=NOW()
      WHERE campaign_id=$1 AND owner_system_id=$2 AND department=$3 AND status='submitted'
      RETURNING campaign_id,status`,[req.params.id,user.owner_system_id,user.department]);
    if(!result.rowCount)return res.status(409).json({ok:false,error:'Only a submitted campaign can be withdrawn.'});
    res.json({ok:true,item:result.rows[0]});
  }));

  app.patch('/api/spotlight/marketing/campaigns/:id/schedule',creator(async(req,res,user)=>{
    const executionStatus=req.body?.executionStatus;
    const start=clean(req.body?.startDate,10),end=clean(req.body?.endDate,10);
    if(!['scheduled','active','completed'].includes(executionStatus)||!validDate(start)||!validDate(end)||!start||!end||end<start)
      return res.status(400).json({ok:false,error:'Choose a valid campaign stage and complete start and end dates.'});
    const result=await withTransaction(async client=>{
      const row=await client.query(`SELECT campaign_id,execution_status FROM spotlight_marketing_campaigns
        WHERE campaign_id=$1 AND owner_system_id=$2 AND department=$3 AND status='approved' FOR UPDATE`,
        [req.params.id,user.owner_system_id,user.department]);
      if(!row.rowCount)return null;
      const current=row.rows[0].execution_status||'planning';
      const next={planning:'scheduled',scheduled:'active',active:'completed'}[current];
      if(next!==executionStatus)return false;
      const saved=await client.query(`UPDATE spotlight_marketing_campaigns SET execution_status=$2,
        start_date=$3,end_date=$4,updated_at=NOW() WHERE campaign_id=$1 RETURNING campaign_id,execution_status,start_date,end_date`,
        [req.params.id,executionStatus,start,end]);
      return saved.rows[0];
    });
    if(result===null)return res.status(404).json({ok:false,error:'Approved campaign not found.'});
    if(!result)return res.status(409).json({ok:false,error:'Campaign stages must progress in order: planning, scheduled, active, completed.'});
    res.json({ok:true,item:result});
  }));
  app.post('/api/spotlight/marketing/campaigns/:id/reports',creator(async(req,res,user)=>{
    const metrics=req.body?.metrics||{},keys=['reach','impressions','clicks','conversions'];
    const cleanMetrics={};
    for(const key of keys){
      const value=metrics[key];
      if(value!==''&&value!==null&&value!==undefined){
        const n=Number(value);
        if(!Number.isSafeInteger(n)||n<0||n>1000000000)return res.status(400).json({ok:false,error:'Enter non-negative whole-number campaign metrics.'});
        cleanMetrics[key]=n;
      }
    }
    const sourceNote=clean(req.body?.sourceNote,500),reportDate=clean(req.body?.reportDate,10)||null;
    if(!Object.keys(cleanMetrics).length||sourceNote.length<5||!validDate(reportDate))
      return res.status(400).json({ok:false,error:'Enter at least one metric, its source and a valid report date.'});
    const result=await query(`INSERT INTO spotlight_marketing_reports(report_id,campaign_id,owner_system_id,report_date,metrics,source_note)
      SELECT $1,campaign_id,$2,COALESCE($3::date,CURRENT_DATE),$4::jsonb,$5
      FROM spotlight_marketing_campaigns WHERE campaign_id=$6 AND owner_system_id=$2 AND department=$7
        AND status='approved' AND execution_status IN ('scheduled','active','completed')
      RETURNING report_id,report_date,metrics,source_note,created_at`,
      [randomUUID(),user.owner_system_id,reportDate,JSON.stringify(cleanMetrics),sourceNote,req.params.id,user.department]);
    if(!result.rowCount)return res.status(409).json({ok:false,error:'Reports can be added only to your approved, scheduled campaigns.'});
    res.status(201).json({ok:true,item:result.rows[0]});
  }));

  app.get('/api/spotlight/marketing/review',requireReviewer,async(_req,res)=>{
    res.set('Cache-Control','private, no-store');
    try {
      await ensure();
      const rows=await query(`SELECT campaign_id,owner_system_id,profile_id,department,title,objective,audience,
        description,channels,assets,start_date,end_date,status,submitted_at,created_at
        FROM spotlight_marketing_campaigns WHERE status='submitted' ORDER BY submitted_at ASC LIMIT 150`);
      res.json({ok:true,items:rows.rows});
    } catch(error) {
      console.error('Spotlight Marketing review:',error.code||error.name);
      res.status(500).json({ok:false,error:'Unable to load the campaign review queue.'});
    }
  });
  app.post('/api/spotlight/marketing/review/:id',requireReviewer,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      await ensure();
      const decision=req.body?.decision,note=clean(req.body?.note,2000);
      if(!['approved','rejected','changes_required'].includes(decision)||
        (decision!=='approved'&&note.length<8))
        return res.status(400).json({ok:false,error:'Choose an outcome and provide a clear note for rejections or requested changes.'});
      const result=await query(`UPDATE spotlight_marketing_campaigns SET status=$2,reviewer_id=$3,
        reviewer_note=$4,reviewed_at=NOW(),updated_at=NOW() WHERE campaign_id=$1 AND status='submitted'
        RETURNING campaign_id,status`,[req.params.id,decision,req.admin.admin_id,note]);
      if(!result.rowCount)return res.status(404).json({ok:false,error:'Submitted campaign not found.'});
      res.json({ok:true,item:result.rows[0]});
    } catch(error) {
      console.error('Spotlight Marketing decision:',error.code||error.name);
      res.status(500).json({ok:false,error:'Unable to record the campaign decision.'});
    }
  });
  return ensure;
}
