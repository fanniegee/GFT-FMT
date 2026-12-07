import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const file=name=>readFile(new URL('../../'+name,import.meta.url),'utf8');
test('Family Home and standalone chat retain navigation, wallet locks and both rooms',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});try{
 let identity=56;
 for(const chat of [false,true,true]){
 const systemId="GFT-GEN4-"+String(++identity).padStart(3,"0");
 const page=await browser.newPage();const calls=[];
 await page.route('https://fixture.test/**',route=>{
  const request=route.request();const url=new URL(request.url());calls.push({path:url.pathname,method:request.method(),body:request.postData()});
  return route.fulfill({json:url.pathname.endsWith('/me')?{ok:true,beneficiary:{fullName:'Fixture Family Member',systemId}}:url.pathname.endsWith('/messages')?{ok:true,messages:[]}:{ok:true}});
 });
 await page.goto('https://fixture.test/'+(chat?'beneficiary-chat.html':'beneficiary-family.html'));
 const html=await file(chat?'beneficiary-chat.html':'beneficiary-family.html');
 await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));
 await page.addStyleTag({content:await file('beneficiary-family.css')});
 await page.addScriptTag({content:await file(chat?'beneficiary-family-client.js':'beneficiary-family-gate.js')});
 await page.waitForFunction(()=>document.readyState==='complete');
 if(chat){
  await page.locator('#familyName').filter({hasText:'Fixture Family Member'}).waitFor();
  assert.equal(await page.locator('a[href="beneficiary-family.html"]').textContent(),'Family Home');
  assert.equal(await page.locator('#libraryContent').count(),0);assert.equal(await page.locator('#familyBenefits').count(),0);
  assert(await page.locator('#saveFamilyPhoto').isVisible());
  const watermark=await page.evaluate(()=>document.body.style.getPropertyValue('--family-id-watermark'));
  assert(decodeURIComponent(watermark).includes(systemId));
  assert(await page.locator('.family-chat').evaluate(e=>getComputedStyle(e).backgroundImage.includes('data:image/svg+xml')));
  assert(await page.locator('.family-profile').evaluate(e=>getComputedStyle(e).backgroundImage.includes('data:image/svg+xml')));
  assert.equal(await page.locator('body').evaluate(e=>getComputedStyle(e).backgroundImage.includes('data:image/svg+xml')),false);

  await page.getByRole('tab',{name:'Elders Chat',exact:true}).click();assert.equal(await page.getByRole('tab',{name:'Elders Chat',exact:true}).getAttribute('aria-selected'),'true');
  await page.locator('#familyText').fill('Isolated family message');await page.locator('#sendFamilyText').click();
  assert(calls.some(c=>c.method==='POST'&&c.path==='/api/beneficiary/family-chat/elders/messages'&&JSON.parse(c.body).text==='Isolated family message'));
  await page.getByRole('tab',{name:'AMA-2k Chat',exact:true}).click();assert.equal(await page.getByRole('tab',{name:'AMA-2k Chat',exact:true}).getAttribute('aria-selected'),'true');
 }else{
  await page.waitForFunction(()=>document.getElementById('familyGateStatus').textContent==='');
  assert.equal(await page.locator('#familyTextForm').count(),0);assert.equal(await page.locator('#familyProfileImage').count(),0);
  assert.equal(await page.locator('.family-nav a').filter({hasText:'Family Chat'}).getAttribute('href'),'beneficiary-chat.html');
  assert.equal(calls.filter(c=>c.path.includes('/family-chat/')).length,0);
 }
 for(let i=0;i<20&&!calls.some(c=>c.path.endsWith('/me'));i++)await page.waitForTimeout(25);
 assert(calls.some(c=>c.path==='/api/beneficiary/wallet-access/lock'&&c.method==='POST'));
 assert(calls.some(c=>c.path==='/api/beneficiary/me'));
 for(const width of [1280,390]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await page.close();
 }
 }finally{await browser.close();}
});
