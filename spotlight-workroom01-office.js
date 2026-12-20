(()=>{'use strict';
const api='/api/staff-admin/spotlight';
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const titles={editorial:'Editorial Office',language:'Language & Proofreading Office',research:'Research & Verification Office',design:'Design & Production Office',publishing_qa:'Publishing & Quality Assurance Office'};
const currentPath=location.pathname;
async function call(path,body){const r=await fetch(api+path,body===undefined?{credentials:'same-origin',cache:'no-store'}:{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Request failed.');return j}
function gate(message='Sign in with the professional appointment issued to you.'){
 const el=document.createElement('div');el.id='officeGate';el.innerHTML='<style>#officeGate{position:fixed;inset:0;z-index:99999;background:linear-gradient(130deg,#061329,#0b2443 70%,#123b64);display:grid;place-items:center;padding:20px;font-family:Montserrat,Arial,sans-serif}#officeGate .gate-card{width:min(100%,460px);background:#fff;border-radius:18px;padding:28px;box-shadow:0 24px 70px #0005}#officeGate h1{font-size:24px;color:#10233c}#officeGate p{color:#65748a;line-height:1.6;font-size:13px}#officeGate label{display:block;font-size:13px;font-weight:700;margin:14px 0}#officeGate input{display:block;width:100%;box-sizing:border-box;padding:13px;border:1px solid #dbe3ed;border-radius:9px;margin-top:7px;font:inherit}#officeGate button{border:0;border-radius:9px;background:linear-gradient(110deg,#d22231,#164b9a);color:#fff;padding:13px 18px;font-weight:800;width:100%;cursor:pointer}#officeGate [role=status]{color:#a21d2b;min-height:20px}</style><div class="gate-card"><div style="font-size:11px;letter-spacing:2px;color:#0878e8;font-weight:800">SPOTLIGHT STUDIO · WORKROOM 01</div><h1>Professional Office Sign In</h1><p>'+escapeHtml(message)+'</p><form id="officeLogin"><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button type="submit">Sign in to my office</button></form><p role="status" id="officeGateStatus"></p><p>Access is limited to your active professional-office appointment. Spotlight employee credentials are separate.</p></div>';
 document.body.appendChild(el);
 el.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button');const status=el.querySelector('[role=status]');b.disabled=true;status.textContent='Checking appointment…';try{await call('/office-login',Object.fromEntries(new FormData(e.currentTarget)));location.reload()}catch(err){status.textContent=err.message;b.disabled=false}});
}
async function start(){
 document.body.style.visibility='hidden';
 try{
  const data=await call('/office-me');const a=data.appointment;
  if(data.path&&data.path!==currentPath){location.replace(data.path);return}
  const expected=Object.keys(titles).find(k=>currentPath.includes(k.replace('_','-')))||a.officeKey;
  if(a.officeKey!==expected){location.replace(data.path);return}
  const bar=document.createElement('div');bar.style.cssText='display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:12px 5%;background:#eaf5ff;border-bottom:1px solid #c8e3fa;font:12px Montserrat,Arial,sans-serif;color:#10233c';
  bar.innerHTML='<div><strong>'+escapeHtml(a.name)+'</strong> · '+escapeHtml(a.roleTitle)+' · '+escapeHtml(a.office)+'<div style="margin-top:4px;color:#536278">WORKROOM 01 · '+escapeHtml(a.email)+(a.assignedWork?' · Assignment: '+escapeHtml(a.assignedWork):'')+'</div></div><button id="officeSignout" type="button" style="border:0;border-radius:8px;padding:10px 14px;background:#10233c;color:#fff;font-weight:700;cursor:pointer">Sign out</button>';
  const hero=document.querySelector('.hero');if(hero)hero.insertAdjacentElement('afterend',bar);else document.body.prepend(bar);
  bar.querySelector('button').addEventListener('click',async()=>{await call('/office-logout',{});location.replace('/staff-admin.html?department=spotlight')});
  document.body.style.visibility='visible';
 }catch(e){document.body.style.visibility='visible';gate(e.message.includes('Sign in')?e.message:'Your professional-office session is unavailable. Please sign in.')}
}
start();
})();