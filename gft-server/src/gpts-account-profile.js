import {z} from 'zod';
import rateLimit from 'express-rate-limit';
export function installGptsAccountProfile(app,{engine,query,getCustomer}){
 const limited=rateLimit({windowMs:60000,limit:90,standardHeaders:true,legacyHeaders:false});
 const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s);
 function route(path,handler){app.get('/api/gpts-payments/customer/account'+path,limited,async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  try{
   const customer=await getCustomer(req);if(!customer)return res.status(401).json({ok:false,error:'Sign in to your GPTS account.'});
   await engine.ensure();await handler(req,res,customer);
  }catch(error){if(error instanceof z.ZodError)return res.status(400).json({ok:false,error:'Check your statement dates.'});console.error('GPTS account profile unavailable:',error.code||error.name);res.status(503).json({ok:false,error:'Account records are temporarily unavailable. Please retry.'});}
 });}
 route('',async(_req,res,customer)=>{
  const holds=(await query('SELECT frozen FROM gpts_customer_holds WHERE customer_id=$1',[customer.customer_id])).rows[0];
  const balances=(await query(`SELECT a.currency,
   (-COALESCE(SUM(l.signed_minor) FILTER(WHERE a.account_id LIKE 'AVAILABLE:%'),0))::text AS available_minor,
   (-COALESCE(SUM(l.signed_minor) FILTER(WHERE a.account_id LIKE 'RESERVED:%'),0))::text AS reserved_minor
   FROM gpts_money_accounts a JOIN gpts_money_lines l USING(account_id,currency)
   WHERE a.customer_id=$1 AND a.kind='LIABILITY' GROUP BY a.currency ORDER BY a.currency`,[customer.customer_id])).rows;
  const receipts=(await query(`SELECT r.receipt_id,r.transfer_id,r.summary,r.created_at
   FROM gpts_payment_receipts r JOIN gpts_payment_transfers t USING(transfer_id)
   WHERE t.customer_id=$1 ORDER BY r.created_at DESC,r.receipt_id DESC LIMIT 20`,[customer.customer_id])).rows;
  const verifiedDocument=(await query(`SELECT case_id,identity_enc FROM gpts_verifications
   WHERE customer_id=$1 AND status='VERIFIED' ORDER BY created_at DESC LIMIT 1`,[customer.customer_id])).rows[0];
  let cardStatus='AWAITING_ISSUER',cardFreezeReason=null,verifiedDocumentType=null,documentExpiry=null;
  if(verifiedDocument){
   try{
    const identity=engine.vault.open(verifiedDocument.identity_enc,'identity:'+verifiedDocument.case_id);
    verifiedDocumentType=identity.identityType||null;documentExpiry=identity.documentExpiry||null;
    if(['PASSPORT','DRIVERS_LICENSE'].includes(verifiedDocumentType)){
     const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Harare'}).format(new Date());
     const expiryTime=documentExpiry?Date.parse(documentExpiry):NaN;
     const expiryValid=Number.isFinite(expiryTime)&&new Date(expiryTime).toISOString().slice(0,10)===documentExpiry;
     if(!expiryValid){cardStatus='FROZEN_DOCUMENT_EXPIRY_REQUIRED';cardFreezeReason='A valid expiry date is missing from the verified identity document. Upload a current document and complete review.';}
     else if(documentExpiry<=today){cardStatus='FROZEN_DOCUMENT_EXPIRED';cardFreezeReason='The verified identity document has reached its expiry date. Upload a current document and complete review to restore card services.';}
    }
   }catch{
    cardStatus='FROZEN_DOCUMENT_REVIEW_REQUIRED';cardFreezeReason='The latest identity record could not be validated. Submit current documents for review before card services can resume.';
   }
  }
  res.json({ok:true,account:{number:customer.account_number,numberType:'GPTS_INTERNAL_REFERENCE',customerName:customer.full_name,country:customer.country,
   status:holds?.frozen?'RESTRICTED':customer.financial_verification==='VERIFIED'?'IDENTITY_VERIFIED':'VERIFICATION_PENDING',verification:customer.financial_verification,
   bankDetails:null,canReceiveExternalDeposits:false},balances,receipts,
   card:{design:'GRAPHITE_CIRCUIT',status:cardStatus,issued:false,network:null,lastFour:null,expiry:null,canIssue:false,canUse:false,frozen:cardStatus.startsWith('FROZEN_'),freezeReason:cardFreezeReason,verifiedDocumentType,documentExpiry},
   balanceScope:'Recorded transfer funds only. This is not a bank deposit account or an issued card balance.'});
 });
 route('/statement',async(req,res,customer)=>{
  const input=z.object({from:date.optional(),to:date.optional()}).strict().parse(req.query);
  if(input.from&&input.to&&input.from>input.to)return res.status(400).json({ok:false,error:'The start date must not be after the end date.'});
  const result=await query(`SELECT j.journal_id,j.transfer_id,j.kind,j.created_at,l.currency,
   CASE WHEN a.account_id LIKE 'AVAILABLE:%' THEN 'AVAILABLE' WHEN a.account_id LIKE 'RESERVED:%' THEN 'RESERVED' ELSE 'OTHER' END AS balance_bucket,
   (-l.signed_minor)::text AS customer_movement_minor
   FROM gpts_money_journals j JOIN gpts_money_lines l USING(journal_id) JOIN gpts_money_accounts a USING(account_id,currency)
   WHERE a.customer_id=$1 AND a.kind='LIABILITY' AND ($2::date IS NULL OR j.created_at >= $2::date)
    AND ($3::date IS NULL OR j.created_at < $3::date+INTERVAL '1 day')
   ORDER BY j.created_at DESC,j.journal_id,a.account_id LIMIT 1001`,[customer.customer_id,input.from||null,input.to||null]);
  res.json({ok:true,accountNumber:customer.account_number,rows:result.rows.slice(0,1000),truncated:result.rows.length>1000});
 });
}
