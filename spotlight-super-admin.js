(()=>{'use strict';
const $=id=>document.getElementById(id),api='/api/spotlight-control';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(url){const r=await fetch(url,{credentials:'same-origin',cache:'no-store'});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Unable to load Spotlight administration.');return j}
function card(label,value,detail){return '<article class="panel"><div class="eyebrow">'+esc(label)+'</div><h2 style="font-size:30px;margin:8px 0">'+Number(value||0).toLocaleString()+'</h2><p class="sub">'+esc(detail)+'</p></article>'}
function linkCard(title,description,url,label='Open workspace'){return '<article class="panel workspace-link-card"><h3>'+esc(title)+'</h3><p class="sub">'+esc(description)+'</p><a class="btn primary" href="'+esc(url)+'">'+esc(label)+' →</a></article>'}
const officeApi='/api/staff-admin/spotlight';
const finalPublishingApi='/api/spotlight/final-publishing';
async function officePost(path,body){const r=await fetch(officeApi+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Unable to complete the Author Workroom appointment action.');return j}
function officeNotice(message,error=false){const el=$('authorOfficeStatus');if(!el)return;el.hidden=false;el.textContent=message;el.dataset.error=error?'true':'false'}
async function loadAuthorOfficeInvitations(){
 const box=$('authorOfficeRecords');if(!box)return;
 try{
  const data=await request(officeApi+'/office-invitations');const rows=data.invitations||[];
  const names={editorial:'Editorial Office',language:'Language & Proofreading Office',research:'Research & Verification Office',design:'Design & Production Office',publishing_qa:'Publishing & Quality Assurance Office'};
  box.innerHTML=rows.length?rows.map(x=>{
   const delivery=x.invitation_delivery||{},email=delivery.email?.status||'NOT SENT',whatsapp=delivery.whatsapp?.status||'NOT SENT';
   const pending=x.status==='PENDING'&&!x.activated_at,active=x.status==='ACTIVE';
   return '<article class="panel"><div class="eyebrow">'+esc(names[x.office_key]||x.office_name)+' · '+esc(x.status)+'</div><h3>'+esc(x.name)+'</h3><p class="sub">'+esc(x.role_title)+' · '+esc(x.email)+'</p><p class="sub">Assigned work: '+esc(x.assigned_work||'Not specified')+'</p><p class="sub">Email delivery: '+esc(email)+' · WhatsApp delivery: '+esc(whatsapp)+'</p><p class="sub">Invitation expiry: '+(x.invite_expires?esc(new Date(x.invite_expires).toLocaleString()):'—')+'</p>'+(pending?'<button class="btn" data-office-action="revoke" data-id="'+esc(x.id)+'">Revoke invitation</button>':active?'<button class="btn" data-office-action="suspend" data-id="'+esc(x.id)+'">Suspend appointment</button>':x.status==='SUSPENDED'?'<button class="btn" data-office-action="activate" data-id="'+esc(x.id)+'">Reactivate appointment</button>':'<span class="sub">Appointment record</span>')+'</article>';
  }).join(''):'<article class="panel"><p class="sub">No Author Workroom professional invitations have been issued yet.</p></article>';
 }catch(e){box.innerHTML='<article class="panel"><p class="sub">'+esc(e.message)+'</p></article>'}
}
document.querySelectorAll('#authorOfficeGrid form[data-office]').forEach(form=>form.addEventListener('submit',async event=>{
 event.preventDefault();const button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{
  const values=Object.fromEntries(new FormData(form));
  const result=await officePost('/office-invitations',{officeKey:form.dataset.office,roleTitle:values.roleTitle,name:values.name,email:values.email,phone:values.phone,assignedWork:values.assignedWork,notes:values.notes});
  const inviteUrl=new URL(result.path,location.origin).href;
  const delivery=result.delivery||{};
  officeNotice('Invitation created for '+values.name+'. Email: '+(delivery.email?.status||'not confirmed')+'; WhatsApp: '+(delivery.whatsapp?.status||'not confirmed')+'. Private invitation link: '+inviteUrl);
  form.reset();await loadAuthorOfficeInvitations();
 }catch(e){officeNotice(e.message,true)}finally{button.disabled=false}
}));
$('authorOfficeRecords')?.addEventListener('click',async event=>{
 const button=event.target.closest('[data-office-action]');if(!button)return;button.disabled=true;
 try{
  const action=button.dataset.officeAction,id=button.dataset.id;
  if(action==='revoke')await officePost('/office-invitations/'+encodeURIComponent(id)+'/revoke',{});
  else await officePost('/office-invitations/'+encodeURIComponent(id)+'/status',{active:action==='activate'});
  officeNotice(action==='revoke'?'Pending invitation revoked.':action==='activate'?'Professional appointment reactivated.':'Professional appointment suspended.');
  await loadAuthorOfficeInvitations();
 }catch(e){officeNotice(e.message,true);button.disabled=false}
});
async function load(){const status=$('status');try{
 const me=await request(api+'/me');if(me.actor.role!=='SPOTLIGHT_SUPER_ADMIN')throw Error('Spotlight Super Admin access is required.');
 const [team,audit,opsResult]=await Promise.allSettled([request(api+'/team'),request(api+'/audit'),request('/api/staff-admin/spotlight/dashboard')]);
 if(team.status!=='fulfilled')throw team.reason;
 const members=team.value.members||[],events=audit.status==='fulfilled'?(audit.value.events||[]):[];
 const active=members.filter(x=>x.status==='ACTIVE').length+1,pending=members.filter(x=>x.status==='PENDING').length,suspended=members.filter(x=>x.status==='SUSPENDED').length;
 // The GFT-appointed Spotlight Super Admin is the first member of the Spotlight team.
 $('stats').innerHTML=card('SPOTLIGHT STAFF',members.length+1,'Including the Spotlight Super Admin')+card('ACTIVE TEAM',active,'Including the active Spotlight Super Admin')+card('PENDING INVITATIONS',pending,'Awaiting invitation acceptance')+card('SUSPENDED',suspended,'Access disabled by Spotlight Super Admin');
 const metrics=[['publishedCreatorProfiles','Published creator profiles'],['publicationsAwaitingReview','Publications awaiting review'],['approvedPublications','Approved publications'],['activeCollaborations','Active collaborations'],['activeMarketplaceListings','Active Marketplace listings'],['marketingCampaigns','Marketing campaigns'],['approvedDistributions','Approved channel placements'],['recordedChannelEvents','Recorded channel events']];
 const ops=opsResult.status==='fulfilled'?opsResult.value:null;
 $('operations').innerHTML=ops?metrics.map(([k,label])=>card(label,ops.metrics?.[k]||0,'Current recorded operational total')).join(''):'<article class="panel"><h3>Operational metrics temporarily unavailable</h3><p class="sub">'+esc(opsResult.reason?.message||'The creator services could not be reached. Staff governance remains available.')+'</p></article>';
 $('quicklinks').innerHTML='<a class="btn" href="/spotlight-people.html">People & Access</a><a class="btn" href="/spotlight-communications.html">Office Communications</a><a class="btn" href="/spotlight-staff-login.html" target="_blank" rel="noopener">Preview staff sign-in</a>';
 $('workspaceLinks').innerHTML=
 linkCard('Creator Workrooms','Open the main Spotlight Studio creator environment.','https://gft-spotlight-studio.onrender.com/','Open Spotlight Studio')+
 linkCard('Publishing Review','Review and process creator publication submissions.','/spotlight-publishing-review.html')+
 linkCard('Marketing Review','Manage Spotlight marketing review activity.','/spotlight-marketing-review.html')+
 linkCard('Publishing Hub','Open the dedicated Spotlight publishing workspace.','/spotlight-publishing-hub.html')+
 linkCard('Book Workflow Manual','Review the established author and publishing workflow.','/spotlight-book-workflow-manual.html')+
 linkCard('Spotlight People & Access','Invite and govern independent Spotlight staff.','/spotlight-people.html')+
 linkCard('Office Communications','Review questions, suggestions, replies and escalations.','/spotlight-communications.html');
 $('auditRows').innerHTML=events.length?events.slice(0,8).map(e=>'<article class="panel"><div class="eyebrow">'+esc(String(e.action||'Activity').replaceAll('_',' '))+'</div><p class="sub">'+esc(e.actor_email||'Spotlight user')+' · '+esc(e.target_id||'Department action')+'</p><small>'+new Date(e.created_at).toLocaleString()+' · '+esc(JSON.stringify(e.details||{}))+'</small></article>').join(''):'<article class="panel"><p class="sub">No Spotlight governance events have been recorded yet.</p></article>';
 status.hidden=false;status.textContent='Authenticated · '+me.actor.name+' · '+me.actor.email+' · Independent Spotlight administration. '+(ops?'Operational metrics refreshed.':'Some operational metrics are unavailable; independent staff governance is online.');
 }catch(e){if(status){status.hidden=false;status.textContent=e.message+' Please sign in through the GFT-issued Spotlight Super Admin route.'}}}

function finalPublishingCard(x){
 const status=String(x.status||'PENDING'),mine=String(x.super_admin_decision||'');
 const canDecide=['PENDING','ON_HOLD','RETURNED','REJECTED'].includes(status)&&(!mine||mine==='HOLD');
 const publishControl=status==='AUTHORISED'?'<button class="btn primary" data-final-publish="'+esc(x.request_id)+'">Publish to originating destination</button>':'';
 const controls=canDecide?'<div class="actions"><button class="btn primary" data-final-decision="AUTHORISE" data-id="'+esc(x.request_id)+'">Authorise</button><button class="btn" data-final-decision="RETURN" data-id="'+esc(x.request_id)+'">Return</button><button class="btn" data-final-decision="HOLD" data-id="'+esc(x.request_id)+'">Place on hold</button><button class="btn danger" data-final-decision="REJECT" data-id="'+esc(x.request_id)+'">Reject</button></div>':'<p class="sub">Your decision: '+esc(mine||'Awaiting your review')+'</p>';
 return '<article class="panel"><div class="eyebrow">'+esc(x.office_name)+' · '+esc(x.originating_workroom)+'</div><h3>'+esc(x.title||'Untitled submission')+'</h3><p class="sub">Submitted by '+esc(x.submitted_by_name)+' · '+esc(x.submitted_by_email)+' · '+(x.submitted_at?new Date(x.submitted_at).toLocaleString():'')+'</p><p><strong>Overall status:</strong> '+esc(status)+'</p><p class="sub">Founder: '+esc(x.founder_decision||'AWAITING')+' · Spotlight Super Admin: '+esc(x.super_admin_decision||'AWAITING')+'</p><p class="sub">Package: '+esc(x.file_name||'')+' · '+esc(x.publication_class_label||x.project_type||'')+'</p><a class="btn" href="'+finalPublishingApi+'/media/'+encodeURIComponent(x.publication_id)+'" target="_blank" rel="noopener">Review submitted package</a>'+publishControl+controls+'<p class="sub" data-final-message></p></article>';
}
async function loadFinalPublishing(){
 const box=$('finalPublishingRows'),status=$('finalPublishingStatus');if(!box)return;
 try{const d=await request(finalPublishingApi+'/authorisations');box.innerHTML=(d.items||[]).length?d.items.map(finalPublishingCard).join(''):'<article class="panel"><p class="sub">No final publishing submissions have been received.</p></article>';status.textContent=(d.items||[]).length+' submission(s) across the three publishing points.';}
 catch(e){status.textContent=e.message;box.innerHTML='';}
}
$('finalPublishingRows')?.addEventListener('click',async event=>{
 const publishButton=event.target.closest('[data-final-publish]');
 if(publishButton){
  if(!confirm('Publish this approved package to its originating workroom destination?'))return;
  publishButton.disabled=true;
  try{const r=await fetch(finalPublishingApi+'/authorisations/'+encodeURIComponent(publishButton.dataset.finalPublish)+'/publish',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:'{}'});const d=await r.json().catch(()=>({}));if(!r.ok||!d.ok)throw Error(d.error||'Publishing could not be completed.');await loadFinalPublishing();}
  catch(e){const p=publishButton.closest('.panel')?.querySelector('[data-final-message]');if(p)p.textContent=e.message;publishButton.disabled=false;}
  return;
 }
 const button=event.target.closest('[data-final-decision]');if(!button)return;
 const card=button.closest('.panel'),decision=button.dataset.finalDecision;
 const note=decision==='AUTHORISE'?'Reviewed and authorised by Spotlight Super Admin.':prompt('Enter the reason for this decision (minimum 8 characters):');
 if(note===null)return;if(decision!=='AUTHORISE'&&String(note).trim().length<8){alert('A reason of at least 8 characters is required.');return;}
 button.disabled=true;
 try{const r=await fetch(finalPublishingApi+'/authorisations/'+encodeURIComponent(button.dataset.id)+'/decision',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision,note})});const d=await r.json().catch(()=>({}));if(!r.ok||!d.ok)throw Error(d.error||'Decision could not be saved.');card.querySelector('[data-final-message]').textContent=d.message;await loadFinalPublishing();}
 catch(e){card.querySelector('[data-final-message]').textContent=e.message;button.disabled=false;}
});
$('refreshFinalPublishing')?.addEventListener('click',loadFinalPublishing);

function activateSuperAdminTab(name){
 document.querySelectorAll('main .tab').forEach(section=>{const active=section.id===name;section.classList.toggle('active',active);section.hidden=!active;});
 document.querySelectorAll('[data-tab]').forEach(control=>control.classList.toggle('active',control.dataset.tab===name));
 if(name==='workroom-invitations')showWorkroomLanding();if(name==='publishing-authorisations')loadFinalPublishing();
}
const workroomInfo={
 author:{number:'WORKROOM 01',title:'Authors’ Workroom',description:'Official professional appointments for author projects.'},
 artist:{number:'WORKROOM 02',title:'Artists’ Workroom',description:'Official professional appointments for visual and performing artist projects.'},
 music:{number:'WORKROOM 03',title:'Music Production Workroom',description:'Official professional appointments for music creation and production projects.'},
 film:{number:'WORKROOM 04',title:'Film Production Workroom',description:'Official professional appointments for film and screen production projects.'}
};
function showWorkroomLanding(){
 $('workroomLanding').hidden=false;$('workroomEnvironment').hidden=true;$('otherWorkroomNotice').hidden=true;
}
function openWorkroom(key){
 const info=workroomInfo[key];if(!info)return;
 $('workroomLanding').hidden=true;
 $('workroomEnvNumber').textContent=info.number;$('workroomEnvTitle').textContent=info.title;$('workroomEnvDescription').textContent=info.description;
 if(key==='author'){
  $('workroomEnvironment').hidden=false;$('otherWorkroomNotice').hidden=true;loadAuthorOfficeInvitations();
 }else{
  $('workroomEnvironment').hidden=true;
  const labels={
   artist:[['Creative Direction & Art Curation','Creative Director, Art Curator, Exhibition Coordinator'],['Visual Production & Studio','Studio Manager, Visual Production Specialist, Creative Technician'],['Performance & Talent','Performance Director, Choreographer, Talent Coordinator'],['Portfolio & Rights','Portfolio Manager, Art Documentation Specialist, Rights & Licensing Coordinator']],
   music:[['Music Direction & A&R','Music Director, A&R Coordinator, Talent & Repertoire Specialist'],['Recording & Engineering','Recording Engineer, Mixing Engineer, Mastering Engineer'],['Composition & Arrangement','Composer, Songwriter, Arranger, Music Programmer'],['Release & Rights','Music Release Coordinator, Music Rights Administrator, Distribution Coordinator']],
   film:[['Film Direction & Development','Film Director, Script Development Editor, Story Consultant'],['Production Management','Producer, Production Manager, Production Coordinator'],['Camera, Sound & Post-production','Director of Photography, Sound Engineer, Editor, Colourist'],['Casting, Locations & Rights','Casting Coordinator, Location Manager, Film Rights Coordinator']]
  }[key];
  $('otherWorkroomNotice').hidden=false;
  $('otherWorkroomNotice').innerHTML='<div class="eyebrow">'+esc(info.number)+' · PROFESSIONAL APPOINTMENTS</div><h2>'+esc(info.title)+'</h2><p class="sub">This workroom has its own proposed professional-office structure. The invitation cards below establish its environment; appointment creation, acceptance and individual access will be connected after the role definitions and secure backend registry are implemented.</p><div class="grid">'+labels.map(([title,roles])=>'<article class="panel"><div class="eyebrow">PROFESSIONAL OFFICE</div><h3>'+esc(title)+'</h3><p class="sub">'+esc(roles)+'</p><span class="note">Invitation workflow connection pending</span></article>').join('')+'</div>';
 }
}
document.querySelectorAll('[data-workroom-open]').forEach(button=>button.addEventListener('click',()=>openWorkroom(button.dataset.workroomOpen)));
document.querySelectorAll('[data-workroom-back]').forEach(button=>button.addEventListener('click',showWorkroomLanding));
document.querySelectorAll('[data-tab]').forEach(control=>control.addEventListener('click',()=>{
 const name=control.dataset.tab;if(!name)return;activateSuperAdminTab(name);
}));
const button=$('signout');if(button)button.addEventListener('click',async()=>{button.disabled=true;try{const r=await fetch('/api/staff-admin/spotlight/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw new Error('Sign-out could not be confirmed.');location.replace('/staff-admin.html?department=spotlight&signedout=1')}catch(e){const s=$('status');if(s){s.hidden=false;s.textContent=e.message}button.disabled=false}});
load();
})();