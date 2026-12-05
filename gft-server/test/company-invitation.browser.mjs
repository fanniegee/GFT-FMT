import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

test('Company invitation results survive reload, contact correction prepares addressed drafts, and company accounts cannot reissue',async t=>{
 const root=fileURLToPath(new URL('../../',import.meta.url)),app=express();app.get(['/company-office.html','/company-office-client.js','/company-office.css','/typography.css','/assets/gf_trust.png'],(req,res)=>res.sendFile(req.path.slice(1),{root}));app.get(/\.js$/,(req,res)=>res.type('application/javascript').send(''));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});t.after(async()=>{await browser.close();await new Promise(r=>server.close(r));});const base='http://127.0.0.1:'+server.address().port;
 for(const central of [true,false]){
  const context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage(),posts=[];
  const company={company_id:'11111111-1111-4111-8111-111111111111',name:'Isolated Test Company',public_id:'2'},staff={id:'22222222-2222-4222-8222-222222222222',name:'Invited Test Manager',email:'typo@isolated.test',phone:central?'+263771234567':null,line:'MANAGEMENT',active:true,accepted:false,invite_expires:'2026-12-07T12:00:00Z',invitation_delivery:central?{email:{status:'FAILED',reason:'SENDER_DOMAIN_UNVERIFIED'},whatsapp:{status:'NOT_CONFIGURED'}}:null};
  await page.route('**/api/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;let v={ok:true};
   if(path.endsWith('/directory'))v.companies=[company];
   else if(path.endsWith('/me'))Object.assign(v,{actor:{central,founder:false,name:'Fixture Office',lines:['MANAGEMENT']},companies:[company],lines:{MANAGEMENT:{title:'Company Management',kinds:['OPERATIONAL_REPORT']}}});
   else if(path.endsWith('/catalogue'))v.companies=[];
   else if(path.endsWith('/workspace'))Object.assign(v,{staff:[staff],tasks:[],records:[],events:[]});
   else if(path.endsWith('/invitation-delivery')){assert.equal(central,true);v.readiness={email:{configured:true,reason:null},whatsapp:{configured:false,reason:'WHATSAPP_CONFIGURATION'}};}
   else if(path.endsWith('/reinvite')){posts.push(req.postDataJSON());Object.assign(staff,{email:posts.at(-1).email,phone:posts.at(-1).phone});Object.assign(v,{delivery:staff.invitation_delivery,recipient:{name:staff.name,email:staff.email,phone:staff.phone},acceptPath:'/company-office.html?company='+company.company_id+'&line=MANAGEMENT#invite='+'x'.repeat(43)});}
   else return route.fulfill({status:404,json:{ok:false,error:'Unknown isolated endpoint'}});
   return route.fulfill({json:v});
  });
  await page.goto(base+'/company-office.html');await page.waitForFunction(()=>document.getElementById('status').textContent==='Workspace refreshed.');
  if(central){
   assert.match(await page.locator('#staffList').innerText(),/sending domain/);assert.match(await page.locator('#invitationDeliveryHelp').innerText(),/approved invitation template/);
   const answers=['corrected@isolated.test','+27821234567'];page.on('dialog',d=>d.type()==='prompt'?d.accept(answers.shift()):d.accept());
   await page.getByRole('button',{name:'Correct contact and reissue'}).click();await page.locator('#inviteResult input').waitFor();assert.equal(posts.length,1);assert.equal(posts[0].email,'corrected@isolated.test');assert.equal(posts[0].phone,'+27821234567');
   assert.match(await page.locator('#inviteResult').innerText(),/automatic delivery has not completed/);
   assert.match(await page.getByRole('link',{name:'Open addressed email draft'}).getAttribute('href'),/corrected%40isolated.test/);assert.match(await page.getByRole('link',{name:'Open addressed WhatsApp message'}).getAttribute('href'),/27821234567/);
   await page.reload();await page.waitForFunction(()=>document.getElementById('status').textContent==='Workspace refreshed.');assert.match(await page.locator('#staffList').innerText(),/corrected@isolated.test/);assert.match(await page.locator('#staffList').innerText(),/sending domain/);
  }else{assert.equal(await page.getByRole('button',{name:'Correct contact and reissue'}).count(),0);assert.equal(await page.locator('#invitationDeliveryHelp').count(),0);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await context.close();
 }
});
