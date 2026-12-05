(()=>{
const offices={
 'Companies Admin':{title:'Trust Companies Management',line:'MANAGEMENT',grant:'companies:manage',purpose:'Oversee the Trust companies, appoint their managers and review their operational work and employment reports.',invite:'Invite company managers',duties:'Select a company to invite its manager, assign operational tasks and review reports. Invite general employees for the central Trust management office using the employee link.'},
 'Accountant':{title:'Trust Accounting Office',line:'ACCOUNTING',grant:'bookkeeping:manage',purpose:'Maintain accounting oversight across the Trust companies, review source-backed records, reconciliations and monthly reports.',invite:'Invite company accountants',duties:'Select a company to invite its accountant, assign accounting tasks and review invoices, expenses, balanced journals and reconciliations. Accounting invitations remain within the accounting line; general employee invitations are handled by management.'},
 'Finance Admin':{title:'Trust Finance Office',line:'FINANCE',grant:'finances:manage',purpose:'Oversee company budgets, cash forecasts, funding reports and payment requests under the Trust approval controls.',invite:'Invite company finance officers',duties:'Select a company to invite its finance officer and review submitted finance work. Founder authorisation and confirmed payment settlement remain separate. General employee invitations are handled by management.'}
};
function text(tag,value){const n=document.createElement(tag);n.textContent=value;return n;}
window.renderTrustOfficeDashboard=a=>{
 const menu=document.getElementById('adminMenu'),dashboard=document.getElementById('sec-dashboard');if(!menu||!dashboard||!a)return;
 document.getElementById('officeInvitationMenu')?.remove();document.getElementById('officeDashboardIntro')?.remove();
 const legacy=document.querySelector('#sec-dashboard a[href="company-office.html"]')?.closest('.card');if(legacy)legacy.hidden=true;
 const info=offices[a.role],perms=Array.isArray(a.deployment?.permissions)?a.deployment.permissions:[],card=document.createElement('section');card.id='officeDashboardIntro';card.className='card';card.style.cssText='padding:22px;margin-bottom:16px;border-left:4px solid #c28b40;background:linear-gradient(135deg,#1e293b,#153c40)';
 const manual=typeof ROLE_MANUALS!=='undefined'?ROLE_MANUALS[a.role]:null;
 card.append(text('h2',info?.title||a.role+' Office'),text('p',info?.purpose||manual?.purpose||'Complete the responsibilities assigned to your office within your deployed authority.'));
 const links=document.createElement('div');links.id='officeInvitationMenu';
 function link(label,url){const a=text('a',label);a.href=url;a.className='menu';a.style.cssText='color:inherit;text-decoration:none';links.append(a);const copy=a.cloneNode(true);copy.style.marginTop='10px';card.append(copy);}
 if(info){card.append(text('p',info.duties));if(perms.includes(info.grant)){link(info.invite,'company-office.html?line='+info.line+'#team');link('Open '+info.title.toLowerCase(),'company-office.html?line='+info.line);}else{card.append(text('p','Company-office access is not deployed to this account. Ask the Founder to grant '+info.grant+' through Admin Control Centre → this account → deployed permissions.'));}}
 if(info&&perms.includes(info.grant)){
   const list=document.createElement('details');list.className='menu';list.open=true;
   list.append(text('summary',info.invite+' — choose company'));
   const status=text('p','Loading the official Trust company list…');list.append(status);links.append(list);
   Promise.all([fetch('/api/company-offices/me',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error('Company-office access unavailable.');return r.json();}),fetch('/api/config/public',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error('Official company catalogue unavailable.');return r.json();})]).then(([workspace,site])=>{
     if(!list.isConnected)return;
     const official=site.config?.companies||[];
     status.textContent=official.length+' Trust companies · '+info.invite.toLowerCase()+' for each company in your line.';
     for(const company of official){
       const matches=workspace.companies.filter(c=>String(c.public_id)===String(company.id));
       if(matches.length===1){
         const entry=text('a',company.name+' — '+({'MANAGEMENT':'Manager','ACCOUNTING':'Accountant','FINANCE':'Finance officer'}[info.line]));
         entry.href='company-office.html?company='+encodeURIComponent(matches[0].company_id)+'&line='+info.line+'#team';entry.style.cssText='display:block;padding:10px 0;color:inherit;text-decoration:underline;overflow-wrap:anywhere';list.append(entry);
       }else list.append(text('p',company.name+' — company record must be connected by Companies Management before inviting.'));
     }
     if(!official.length)status.textContent='No official companies are saved yet. Ask Founder to review Companies settings.';
   }).catch(e=>{if(list.isConnected)status.textContent=e.message+' Use your office link above or ask Founder to check your access.';});
 }
 if(['Super Admin','Companies Admin'].includes(a.role)&&(a.role==='Super Admin'||perms.includes('companies:manage')))link('Invite / manage general employees','general-employees.html?manage=trust');
 if(links.childElementCount)menu.append(links);
 if(info){
   const guide=document.createElement('details');guide.open=true;
   guide.append(text('summary','How to use company offices and office communications'));
   guide.append(text('h3','Open company offices'));
   guide.append(text('p','Use the office link above or its matching entry in the left menu. Select the company you want to work with. People & invitations is where you invite the company officer in your line; Tasks is where you assign work and review submissions; Office records and Audit history show the company’s recorded work and its history. Selecting another company changes the company workspace, not your Trust role.'));
   guide.append(text('h3','Read queries from company offices'));
   guide.append(text('p','Open Office suggestions & queries → Open office communications. Keep Trust Admin / Founder selected. Under Inbox & sent cases, open a query directed to your office to read the conversation and reply. You use your own Trust account; you do not need the company officer’s login. Company queries follow the recorded supervising office that invited the officer.'));
   const companyRole={'Companies Admin':'company managers','Accountant':'company accountants','Finance Admin':'company finance officers'}[a.role];
   guide.append(text('p','For your office, this normally means queries from '+companyRole+' you supervise. To raise your own suggestion or query, complete the form and use Submit to my supervising office. Direct Trust office submissions go to Founder and are also visible to Trust Super Admin.'));
   guide.append(text('h3','Escalate a case you received'));
   guide.append(text('p','If a received company query needs higher authority, open that case and use Escalate to my supervising office, with a clear reason. Escalation keeps the same conversation and audit trail. Follow replies in the existing case instead of creating a duplicate. The escalation button appears only when your office is allowed to escalate that case.'));
   const communications=text('a','Open office communications');communications.href='office-communications.html?office=trust';communications.style.color='#fde68a';guide.append(communications);
   guide.append(text('p','The office environment selector checks a separate signed-in session. It does not switch your account or grant access to another office. Refresh inbox to load recent cases and replies.'));
   card.append(guide);
 }
 if(info)card.append(text('p','Invitation steps: open the invitation link above, select the company, then use Your office team → Create invitation. Email and WhatsApp results are shown after creation.'));
 dashboard.prepend(card);
};
fetch('/api/admin/me',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(v=>{if(v?.admin)window.renderTrustOfficeDashboard(v.admin);}).catch(()=>{});
})();
