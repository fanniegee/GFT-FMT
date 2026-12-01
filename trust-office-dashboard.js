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
 const info=offices[a.role],perms=a.deployment?.permissions||[],card=document.createElement('section');card.id='officeDashboardIntro';card.className='card';card.style.cssText='padding:22px;margin-bottom:16px;border-left:4px solid #c28b40;background:linear-gradient(135deg,#1e293b,#153c40)';
 const manual=typeof ROLE_MANUALS!=='undefined'?ROLE_MANUALS[a.role]:null;
 card.append(text('h2',info?.title||a.role+' Office'),text('p',info?.purpose||manual?.purpose||'Complete the responsibilities assigned to your office within your deployed authority.'));
 const links=document.createElement('div');links.id='officeInvitationMenu';
 function link(label,url){const a=text('a',label);a.href=url;a.className='menu';a.style.cssText='color:inherit;text-decoration:none';links.append(a);const copy=a.cloneNode(true);copy.style.marginTop='10px';card.append(copy);}
 if(info){card.append(text('p',info.duties));if(perms.includes(info.grant)){link(info.invite,'company-office.html?line='+info.line+'#team');link('Open '+info.title.toLowerCase(),'company-office.html?line='+info.line);}else{card.append(text('p','Company-office access is not deployed to this account. Ask the Founder to grant '+info.grant+' through Admin Control Centre → this account → deployed permissions.'));}}
 if(['Super Admin','Companies Admin'].includes(a.role)&&(a.role==='Super Admin'||perms.includes('companies:manage')))link('Invite / manage general employees','general-employees.html?manage=trust');
 if(links.childElementCount)menu.append(links);
 if(info)card.append(text('p','Invitation steps: open the invitation link above, select the company, then use Your office team → Create invitation. Email and WhatsApp results are shown after creation.'));
 dashboard.prepend(card);
};
fetch('/api/admin/me',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(v=>{if(v?.admin)window.renderTrustOfficeDashboard(v.admin);}).catch(()=>{});
})();
