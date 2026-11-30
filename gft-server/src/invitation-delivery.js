// Provider acceptance is not proof of delivery. Never log invitation tokens.
export function createInvitationDelivery({resend, env=process.env, fetchImpl=fetch}) {
  return async ({email,phone,name,role,notes,path}) => {
    const link=new URL(path,'https://guvazafamilytrust.com').href;
    const text=`Hello ${name},\n\nYou are invited as ${role} at Guvaza Family Trust.\n${notes ? 'Assignment: '+notes+'\n' : ''}\nAccept this private invitation within 48 hours and create your own password:\n${link}\n\nDo not forward this invitation.`;
    const emailSend=async()=>{
      if(!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL)return {status:'NOT_CONFIGURED'};
      try {
        const result=await resend.emails.send({from:env.RESEND_FROM_EMAIL,to:[email],subject:'Your Guvaza Family Trust Admin invitation',text});
        if(result.error || !result.data?.id)return {status:'FAILED'};
        return {status:'ACCEPTED',providerId:result.data.id};
      }catch{return {status:'FAILED'};}
    };
    const whatsappSend=async()=>{
      if(!phone)return {status:'NOT_REQUESTED'};
      const {TWILIO_ACCOUNT_SID:sid,TWILIO_AUTH_TOKEN:token,TWILIO_WHATSAPP_FROM:from,TWILIO_ADMIN_INVITE_CONTENT_SID:content}=env;
      if(!sid || !token || !from || !content)return {status:'NOT_CONFIGURED'};
      try {
        const body=new URLSearchParams({To:'whatsapp:'+phone,From:from.startsWith('whatsapp:')?from:'whatsapp:'+from,ContentSid:content,
          ContentVariables:JSON.stringify({'1':name.replace(/[\r\n\t]/g,' '),'2':role,'3':link})});
        const response=await fetchImpl('https://api.twilio.com/2010-04-01/Accounts/'+encodeURIComponent(sid)+'/Messages.json',{
          method:'POST',headers:{Authorization:'Basic '+Buffer.from(sid+':'+token).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body,
          signal:AbortSignal.timeout(15000)});
        const result=await response.json();
        if(!response.ok || !result.sid || ['failed','undelivered'].includes(result.status))return {status:'FAILED'};
        return {status:'ACCEPTED',providerId:result.sid};
      }catch{return {status:'FAILED'};}
    };
    const [emailResult,whatsapp]=await Promise.all([emailSend(),whatsappSend()]);
    return {email:emailResult,whatsapp};
  };
}
