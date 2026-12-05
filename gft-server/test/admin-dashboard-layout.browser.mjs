import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const root=new URL('../../',import.meta.url);
const strip=html=>html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
test('Overview-only card grids preserve equal heights and original working-panel layouts',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const css=await readFile(new URL('admin-dashboard-layout.css',root),'utf8');
 for(const [width,columns]of [[1440,3],[900,2],[390,1]]){
  const page=await browser.newPage({viewport:{width,height:1000}});
  await page.setContent(strip(await readFile(new URL('admin.html',root),'utf8')));await page.addStyleTag({content:css});
  await page.evaluate(()=>{document.getElementById('loginScreen').style.display='none';document.getElementById('adminApp').style.display='block';window.fetch=async()=>({ok:true,json:async()=>({ok:true,authenticated:true,admin:{role:'Super Admin'}})});});
  for(const [file,office]of [['founder-note.js','trust'],['trust-office-dashboard.js',null],['office-workbench-link.js','trust'],['company-employment-link.js',null],['company-contribution-panel.js',null]]){
   const source=await readFile(new URL(file,root),'utf8');await page.evaluate(({source,office})=>{const script=document.createElement('script');if(office)script.dataset.office=office;script.textContent=source;document.body.append(script);},{source,office});
  }
  await page.locator('#officeDashboardIntro').waitFor();await page.locator('.gft-founder-note').waitFor();
  assert.equal(await page.locator('#sec-dashboard').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),columns);
  const group=page.locator('.permissions-card-group');assert.equal(await group.locator(':scope > .manual-callout + .access-card').count(),1);
  const note=await group.locator('.manual-callout').boundingBox(),permission=await group.locator('.access-card').boundingBox();assert(permission.y>=note.y+note.height);
  const parent=await page.locator('#sec-dashboard').boundingBox();
  const permissionsGroup=await group.boundingBox();assert(Math.abs(permissionsGroup.width-parent.width)<2);
  const cards=await page.locator('#sec-dashboard > .card:visible, #sec-dashboard > .gft-founder-note:visible, .dashboard-action-grid > .card:visible').evaluateAll(es=>es.map(e=>{const b=e.getBoundingClientRect();return {y:b.y,height:b.height,bottom:b.bottom};}));
  assert(cards.every(card=>permissionsGroup.y>=card.bottom));
  for(const card of cards)for(const peer of cards.filter(p=>Math.abs(p.y-card.y)<2))assert(Math.abs(peer.height-card.height)<2);
for(const selector of ['#officeDashboardIntro','.gft-founder-note'])assert((await page.locator(selector).boundingBox()).width<parent.width/(columns===1?0.99:1.5));
  assert(await page.locator('#gpgEmailSetup').isHidden());
  await page.evaluate(()=>{document.getElementById('gpgEmailDashboardCard').hidden=false;});
  const jobs=await page.locator('.dashboard-jobs-card').boundingBox(),email=await page.locator('#gpgEmailDashboardCard').boundingBox();
  if(width>650){assert(Math.abs(jobs.y-email.y)<2);assert(Math.abs(jobs.height-email.height)<2);}
  assert.equal(await page.locator('#gpgEmailMenu').count(),0);

  await page.evaluate(()=>{document.querySelectorAll('#adminApp .section').forEach(e=>e.classList.remove('active'));document.getElementById('sec-companies').classList.add('active');});
  assert.equal(await page.locator('#sec-companies').evaluate(e=>getComputedStyle(e).display),'block');
  assert.equal(await page.locator('#companiesOverviewRow > .card').count(),3);
  await page.evaluate(()=>{document.getElementById('gpgEmailSetup').hidden=false;});
  const row=await page.locator('#companiesOverviewRow').boundingBox(),emailPanel=await page.locator('#gpgEmailSetup').boundingBox();
  assert(emailPanel.y>=row.y+row.height);assert(Math.abs(emailPanel.width-row.width)<2);
  const companyCards=await page.locator('#companiesOverviewRow > .card').evaluateAll(es=>es.map(e=>{const b=e.getBoundingClientRect();return {y:b.y,height:b.height};}));
  if(width===1440)assert(companyCards.every(c=>Math.abs(c.y-companyCards[0].y)<2 && Math.abs(c.height-companyCards[0].height)<2));

  const companyWidth=await page.locator('#sec-companies').evaluate(e=>e.getBoundingClientRect().width);
  const contributionWidth=await page.locator('#companyContributions').evaluate(e=>e.getBoundingClientRect().width);
  assert(Math.abs(companyWidth-contributionWidth)<2);
  for(const id of ['sec-authority','sec-tasks','sec-homeEdit','sec-finances']) {
    const target=page.locator('#'+id);if(await target.count()){await page.evaluate(id=>{document.querySelectorAll('#adminApp .section').forEach(e=>e.classList.remove('active'));document.getElementById(id).classList.add('active');},id);assert.equal(await target.evaluate(e=>getComputedStyle(e).display),'block');}
  }
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.close();
 }
 for(const [file,id]of [['staff-admin.html','account'],['clinic-staff.html','dashboard']]){
  const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.setContent(strip(await readFile(new URL(file,root),'utf8')));await page.addStyleTag({content:css});
  await page.evaluate(id=>{const el=document.getElementById(id);el.hidden=false;el.classList.remove('hidden');for(let i=0;i<3;i++){const card=document.createElement('section');card.className='card';card.textContent='Injected office tool '+i;el.prepend(card);}},id);
  assert.equal(await page.locator('#'+id).evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),3);
  await page.evaluate(id=>{document.getElementById(id).hidden=true;},id);assert(await page.locator('#'+id).isHidden());await page.close();
 }
 }finally{await browser.close();}
});
