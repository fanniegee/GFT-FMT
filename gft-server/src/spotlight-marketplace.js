import { randomUUID, createHash } from 'node:crypto';

const departments = new Set(['author', 'artist', 'music', 'film']);
const listingStatuses = new Set(['active', 'paused']);
const currencies = new Set(['ZAR', 'USD', 'GBP', 'EUR', 'BWP', 'ZWL']);
const clean = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';

export function installSpotlightMarketplace(app, { query, withTransaction, ensureProfiles }) {
  let ready;
  const ensure = () => ready ??= withTransaction(async client => {
    await ensureProfiles();
    await client.query(`
      CREATE TABLE IF NOT EXISTS spotlight_marketplace_listings (
        listing_id UUID PRIMARY KEY,
        owner_system_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        department TEXT NOT NULL CHECK (department IN ('author','artist','music','film')),
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        pricing_model TEXT NOT NULL CHECK (pricing_model IN ('fixed','hourly','quote')),
        price_amount NUMERIC(12,2),
        currency CHAR(3) NOT NULL DEFAULT 'ZAR',
        delivery_days INTEGER,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK ((pricing_model = 'quote' AND price_amount IS NULL) OR (pricing_model <> 'quote' AND price_amount > 0))
      );
      CREATE INDEX IF NOT EXISTS spotlight_marketplace_listings_browse_idx
        ON spotlight_marketplace_listings (department, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS spotlight_marketplace_listings_owner_idx
        ON spotlight_marketplace_listings (owner_system_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS spotlight_marketplace_enquiries (
        enquiry_id UUID PRIMARY KEY,
        listing_id UUID NOT NULL REFERENCES spotlight_marketplace_listings(listing_id),
        buyer_system_id TEXT NOT NULL,
        seller_system_id TEXT NOT NULL,
        buyer_profile_id TEXT NOT NULL,
        buyer_name TEXT NOT NULL,
        seller_name TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','quoted','accepted','declined','closed')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK (buyer_system_id <> seller_system_id)
      );
      CREATE INDEX IF NOT EXISTS spotlight_marketplace_enquiries_parties_idx
        ON spotlight_marketplace_enquiries (buyer_system_id, seller_system_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS spotlight_marketplace_quotes (
        quote_id UUID PRIMARY KEY,
        enquiry_id UUID NOT NULL REFERENCES spotlight_marketplace_enquiries(enquiry_id),
        seller_system_id TEXT NOT NULL,
        buyer_system_id TEXT NOT NULL,
        amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
        currency CHAR(3) NOT NULL,
        scope TEXT NOT NULL,
        valid_until DATE,
        status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','declined','withdrawn')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS spotlight_marketplace_quotes_enquiry_idx
        ON spotlight_marketplace_quotes (enquiry_id, created_at DESC);
    `);
  }).catch(error => { ready = undefined; throw error; });

  async function identity(req) {
    const auth = String(req.get('authorization') || '');
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(bearer)) return null;
    const result = await query(`
      SELECT owner_system_id, department FROM spotlight_studio_api_tokens
      WHERE token_hash = $1 AND expires_at > NOW() LIMIT 1
    `, [createHash('sha256').update(bearer).digest('base64url')]);
    const user = result.rows[0];
    return user && departments.has(user.department) ? user : null;
  }

  function endpoint(handler) {
    return async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      try {
        const user = await identity(req);
        if (!user) return res.status(401).json({ ok: false, error: 'Open Marketplace from your signed-in Spotlight Workroom.' });
        await ensure();
        return await handler(req, res, user);
      } catch (error) {
        console.error('Spotlight Marketplace:', error.code || error.name);
        return res.status(500).json({ ok: false, error: 'Marketplace could not complete that request.' });
      }
    };
  }

  app.get('/api/spotlight/marketplace/listings', endpoint(async (req, res, user) => {
    const rows = await query(`
      SELECT l.listing_id,l.profile_id,l.department,l.title,l.description,l.category,l.pricing_model,
             l.price_amount,l.currency,l.delivery_days,l.status,l.created_at,p.display_name AS creator_name,
             (l.owner_system_id = $1) AS is_mine
      FROM spotlight_marketplace_listings l
      JOIN spotlight_profiles p ON p.profile_id=l.profile_id
      WHERE l.department=$2 AND (l.status='active' OR l.owner_system_id=$1)
      ORDER BY (l.owner_system_id=$1) DESC,l.created_at DESC LIMIT 150
    `, [user.owner_system_id, user.department]);
    res.json({ ok: true, items: rows.rows });
  }));

  app.post('/api/spotlight/marketplace/listings', endpoint(async (req, res, user) => {
    const profileId=clean(req.body?.profileId,100), title=clean(req.body?.title,120);
    const description=clean(req.body?.description,2000), category=clean(req.body?.category,60);
    const pricingModel=req.body?.pricingModel, currency=clean(req.body?.currency,3).toUpperCase();
    const price=req.body?.priceAmount === '' || req.body?.priceAmount == null ? null : Number(req.body.priceAmount);
    const delivery=req.body?.deliveryDays === '' || req.body?.deliveryDays == null ? null : Number(req.body.deliveryDays);
    if(!profileId||!title||!description||!category||!['fixed','hourly','quote'].includes(pricingModel)||
       !currencies.has(currency)|| (pricingModel!=='quote'&&(!Number.isFinite(price)||price<=0))||
       (delivery!==null&&(!Number.isInteger(delivery)||delivery<1||delivery>365))) {
      return res.status(400).json({ok:false,error:'Complete the listing details and provide valid pricing and delivery information.'});
    }
    const profile=await query(`SELECT profile_id FROM spotlight_profiles WHERE profile_id=$1 AND owner_system_id=$2 AND department=$3 AND status IN ('draft','published')`,
      [profileId,user.owner_system_id,user.department]);
    if(!profile.rowCount)return res.status(403).json({ok:false,error:'Choose a saved profile that belongs to you in this workroom.'});
    const saved=await query(`
      INSERT INTO spotlight_marketplace_listings
      (listing_id,owner_system_id,profile_id,department,title,description,category,pricing_model,price_amount,currency,delivery_days)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING listing_id,status
    `,[randomUUID(),user.owner_system_id,profileId,user.department,title,description,category,pricingModel,price,currency,delivery]);
    res.status(201).json({ok:true,...saved.rows[0]});
  }));

  app.patch('/api/spotlight/marketplace/listings/:id', endpoint(async (req,res,user)=>{
    const status=req.body?.status;
    if(!listingStatuses.has(status))return res.status(400).json({ok:false,error:'Choose active or paused.'});
    const result=await query(`UPDATE spotlight_marketplace_listings SET status=$3,updated_at=NOW()
      WHERE listing_id=$1 AND owner_system_id=$2 AND department=$4 RETURNING listing_id,status`,
      [req.params.id,user.owner_system_id,status,user.department]);
    if(!result.rowCount)return res.status(404).json({ok:false,error:'Your listing could not be found.'});
    res.json({ok:true,...result.rows[0]});
  }));

  app.get('/api/spotlight/marketplace/enquiries', endpoint(async(req,res,user)=>{
    const rows=await query(`
      SELECT e.enquiry_id,e.listing_id,e.buyer_system_id,e.seller_system_id,e.buyer_profile_id,
        e.buyer_name,e.seller_name,e.message,e.status,e.created_at,l.title AS listing_title,
        e.buyer_system_id=$1 AS is_buyer,
        COALESCE((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC) FROM (
          SELECT quote_id,amount,currency,scope,valid_until,status,created_at
          FROM spotlight_marketplace_quotes WHERE enquiry_id=e.enquiry_id
        ) q),'[]'::jsonb) AS quotes
      FROM spotlight_marketplace_enquiries e JOIN spotlight_marketplace_listings l ON l.listing_id=e.listing_id
      WHERE $1 IN (e.buyer_system_id,e.seller_system_id) AND l.department=$2
      ORDER BY e.updated_at DESC LIMIT 100
    `,[user.owner_system_id,user.department]);
    res.json({ok:true,items:rows.rows});
  }));

  app.post('/api/spotlight/marketplace/enquiries', endpoint(async(req,res,user)=>{
    const listingId=clean(req.body?.listingId,40), buyerProfileId=clean(req.body?.buyerProfileId,100);
    const message=clean(req.body?.message,2000);
    if(!listingId||!buyerProfileId||!message)return res.status(400).json({ok:false,error:'Choose your profile and explain what you need.'});
    const result=await query(`
      INSERT INTO spotlight_marketplace_enquiries
      (enquiry_id,listing_id,buyer_system_id,seller_system_id,buyer_profile_id,buyer_name,seller_name,message)
      SELECT $1,l.listing_id,$2,l.owner_system_id,$3,b.display_name,s.display_name,$5
      FROM spotlight_marketplace_listings l
      JOIN spotlight_profiles b ON b.profile_id=$3 AND b.owner_system_id=$2 AND b.department=$4
      JOIN spotlight_profiles s ON s.profile_id=l.profile_id
      WHERE l.listing_id=$6 AND l.department=$4 AND l.status='active' AND l.owner_system_id<>$2
      RETURNING enquiry_id,status
    `,[randomUUID(),user.owner_system_id,buyerProfileId,user.department,message,listingId]);
    if(!result.rowCount)return res.status(409).json({ok:false,error:'That listing is unavailable, belongs to you, or your selected profile is not eligible.'});
    res.status(201).json({ok:true,...result.rows[0]});
  }));

  app.post('/api/spotlight/marketplace/enquiries/:id/quotes', endpoint(async(req,res,user)=>{
    const amount=Number(req.body?.amount),currency=clean(req.body?.currency,3).toUpperCase();
    const scope=clean(req.body?.scope,2000),validUntil=clean(req.body?.validUntil,10)||null;
    if(!Number.isFinite(amount)||amount<=0||!currencies.has(currency)||!scope||
      (validUntil&&!/^\d{4}-\d{2}-\d{2}$/.test(validUntil))) {
      return res.status(400).json({ok:false,error:'Enter a valid amount, currency, scope and optional expiry date.'});
    }
    const result=await withTransaction(async client=>{
      const enquiry=await client.query(`SELECT e.enquiry_id,e.buyer_system_id,e.seller_system_id
        FROM spotlight_marketplace_enquiries e JOIN spotlight_marketplace_listings l ON l.listing_id=e.listing_id
        WHERE e.enquiry_id=$1 AND e.seller_system_id=$2 AND e.status IN ('new','quoted') AND l.department=$3 FOR UPDATE`,
        [req.params.id,user.owner_system_id,user.department]);
      if(!enquiry.rowCount)return null;
      const e=enquiry.rows[0];
      const saved=await client.query(`INSERT INTO spotlight_marketplace_quotes
        (quote_id,enquiry_id,seller_system_id,buyer_system_id,amount,currency,scope,valid_until)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING quote_id,status`,
        [randomUUID(),e.enquiry_id,e.seller_system_id,e.buyer_system_id,amount,currency,scope,validUntil]);
      await client.query(`UPDATE spotlight_marketplace_enquiries SET status='quoted',updated_at=NOW() WHERE enquiry_id=$1`,[e.enquiry_id]);
      return saved.rows[0];
    });
    if(!result)return res.status(404).json({ok:false,error:'This enquiry is not available for a quotation.'});
    res.status(201).json({ok:true,...result});
  }));

  app.patch('/api/spotlight/marketplace/quotes/:id', endpoint(async(req,res,user)=>{
    const action=req.body?.action;
    if(!['accepted','declined','withdrawn'].includes(action))return res.status(400).json({ok:false,error:'Choose accept, decline or withdraw.'});
    const result=await withTransaction(async client=>{
      const quote=await client.query(`SELECT q.quote_id,q.enquiry_id,q.seller_system_id,q.buyer_system_id,q.status,q.valid_until
        FROM spotlight_marketplace_quotes q JOIN spotlight_marketplace_enquiries e ON e.enquiry_id=q.enquiry_id
        JOIN spotlight_marketplace_listings l ON l.listing_id=e.listing_id
        WHERE q.quote_id=$1 AND l.department=$2 FOR UPDATE OF q`,[req.params.id,user.department]);
      if(!quote.rowCount)return null;
      const q=quote.rows[0];
      const enquiry=await client.query(`SELECT status FROM spotlight_marketplace_enquiries WHERE enquiry_id=$1 FOR UPDATE`,[q.enquiry_id]);
      if(!enquiry.rowCount)return null;
      const current=enquiry.rows[0].status;
      const allowed=(action==='withdrawn'&&q.seller_system_id===user.owner_system_id&&q.status==='proposed'&&current==='quoted')||
        (action==='accepted'&&q.buyer_system_id===user.owner_system_id&&q.status==='proposed'&&current==='quoted'&&(!q.valid_until||String(q.valid_until)>=new Date().toISOString().slice(0,10)))||
        (action==='declined'&&q.buyer_system_id===user.owner_system_id&&q.status==='proposed'&&current==='quoted');
      if(!allowed)return false;
      await client.query(`UPDATE spotlight_marketplace_quotes SET status=$2,updated_at=NOW() WHERE quote_id=$1`,[q.quote_id,action]);
      if(action==='accepted'){
        await client.query(`UPDATE spotlight_marketplace_quotes SET status='declined',updated_at=NOW()
          WHERE enquiry_id=$1 AND quote_id<>$2 AND status='proposed'`,[q.enquiry_id,q.quote_id]);
        await client.query(`UPDATE spotlight_marketplace_enquiries SET status='accepted',updated_at=NOW() WHERE enquiry_id=$1`,[q.enquiry_id]);
      } else {
        const remaining=await client.query(`SELECT COUNT(*)::int AS count FROM spotlight_marketplace_quotes
          WHERE enquiry_id=$1 AND status='proposed'`,[q.enquiry_id]);
        const nextStatus=remaining.rows[0].count>0?'quoted':(action==='declined'?'declined':'new');
        await client.query(`UPDATE spotlight_marketplace_enquiries SET status=$2,updated_at=NOW() WHERE enquiry_id=$1`,[q.enquiry_id,nextStatus]);
      }
      return true;
    });
    if(result===null)return res.status(404).json({ok:false,error:'Quotation not found.'});
    if(!result)return res.status(403).json({ok:false,error:'You cannot take that action on this quotation.'});
    res.json({ok:true,status:action});
  }));

  return ensure;
}
