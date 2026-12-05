import {createHash} from 'node:crypto';
// Keep provider errors useful without storing messages that may contain contacts or invitation tokens.
export function invitationDeliveryReason(error,channel='email'){
 const name=String(error?.name||'').toLowerCase(),message=String(error?.message||'').toLowerCase(),code=Number(error?.code),status=Number(error?.statusCode||error?.status);
 if(message.includes('only send testing emails'))return 'SENDER_TEST_MODE';
 if(message.includes('domain')&&message.includes('not verified'))return 'SENDER_DOMAIN_UNVERIFIED';
 if(/invalid.*api.?key|api.?key.*invalid|api.?key.*not active|suspended|restricted_api_key/.test(name+' '+message)||status===401||code===20003)return 'PROVIDER_CREDENTIALS';
 if(/quota|daily.*limit|monthly.*limit/.test(message))return 'PROVIDER_QUOTA';
 if(status===429||name.includes('rate_limit'))return 'PROVIDER_RATE_LIMIT';
 if(channel==='whatsapp'){
  if([21608,63015].includes(code))return 'WHATSAPP_RECIPIENT_NOT_ENABLED';
  if([63016,63027,63028,63032].includes(code))return 'WHATSAPP_TEMPLATE';
  if([21211,21614,63003].includes(code))return 'RECIPIENT_INVALID';
 }
 if(/invalid.*(email|recipient)|email.*invalid/.test(message))return 'RECIPIENT_INVALID';
 return 'PROVIDER_REJECTED';
}
export function createInvitationDelivery({resend,env=process.env,fetchImpl=fetch,timeoutMs=15000}){
 const value=key=>String(env[key]||'').trim();
 const readiness=()=>({email:{configured:Boolean(value('RESEND_API_KEY')&&value('RESEND_FROM_EMAIL')),reason:!value('RESEND_API_KEY')||!value('RESEND_FROM_EMAIL')?'EMAIL_CONFIGURATION':/@resend\.dev(?:>|$)/i.test(value('RESEND_FROM_EMAIL'))?'SENDER_TEST_MODE':null},whatsapp:{configured:['TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_WHATSAPP_FROM','TWILIO_ADMIN_INVITE_CONTENT_SID'].every(k=>value(k)),reason:['TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_WHATSAPP_FROM','TWILIO_ADMIN_INVITE_CONTENT_SID'].every(k=>value(k))?null:'WHATSAPP_CONFIGURATION'}});
 const deliver=async({email,phone,name,role,notes,path})=>{
  const attemptedAt=new Date().toISOString(),link=new URL(path,'https://guvazafamilytrust.com').href;
  const text=`Hello ${name},\n\nYou are invited as ${role} at Guvaza Family Trust.\n${notes?'Assignment: '+notes+'\n':''}\nAccept this private invitation within 48 hours and create your own password:\n${link}\n\nDo not forward this invitation.`;
  const config=readiness();
  const emailSend=async()=>{
   if(!config.email.configured)return {status:'NOT_CONFIGURED',reason:'EMAIL_CONFIGURATION'};
   if(config.email.reason)return {status:'FAILED',reason:config.email.reason};
   let timer;
   try{
    const idempotencyKey='gft-invite-'+createHash('sha256').update(email.toLowerCase()+'\n'+link).digest('hex');
    const result=await Promise.race([Promise.resolve().then(()=>resend.emails.send({from:value('RESEND_FROM_EMAIL'),to:[email],subject:'Your Guvaza Family Trust office invitation',text},{idempotencyKey})),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(new Error('Delivery response timed out'),{name:'TimeoutError'})),timeoutMs);})]);
    if(result?.error)return {status:'FAILED',reason:invitationDeliveryReason(result.error)};
    if(!result?.data?.id)return {status:'UNCONFIRMED',reason:'PROVIDER_RESPONSE_UNKNOWN'};
    return {status:'ACCEPTED',providerId:result.data.id};
   }catch(error){return {status:'UNCONFIRMED',reason:error?.name==='TimeoutError'?'PROVIDER_TIMEOUT':'PROVIDER_RESPONSE_UNKNOWN'};}finally{clearTimeout(timer);}
  };
  const whatsappSend=async()=>{
   if(!phone)return {status:'NOT_REQUESTED'};
   if(!config.whatsapp.configured)return {status:'NOT_CONFIGURED',reason:'WHATSAPP_CONFIGURATION'};
   try{
    const from=value('TWILIO_WHATSAPP_FROM'),body=new URLSearchParams({To:'whatsapp:'+phone,From:from.startsWith('whatsapp:')?from:'whatsapp:'+from,ContentSid:value('TWILIO_ADMIN_INVITE_CONTENT_SID'),ContentVariables:JSON.stringify({'1':name.replace(/[\r\n\t]/g,' '),'2':role,'3':link})});
    const response=await fetchImpl('https://api.twilio.com/2010-04-01/Accounts/'+encodeURIComponent(value('TWILIO_ACCOUNT_SID'))+'/Messages.json',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(value('TWILIO_ACCOUNT_SID')+':'+value('TWILIO_AUTH_TOKEN')).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(timeoutMs)});
    const result=await response.json();
    if(!response.ok||['failed','undelivered'].includes(result.status))return {status:'FAILED',reason:invitationDeliveryReason({...result,status:response.status},'whatsapp')};
    if(!result.sid)return {status:'UNCONFIRMED',reason:'PROVIDER_RESPONSE_UNKNOWN'};
    return {status:'ACCEPTED',providerId:result.sid};
   }catch(error){return {status:'UNCONFIRMED',reason:['TimeoutError','AbortError'].includes(error?.name)?'PROVIDER_TIMEOUT':'PROVIDER_RESPONSE_UNKNOWN'};}
  };
  const [mail,whatsapp]=await Promise.all([emailSend(),whatsappSend()]);
  return {attemptedAt,email:mail,whatsapp};
 };
 deliver.readiness=readiness;return deliver;
}
