import { createHash, randomBytes, randomUUID } from 'node:crypto';
import rateLimit from 'express-rate-limit';

const channels = {
  sports_world: 'Guvaza Sports World', sports_news: 'World Sports News', world_music: 'World Music Channel',
  world_religion: 'World Religious Channel', movie_world: 'Movie World', drama_lab: 'The Drama Lab'
};
const currencies = new Set(['USD','ZAR','BWP','ZMW','MWK','MZN','GBP','EUR']);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v,max=240) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const digest = value => createHash('sha256').update(String(value)).digest('hex');

export function installGftTvViewers(app, { query, withTransaction, getAuthenticatedAdmin, getCookie, createPasswordHash, verifyPassword, sendEmail }) {
  let ready;
  const ensure = () => ready ??= withTransaction(async client => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS gft_tv_channel_settings (
        channel TEXT PRIMARY KEY, display_name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        enabled BOOLEAN NOT NULL DEFAULT TRUE, featured BOOLEAN NOT NULL DEFAULT FALSE,
        updated_by TEXT NOT NULL DEFAULT 'system', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE gft_tv_channel_settings ADD COLUMN IF NOT EXISTS access_tier TEXT NOT NULL DEFAULT 'free';
      ALTER TABLE gft_tv_channel_settings ADD COLUMN IF NOT EXISTS subscription_plan_code TEXT;
      CREATE TABLE IF NOT EXISTS gft_tv_subscription_plans (
        plan_code TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        billing_interval TEXT NOT NULL DEFAULT 'month' CHECK(billing_interval='month'),
        price_amount NUMERIC(12,2), currency TEXT, enabled BOOLEAN NOT NULL DEFAULT FALSE,
        updated_by TEXT NOT NULL DEFAULT 'system', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS gft_tv_viewers (
        viewer_id UUID PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
        country TEXT NOT NULL, password_hash TEXT NOT NULL,
        email_verified_at TIMESTAMPTZ, verification_hash TEXT, verification_expires TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS gft_tv_viewer_sessions (
        session_hash TEXT PRIMARY KEY, viewer_id UUID NOT NULL REFERENCES gft_tv_viewers(viewer_id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS gft_tv_viewer_sessions_expiry_idx ON gft_tv_viewer_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS gft_tv_subscriptions (
        subscription_id UUID PRIMARY KEY, viewer_id UUID NOT NULL REFERENCES gft_tv_viewers(viewer_id),
        plan_code TEXT NOT NULL REFERENCES gft_tv_subscription_plans(plan_code), terms_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), status TEXT NOT NULL
          CHECK(status IN ('AWAITING_PLAN_CONFIGURATION','AWAITING_PAYMENT_CONNECTION','PENDING_PAYMENT','ACTIVE','PAST_DUE','CANCELLED','EXPIRED')),
        payment_provider TEXT NOT NULL DEFAULT 'not_connected', provider_reference TEXT,
        period_start TIMESTAMPTZ, period_end TIMESTAMPTZ, requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS gft_tv_subscriptions_viewer_idx ON gft_tv_subscriptions(viewer_id,requested_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS gft_tv_subscription_open_request_idx ON gft_tv_subscriptions(viewer_id,plan_code)
        WHERE status IN ('AWAITING_PLAN_CONFIGURATION','AWAITING_PAYMENT_CONNECTION','PENDING_PAYMENT','ACTIVE','PAST_DUE');
      CREATE TABLE IF NOT EXISTS gft_tv_viewer_audit (
        event_id UUID PRIMARY KEY, viewer_id UUID REFERENCES gft_tv_viewers(viewer_id), action TEXT NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS gft_department_staff (
        id TEXT PRIMARY KEY, department TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
        password_hash TEXT, invite_hash TEXT UNIQUE, invite_expires TIMESTAMPTZ, invited_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE', UNIQUE(department,email)
      );
      CREATE TABLE IF NOT EXISTS gft_department_sessions (
        token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES gft_department_staff ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL
      );`);
    for (const [channel, displayName] of Object.entries(channels)) {
      await client.query(`INSERT INTO gft_tv_channel_settings(channel,display_name,updated_by) VALUES($1,$2,'system') ON CONFLICT(channel) DO NOTHING`,[channel,displayName]);
    }
    await client.query(`INSERT INTO gft_tv_subscription_plans(plan_code,name,description,enabled)
      VALUES('tv_monthly','GFT.TV Monthly','Monthly access to channels assigned to this plan.',FALSE) ON CONFLICT(plan_code) DO NOTHING`);
  }).catch(error => { ready=undefined; throw error; });

  const origin = () => String(process.env.GFT_TV_PUBLIC_ORIGIN || 'https://gft-tv.onrender.com').replace(/\/$/,'');
  const cookieName = 'gft_tv_viewer_session';
  const sessionCookie = (res,token,maxAge) => res.append('Set-Cookie',`${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);
  const clearCookie = res => res.append('Set-Cookie',`${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  async function viewer(req) {
    const token=getCookie(req,cookieName); if(!token||token.length<40)return null;
    const result=await query(`SELECT v.viewer_id,v.name,v.email,v.country,v.email_verified_at FROM gft_tv_viewer_sessions s
      JOIN gft_tv_viewers v USING(viewer_id) WHERE s.session_hash=$1 AND s.expires_at>NOW() AND v.email_verified_at IS NOT NULL`,[digest(token)]);
    return result.rows[0]||null;
  }
  async function access(viewerId, planCode) {
    if(!viewerId)return false;
    const result=await query(`SELECT 1 FROM gft_tv_subscriptions WHERE viewer_id=$1 AND plan_code=$2 AND status='ACTIVE'
      AND (period_end IS NULL OR period_end>NOW()) LIMIT 1`,[viewerId,planCode]);
    return Boolean(result.rowCount);
  }
  async function requireViewer(req,res) {
    const current=await viewer(req); if(!current){res.status(401).json({ok:false,error:'Sign in with your verified GFT.TV viewer account.'});return null;} return current;
  }
  async function requireTvManager(req,res) {
    const admin=await getAuthenticatedAdmin(req);
    if(String(admin?.role||'').toUpperCase()==='FOUNDER')return {id:admin.admin_id,email:admin.email};
    const token=getCookie(req,'gft_department_session');
    if(token){const row=(await query(`SELECT a.id,a.email FROM gft_department_sessions s JOIN gft_department_staff a ON a.id=s.staff_id
      WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.department='tv' AND a.role='SUPER_ADMIN' AND a.status='ACTIVE'`,[digest(token)])).rows[0];if(row)return {id:row.id,email:row.email};}
    res.status(admin?403:401).json({ok:false,error:'GFT.TV Super Admin or Founder access is required.'}); return null;
  }
  const registrationLimit=rateLimit({windowMs:15*60*1000,limit:6,standardHeaders:true,legacyHeaders:false});
  const loginLimit=rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:true,legacyHeaders:false});

  app.get('/api/gft-tv/channels',async(_req,res)=>{res.set('Cache-Control','no-store');try{await ensure();const r=await query(`SELECT c.channel,c.display_name,c.description,c.enabled,c.featured,c.access_tier,c.subscription_plan_code,p.name AS plan_name,p.price_amount,p.currency,p.enabled AS plan_enabled
    FROM gft_tv_channel_settings c LEFT JOIN gft_tv_subscription_plans p ON p.plan_code=c.subscription_plan_code ORDER BY c.display_name`);res.json({ok:true,channels:r.rows});}catch(e){console.error('TV channel access config:',e.code||e.name);res.status(503).json({ok:false,error:'TV channel information is temporarily unavailable.'});}});
  app.get('/api/gft-tv/plans',async(_req,res)=>{res.set('Cache-Control','no-store');try{await ensure();const r=await query(`SELECT p.plan_code,p.name,p.description,p.billing_interval,p.price_amount,p.currency,p.enabled,
    COALESCE(jsonb_agg(jsonb_build_object('channel',c.channel,'name',c.display_name)) FILTER(WHERE c.channel IS NOT NULL),'[]'::jsonb) AS channels
    FROM gft_tv_subscription_plans p LEFT JOIN gft_tv_channel_settings c ON c.subscription_plan_code=p.plan_code AND c.enabled=TRUE AND c.access_tier='subscription'
    GROUP BY p.plan_code ORDER BY p.name`);res.json({ok:true,plans:r.rows});}catch(e){console.error('TV plans:',e.code||e.name);res.status(503).json({ok:false,error:'TV subscription plans are temporarily unavailable.'});}});

  app.post('/api/gft-tv/viewer/register',registrationLimit,async(req,res)=>{res.set('Cache-Control','no-store');try{
    await ensure();const name=clean(req.body?.name,100),email=clean(req.body?.email,254).toLowerCase(),country=clean(req.body?.country,80),password=String(req.body?.password||'');
    if(name.length<2||!emailPattern.test(email)||!country||password.length<10||password.length>200)return res.status(400).json({ok:false,error:'Enter your name, valid email, country of residence and a password of at least 10 characters.'});
    const passwordHash=await createPasswordHash(password),token=randomBytes(32).toString('base64url'),viewerId=randomUUID();
    await query(`INSERT INTO gft_tv_viewers(viewer_id,name,email,country,password_hash,verification_hash,verification_expires)
      VALUES($1,$2,$3,$4,$5,$6,NOW()+INTERVAL '24 hours')`,[viewerId,name,email,country,passwordHash,digest(token)]);
    await sendEmail({to:email,subject:'Verify your GFT.TV viewer account',text:`Hello ${name},\n\nVerify your GFT.TV account using this link within 24 hours:\n${origin()}/viewer-account.html?verify=${encodeURIComponent(token)}\n\nYour account can browse the free channels after verification. Paid viewing remains locked until an active subscription is confirmed.\n\nGFT.TV`});
    res.status(201).json({ok:true,message:'Account created. Check your email to verify it before signing in.'});
  }catch(e){if(e.code==='23505')return res.status(409).json({ok:false,error:'An account already exists for that email. Sign in or request a new verification email.'});console.error('TV viewer registration:',e.code||e.name);res.status(503).json({ok:false,error:e.message?.includes('email')?'Account saved, but verification email could not be sent. Retry verification or contact GFT.TV support.':'Unable to create your account right now.'});}});

  app.post('/api/gft-tv/viewer/resend-verification',registrationLimit,async(req,res)=>{res.set('Cache-Control','no-store');try{await ensure();const email=clean(req.body?.email,254).toLowerCase();if(!emailPattern.test(email))return res.status(400).json({ok:false,error:'Enter your registered email address.'});const row=(await query(`SELECT viewer_id,name,email FROM gft_tv_viewers WHERE email=$1 AND email_verified_at IS NULL`,[email])).rows[0];if(!row)return res.json({ok:true,message:'If the account needs verification, a new link will be sent.'});const token=randomBytes(32).toString('base64url');await query(`UPDATE gft_tv_viewers SET verification_hash=$2,verification_expires=NOW()+INTERVAL '24 hours' WHERE viewer_id=$1`,[row.viewer_id,digest(token)]);await sendEmail({to:email,subject:'Verify your GFT.TV viewer account',text:`Hello ${row.name},\n\nVerify your GFT.TV account within 24 hours:\n${origin()}/viewer-account.html?verify=${encodeURIComponent(token)}\n\nGFT.TV`});res.json({ok:true,message:'A new verification link has been sent if the account is eligible.'});}catch(e){console.error('TV viewer verification resend:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to send the verification email right now.'});}});

  app.get('/api/gft-tv/viewer/verify',async(req,res)=>{res.set('Cache-Control','no-store');try{await ensure();const token=clean(req.query?.token,120);if(token.length<40)return res.status(400).json({ok:false,error:'Verification link is incomplete.'});const r=await query(`UPDATE gft_tv_viewers SET email_verified_at=COALESCE(email_verified_at,NOW()),verification_hash=NULL,verification_expires=NULL,updated_at=NOW()
    WHERE verification_hash=$1 AND verification_expires>NOW() RETURNING viewer_id`,[digest(token)]);if(!r.rowCount)return res.status(400).json({ok:false,error:'This verification link has expired or was already used. Request a new link.'});res.json({ok:true,message:'Email verified. You can now sign in.'});}catch(e){console.error('TV viewer verification:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to verify your account right now.'});}});

  app.post('/api/gft-tv/viewer/login',loginLimit,async(req,res)=>{res.set('Cache-Control','no-store');try{await ensure();const email=clean(req.body?.email,254).toLowerCase(),password=String(req.body?.password||'');const row=(await query(`SELECT viewer_id,name,email,country,password_hash,email_verified_at FROM gft_tv_viewers WHERE email=$1`,[email])).rows[0];if(!row||!await verifyPassword(password,row.password_hash))return res.status(401).json({ok:false,error:'Email or password is incorrect.'});if(!row.email_verified_at)return res.status(403).json({ok:false,error:'Verify your email before signing in. Use “Resend verification email” if needed.'});const token=randomBytes(32).toString('base64url'),ttl=30*24*60*60;await query(`INSERT INTO gft_tv_viewer_sessions(session_hash,viewer_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 days')`,[digest(token),row.viewer_id]);sessionCookie(res,token,ttl);res.json({ok:true,viewer:{viewerId:row.viewer_id,name:row.name,email:row.email,country:row.country}});}catch(e){console.error('TV viewer login:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to sign in right now.'});}});

  app.get('/api/gft-tv/viewer/me',async(req,res)=>{res.set('Cache-Control','no-store');try{await ensure();const user=await viewer(req);if(!user)return res.status(401).json({ok:false,error:'Sign in to your GFT.TV account.'});const [subs,channels]=await Promise.all([query(`SELECT s.subscription_id,s.plan_code,s.status,s.requested_at,s.period_end,p.name,p.price_amount,p.currency FROM gft_tv_subscriptions s JOIN gft_tv_subscription_plans p USING(plan_code) WHERE s.viewer_id=$1 ORDER BY s.requested_at DESC LIMIT 20`,[user.viewer_id]),query(`SELECT channel,display_name,access_tier,subscription_plan_code FROM gft_tv_channel_settings WHERE enabled=TRUE ORDER BY display_name`)]);const entitled=new Set(subs.rows.filter(s=>s.status==='ACTIVE'&&(!s.period_end||new Date(s.period_end)>new Date())).map(s=>s.plan_code));res.json({ok:true,viewer:{viewerId:user.viewer_id,name:user.name,email:user.email,country:user.country},subscriptions:subs.rows,channels:channels.rows.map(c=>({...c,canWatch:c.access_tier==='free'||entitled.has(c.subscription_plan_code)}))});}catch(e){console.error('TV viewer account:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to load your account.'});}});

  app.post('/api/gft-tv/viewer/logout',async(req,res)=>{try{const token=getCookie(req,cookieName);if(token)await query(`DELETE FROM gft_tv_viewer_sessions WHERE session_hash=$1`,[digest(token)]);}catch{}clearCookie(res);res.json({ok:true});});
  app.post('/api/gft-tv/viewer/subscriptions',async(req,res)=>{res.set('Cache-Control','no-store');try{await ensure();const user=await requireViewer(req,res);if(!user)return;if(req.body?.termsAccepted!==true)return res.status(400).json({ok:false,error:'Confirm the monthly access request terms before continuing.'});const code=clean(req.body?.planCode,40);const plan=(await query(`SELECT plan_code,enabled,price_amount,currency FROM gft_tv_subscription_plans WHERE plan_code=$1`,[code])).rows[0];if(!plan)return res.status(404).json({ok:false,error:'Subscription plan was not found.'});if(Number(plan.price_amount)>0&&!currencies.has(plan.currency))return res.status(409).json({ok:false,error:'The plan currency is not configured.'});const status=plan.enabled&&Number(plan.price_amount)>0?'AWAITING_PAYMENT_CONNECTION':'AWAITING_PLAN_CONFIGURATION';const id=randomUUID();const r=await query(`INSERT INTO gft_tv_subscriptions(subscription_id,viewer_id,plan_code,status,payment_provider) VALUES($1,$2,$3,$4,'not_connected')
    ON CONFLICT(viewer_id,plan_code) WHERE status IN ('AWAITING_PLAN_CONFIGURATION','AWAITING_PAYMENT_CONNECTION','PENDING_PAYMENT','ACTIVE','PAST_DUE') DO UPDATE SET updated_at=NOW() RETURNING subscription_id,status,plan_code`,[id,user.viewer_id,code,status]);await query(`INSERT INTO gft_tv_viewer_audit(event_id,viewer_id,action,details) VALUES($1,$2,'MONTHLY_ACCESS_REQUESTED',$3::jsonb)`,[randomUUID(),user.viewer_id,JSON.stringify({planCode:code,status:r.rows[0].status})]);res.status(201).json({ok:true,subscription:r.rows[0],message:r.rows[0].status==='AWAITING_PLAN_CONFIGURATION'?'Your request is recorded. Pricing or payment setup is still being prepared; no payment was taken and paid channels remain locked.':'Your request is recorded. Payment processing is not connected yet, so no payment was taken and paid channels remain locked.'});}catch(e){if(e.code==='23505')return res.status(409).json({ok:false,error:'You already have an open request for this plan.'});console.error('TV subscription request:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to record your subscription request.'});}});
  app.post('/api/gft-tv/viewer/subscriptions/:id/cancel',async(req,res)=>{try{const user=await requireViewer(req,res);if(!user)return;const r=await query(`UPDATE gft_tv_subscriptions SET status='CANCELLED',updated_at=NOW() WHERE subscription_id=$1 AND viewer_id=$2 AND status IN ('AWAITING_PLAN_CONFIGURATION','AWAITING_PAYMENT_CONNECTION','PENDING_PAYMENT') RETURNING subscription_id,status`,[req.params.id,user.viewer_id]);if(!r.rowCount)return res.status(409).json({ok:false,error:'Only an unpaid subscription request can be cancelled here.'});res.json({ok:true,subscription:r.rows[0]});}catch(e){console.error('TV subscription cancellation:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to cancel this request.'});}});

  app.get('/api/gft-tv/catalog/:channel',async(req,res)=>{res.set('Cache-Control','private, no-store');try{await ensure();const channel=clean(req.params.channel,40);const config=(await query(`SELECT channel,display_name,enabled,access_tier,subscription_plan_code FROM gft_tv_channel_settings WHERE channel=$1`,[channel])).rows[0];if(!config||!config.enabled)return res.status(404).json({ok:false,error:'This GFT.TV channel is not available.'});let entitled=config.access_tier==='free';if(!entitled){const user=await viewer(req);entitled=await access(user?.viewer_id,config.subscription_plan_code);}if(!entitled)return res.status(402).json({ok:false,subscriptionRequired:true,channel:config.display_name,planCode:config.subscription_plan_code,message:'This channel requires an active GFT.TV subscription.'});const rows=await query(`SELECT publication_id,title,description,publication_class_label,language,tv_face_label,credits,profile_snapshot,published_at FROM spotlight_publications WHERE destination='tv' AND tv_face=$1 AND status='approved' ORDER BY published_at DESC LIMIT 100`,[channel]);res.json({ok:true,channel:config,items:rows.rows.map(x=>({...x,mediaUrl:'/api/gft-tv/catalog/'+channel+'/'+x.publication_id+'/media'}))});}catch(e){console.error('TV viewer catalog:',e.code||e.name);res.status(503).json({ok:false,error:'GFT.TV content is temporarily unavailable.'});}});
  app.get('/api/gft-tv/catalog/:channel/:id/media',async(req,res)=>{res.set('Cache-Control','private, no-store');try{await ensure();const channel=clean(req.params.channel,40);const config=(await query(`SELECT enabled,access_tier,subscription_plan_code FROM gft_tv_channel_settings WHERE channel=$1`,[channel])).rows[0];if(!config?.enabled)return res.sendStatus(404);if(config.access_tier!=='free'){const user=await viewer(req);if(!await access(user?.viewer_id,config.subscription_plan_code))return res.status(402).json({ok:false,subscriptionRequired:true,error:'An active subscription is required.'});}const row=(await query(`SELECT media_type,file_name,media_bytes FROM spotlight_publications WHERE publication_id=$1 AND destination='tv' AND tv_face=$2 AND status='approved' AND release_type='free'`,[req.params.id,channel])).rows[0];if(!row)return res.sendStatus(404);res.set({'Content-Type':row.media_type,'Content-Disposition':'inline; filename="'+row.file_name.replace(/[\r\n"\\]/g,'_')+'"','X-Content-Type-Options':'nosniff'});res.send(row.media_bytes);}catch(e){console.error('TV viewer media:',e.code||e.name);res.status(503).json({ok:false,error:'GFT.TV media is temporarily unavailable.'});}});

  app.get('/api/staff-admin/tv/operations/access',async(req,res)=>{res.set('Cache-Control','private, no-store');try{await ensure();if(!await requireTvManager(req,res))return;const [channelsResult,plansResult,requestsResult]=await Promise.all([query(`SELECT c.channel,c.display_name,c.enabled,c.access_tier,c.subscription_plan_code,p.name AS plan_name FROM gft_tv_channel_settings c LEFT JOIN gft_tv_subscription_plans p ON p.plan_code=c.subscription_plan_code ORDER BY c.display_name`),query(`SELECT plan_code,name,description,billing_interval,price_amount,currency,enabled FROM gft_tv_subscription_plans ORDER BY name`),query(`SELECT s.subscription_id,s.status,s.requested_at,s.plan_code,v.name,v.email FROM gft_tv_subscriptions s JOIN gft_tv_viewers v USING(viewer_id) ORDER BY s.requested_at DESC LIMIT 100`)]);res.json({ok:true,channels:channelsResult.rows,plans:plansResult.rows,requests:requestsResult.rows});}catch(e){console.error('TV access admin:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to load subscription operations.'});}});
  app.patch('/api/staff-admin/tv/operations/plans/:code',async(req,res)=>{res.set('Cache-Control','private, no-store');try{await ensure();const who=await requireTvManager(req,res);if(!who)return;const amount=req.body?.priceAmount===''||req.body?.priceAmount==null?null:Number(req.body.priceAmount),currency=clean(req.body?.currency,3).toUpperCase(),enabled=req.body?.enabled===true;if((amount!==null&&(!Number.isFinite(amount)||amount<=0||amount>1000000))||(amount!==null&&!currencies.has(currency))||(enabled&&(amount===null||!currencies.has(currency))))return res.status(400).json({ok:false,error:'An enabled monthly plan requires a positive price and supported currency.'});const r=await query(`UPDATE gft_tv_subscription_plans SET price_amount=$2,currency=$3,enabled=$4,updated_by=$5,updated_at=NOW() WHERE plan_code=$1 RETURNING plan_code,name,price_amount,currency,enabled`,[req.params.code,amount,currency||null,enabled,who.id]);if(!r.rowCount)return res.sendStatus(404);res.json({ok:true,plan:r.rows[0],paymentConnected:false,message:'Plan settings saved. Checkout remains unavailable until a real payment provider is connected.'});}catch(e){console.error('TV plan update:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to save the plan.'});}});
  app.patch('/api/staff-admin/tv/operations/channels/:channel/access',async(req,res)=>{res.set('Cache-Control','private, no-store');try{await ensure();const who=await requireTvManager(req,res);if(!who)return;const tier=req.body?.accessTier,code=clean(req.body?.planCode,40)||null;if(!channels[req.params.channel]||!['free','subscription'].includes(tier)||(tier==='subscription'&&code!=='tv_monthly'))return res.status(400).json({ok:false,error:'Choose Free or the configured GFT.TV Monthly plan.'});const r=await query(`UPDATE gft_tv_channel_settings SET access_tier=$2,subscription_plan_code=$3,updated_by=$4,updated_at=NOW() WHERE channel=$1 RETURNING channel,display_name,access_tier,subscription_plan_code`,[req.params.channel,tier,tier==='subscription'?code:null,who.id]);if(!r.rowCount)return res.sendStatus(404);res.json({ok:true,channel:r.rows[0],paymentConnected:false,message:tier==='subscription'?'Channel is now gated by an active subscription. No viewer can unlock it until payment activation is connected.':'Channel is publicly available.'});}catch(e){console.error('TV channel access update:',e.code||e.name);res.status(503).json({ok:false,error:'Unable to update the channel access setting.'});}});

  app.post('/api/gft-tv/viewer/checkout/:id',async(req,res)=>{res.set('Cache-Control','no-store');const user=await requireViewer(req,res);if(!user)return;return res.status(503).json({ok:false,code:'PAYMENT_PROVIDER_NOT_CONNECTED',error:'Online payment is not connected yet. No charge has been made and paid viewing remains locked.'});});
}
