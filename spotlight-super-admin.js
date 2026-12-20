(()=>{'use strict';
const $=id=>document.getElementById(id),api='/api/spotlight-control';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(url){const r=await fetch(url,{credentials:'same-origin',cache:'no-store'});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Unable to load Spotlight administration.');return j}
function card(label,value,detail){return '<article class="panel"><div class="eyebrow">'+esc(label)+'</div><h2 style="font-size:30px;margin:8px 0">'+Number(value||0).toLocaleString()+'</h2><p class="sub">'+esc(detail)+'</p></article>'}
function linkCard(title,description,url,label='Open workspace'){return '<article class="panel"><h3>'+esc(title)+'</h3><p class="sub">'+esc(description)+'</p><a class="btn primary" href="'+esc(url)+'">'+esc(label)+' →</a></article>'}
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
const button=$('signout');if(button)button.addEventListener('click',async()=>{button.disabled=true;try{const r=await fetch('/api/staff-admin/spotlight/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw new Error('Sign-out could not be confirmed.');location.replace('/staff-admin.html?department=spotlight&signedout=1')}catch(e){const s=$('status');if(s){s.hidden=false;s.textContent=e.message}button.disabled=false}});
load();
})();