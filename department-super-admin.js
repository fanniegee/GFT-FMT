(()=>{
'use strict';
const department=document.body.dataset.department;
const configs={
 spotlight:{name:'Spotlight Studio',stats:[['total','Department staff'],['active','Active staff'],['pendingInvitations','Pending invitations'],['suspended','Suspended accounts']],metrics:[['publishedCreatorProfiles','Published creator profiles'],['publicationsAwaitingReview','Publications awaiting review'],['approvedPublications','Approved publications'],['activeCollaborations','Active collaborations'],['activeMarketplaceListings','Active Marketplace listings'],['marketingCampaigns','Marketing campaigns'],['approvedDistributions','Approved channel placements'],['recordedChannelEvents','Recorded channel events']],links:[['Creator Workrooms','https://gft-spotlight-studio.onrender.com/'],['Publishing Review','/spotlight-publishing-review.html'],['Marketing Review','/spotlight-marketing-review.html'],['Publishing Hub','/spotlight-publishing-hub.html']]},
 library:{name:'Guvaza Library',stats:[['total','Department staff'],['active','Active staff'],['pendingInvitations','Pending invitations'],['suspended','Suspended accounts']],metrics:[['readerAccounts','Reader accounts'],['savedReadingRecords','Saved reading records'],['newsletterSubscribers','Newsletter subscribers'],['publishedWorks','Published works'],['worksAwaitingReview','Works awaiting review']],links:[['Public Library','library.html'],['Publishing Review','/spotlight-publishing-review.html']]},
 tv:{name:'GFT.TV',stats:[['total','Department staff'],['active','Active staff'],['pendingInvitations','Pending invitations'],['suspended','Suspended accounts']],metrics:[['approvedTVPublications','Approved TV publications'],['publicationsAwaitingReview','TV publications awaiting review'],['approvedChannelPlacements','Approved channel placements'],['recordedViewingEvents','Recorded viewing events']],links:[['Open GFT.TV','https://gft-tv.onrender.com/'],['Publishing Review','/spotlight-publishing-review.html'],['Marketing Review','/spotlight-marketing-review.html']]}
};
const cfg=configs[department];if(!cfg){location.replace('staff-admin.html');return;}
const $=id=>document.getElementById(id);
const base='/api/staff-admin/'+department;
let me=null, dashboard=null, members=[];
function escape(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function message(text){$('status').textContent=text;$('status').hidden=!text;}
async function request(path,options={}){
 const response=await fetch(base+path,{credentials:'same-origin',cache:'no-store',...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(result.error||'Request failed ('+response.status+').');
 return result;
}
function card(value,label){return '<article class="stat"><span>'+escape(label)+'</span><strong>'+Number(value||0).toLocaleString()+'</strong><small>Current recorded total</small></article>';}
function renderStats(){
 $('stats').innerHTML=cfg.stats.map(([key,label])=>card(dashboard.team[key],label)).join('');
 $('operations').innerHTML=cfg.metrics.map(([key,label])=>card(dashboard.metrics[key],label)).join('');
 const channelEl=$('channels');
 if(channelEl){const channels=dashboard.channelBreakdown||[];
 channelEl.innerHTML=channels.length?channels.map(ch=>'<article class="stat"><span>'+escape(({sports_world:'Guvaza Sports World',sports_news:'World Sports News',world_music:'World Music Channel',world_religion:'World Religious Channel',movie_world:'Movie World',drama_lab:'The Drama Lab'}[ch.channel]||ch.channel))+'</span><strong>'+Number(ch.plays||0).toLocaleString()+' plays</strong><small>'+Number(ch.impressions||0).toLocaleString()+' impressions · '+Number(ch.completions||0).toLocaleString()+' completions · '+Number(ch.clicks||0).toLocaleString()+' clicks · '+Number(ch.placements||0)+' approved placements</small></article>').join(''):'<div class="empty">No approved channel placements have recorded activity yet.</div>';}
 $('quicklinks').innerHTML=cfg.links.map(([label,url])=>'<a href="'+escape(url)+'" target="'+(url.startsWith('http')?'_blank':'_self')+'" rel="noopener">'+escape(label)+' ↗</a>').join('');
}
function renderTeam(){
 const rows=$('teamRows');
 if(!members.length){rows.innerHTML='<tr><td colspan="5" class="empty">No department staff records have been created yet.</td></tr>';return;}
 rows.innerHTML=members.map(m=>{
 const activated=Boolean(m.activated),active=m.status==='ACTIVE';
 const invitation=m.invite_expires&&!activated?'Pending · expires '+new Date(m.invite_expires).toLocaleString():'—';
 const canManage=me.founder||(m.role==='ADMIN'&&m.id!==me.staff?.id);
 const controls=activated?(canManage?'<button class="btn '+(active?'danger':'primary')+'" data-action="status" data-id="'+escape(m.id)+'" data-active="'+(!active)+'">'+(active?'Suspend':'Reactivate')+'</button>':'<span class="note">Protected</span>'):(canManage?'<button class="btn danger" data-action="revoke" data-id="'+escape(m.id)+'">Revoke invite</button>':'<span class="note">Protected</span>');
 return '<tr><td><strong>'+escape(m.name)+'</strong><small>'+escape(m.email)+'</small></td><td><span class="badge">'+escape(m.role==='SUPER_ADMIN'?'Super Admin':'Admin')+'</span></td><td><span class="badge '+(!active?'off':'')+'">'+(activated?(active?'Active':'Suspended'):'Not activated')+'</span></td><td>'+escape(invitation)+'</td><td><div class="actions">'+controls+'</div></td></tr>';
 }).join('');
}
function renderAudit(events){
 $('auditRows').innerHTML=events.length?events.map(e=>'<article class="event"><strong>'+escape(e.action.replaceAll('_',' '))+'</strong><p>'+escape(e.actor_email)+' · '+escape(e.target_id||'Department action')+'</p><small>'+new Date(e.created_at).toLocaleString()+' · '+escape(JSON.stringify(e.details||{}))+'</small></article>').join(''):'<div class="empty">No department administration events have been recorded yet.</div>';
}
async function loadDashboard(){
 const data=await request('/dashboard');dashboard=data;renderStats();
}
async function loadTeam(){const data=await request('/team');members=data.members||[];renderTeam();}
async function loadAudit(){const data=await request('/audit');renderAudit(data.events||[]);}
async function refreshAll(){
 message('Loading secure department information…');
 try{await Promise.all([loadDashboard(),loadTeam(),loadAudit()]);message('Dashboard updated. Staff access and operational totals are current.');}
 catch(e){message(e.message);}
}
function activateTab(name){
 document.querySelectorAll('.tab').forEach(el=>el.classList.toggle('active',el.id===name));
 document.querySelectorAll('[data-tab]').forEach(el=>el.classList.toggle('active',el.dataset.tab===name));
 if(name==='team')loadTeam().catch(e=>message(e.message));
 if(name==='activity')loadAudit().catch(e=>message(e.message));
}
async function init(){
 try{
  me=await request('/me');
  if(!me.staff&&!me.founder){location.replace('staff-admin.html?department='+department);return;}
  if(me.staff&&me.staff.role!=='SUPER_ADMIN'){location.replace('staff-admin.html?department='+department);return;}
  $('invitePanel').hidden=!(me.canInviteAdmin||me.canInviteSuperAdmin);
  const role=$('inviteRole');role.replaceChildren();
  if(me.canInviteSuperAdmin)role.add(new Option('Super Admin','SUPER_ADMIN'));
  if(me.canInviteAdmin)role.add(new Option('Department Admin','ADMIN'));
  $('signout').textContent=me.founder?'Return to Founder':'Sign out';
  $('signout').addEventListener('click',async()=>{if(me.founder){location.href='founder.html';return;}try{await request('/logout',{method:'POST',body:JSON.stringify({})});}finally{location.href='staff-admin.html?department='+department;}});
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>activateTab(b.dataset.tab)));
  $('refresh').addEventListener('click',refreshAll);
  $('loadTeam').addEventListener('click',()=>loadTeam().catch(e=>message(e.message)));
  $('loadAudit').addEventListener('click',()=>loadAudit().catch(e=>message(e.message)));
  $('teamRows').addEventListener('click',async event=>{
   const button=event.target.closest('button[data-action]');if(!button)return;
   const id=button.dataset.id,action=button.dataset.action;
   if(!confirm(action==='revoke'?'Revoke this unused invitation?':'Change this staff account access?'))return;
   button.disabled=true;
   try{
    if(action==='status')await request('/team/'+encodeURIComponent(id)+'/status',{method:'POST',body:JSON.stringify({active:button.dataset.active==='true'})});
    else await request('/team/'+encodeURIComponent(id)+'/revoke-invitation',{method:'POST',body:JSON.stringify({})});
    await Promise.all([loadDashboard(),loadTeam(),loadAudit()]);message('Team record updated and audit history saved.');
   }catch(e){message(e.message);button.disabled=false;}
  });
  $('inviteForm').addEventListener('submit',async event=>{
   event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type=submit]');button.disabled=true;$('inviteResult').textContent='';
   try{
    const values=Object.fromEntries(new FormData(form));
    const result=await request('/invitations',{method:'POST',body:JSON.stringify(values)});
    const link=new URL(result.path,location.origin).href;
    $('inviteResult').innerHTML='Invitation created. Share this private link with the invitee: <a href="'+escape(link)+'">'+escape(link)+'</a><br>Delivery status: '+escape(JSON.stringify(result.delivery||{}));
    form.reset();await Promise.all([loadDashboard(),loadTeam(),loadAudit()]);message('Invitation created using the existing 48-hour invitation process.');
   }catch(e){$('inviteResult').textContent=e.message;message(e.message);}
   finally{button.disabled=false;}
  });
  await refreshAll();
 }catch(e){message(e.message);if(/401|403|sign in|authorised/i.test(e.message))setTimeout(()=>location.replace('staff-admin.html?department='+department),1200);}
}
init();
})();