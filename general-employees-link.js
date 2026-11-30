(()=>{
  let kind=document.currentScript.dataset.office;
  if(kind==='department')kind=new URLSearchParams(location.search).get('department')||'tv';
  if(!['trust','company','clinic','tv','library','spotlight'].includes(kind))return;
  const anchor=document.getElementById('accountsGrid')||document.getElementById('workspace')||document.getElementById('dashboard')||document.getElementById('sec-dashboard')||document.querySelector('main')||document.querySelector('.main');
  if(!anchor)return;
  const card=document.createElement('div');card.className='card';card.hidden=true;card.style.cssText='margin:16px 0;padding:20px;background:#153c40;color:#fff;border:1px solid #c28b40;border-radius:12px';
  const heading=document.createElement('h2');heading.textContent='General employees';
  const description=document.createElement('p');description.textContent='Invite your office’s general employees, review their work updates and manage their access. Employee accounts do not receive Admin, Accounting or Finance permissions.';
  const a=document.createElement('a');a.href='general-employees.html?manage='+kind;a.textContent='Invite and manage employees →';a.style.color='#fde68a';card.append(heading,description,a);anchor.prepend(card);
  const base=['tv','library','spotlight'].includes(kind)?'/api/staff-admin/'+kind+'/employees':'/api/general-employees/manage/'+kind;
  let running=false;
  async function refresh(){if(running||document.hidden)return;running=true;try{const r=await fetch(base,{cache:'no-store'});card.hidden=!r.ok;}catch{card.hidden=true;}finally{running=false;}}
  refresh();const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);window.addEventListener('pagehide',()=>clearInterval(timer));
})();