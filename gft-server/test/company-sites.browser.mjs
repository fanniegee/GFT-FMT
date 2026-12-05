import { chromium } from 'playwright';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
test('Company settings: both save buttons confirm contact persistence and retain edits on failure', async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
const page=await browser.newPage({viewport:{width:390,height:844}});
const root=fileURLToPath(new URL('../../',import.meta.url));
const settings={welcomeTitle:'',welcomeText:'',offerIntro:'',phone:'',email:'',whatsapp:'',address:'',hours:'',featureImage:'',deliveryImage:'',stayImage:'',stayRoomImage:'',stayLoungeImage:'',welcomeMedia:[],offerSections:[]};
let version='a'.repeat(64),writes=0,fullWrites=0,rejectNext=false;
await page.route('https://fixture.test/**',async r=>{const path=new URL(r.request().url()).pathname;
if(path==='/companies-settings.html')return r.fulfill({contentType:'text/html',body:fs.readFileSync(root+'companies-settings.html','utf8')});
if(path==='/companies-settings-client.js')return r.fulfill({contentType:'text/javascript',body:fs.readFileSync(root+'companies-settings-client.js','utf8')});
if(path==='/api/company-sites')return r.fulfill({json:{ok:true,central:true,companies:[{id:'2',name:'GPG'}]}});
if(path==='/api/company-sites/2/contacts'){const body=r.request().postDataJSON();assert.equal(body.version,version);Object.assign(settings,body.contacts);version='b'.repeat(64);writes++;return r.fulfill({json:{ok:true}});}
if(path==='/api/company-sites/2' && r.request().method()==='POST'){if(rejectNext)return r.fulfill({status:503,json:{ok:false,error:'Save temporarily unavailable'}});const body=r.request().postDataJSON();Object.assign(settings,body.company.siteSettings);version='c'.repeat(64);fullWrites++;return r.fulfill({json:{ok:true}});}
if(path==='/api/company-sites/2')return r.fulfill({json:{ok:true,version,company:{name:'GPG',info:'',description:'',color:'#ff9900',logo:'',banner:'',gallery:[],siteSettings:settings}}});
return r.fulfill({body:''});});
await page.goto('https://fixture.test/companies-settings.html?company=2');
await page.locator('[name="phone"]').fill('+263770000001');
await page.locator('[name="email"]').fill('company@example.test');
page.once('dialog', dialog=>dialog.accept('bookings@example.test'));
await page.getByRole('button',{name:'Add another email'}).click();
await page.locator('#saveContactsBottom').click();
await page.getByText('Company contacts saved and published. Open the company preview to view them.').waitFor();
assert.equal(writes,1);assert.equal(settings.phone,'+263770000001');
assert.equal(await page.locator('[name="email"]').inputValue(),'company@example.test,bookings@example.test');
await page.locator('[name="phone"]').fill('+263770000009');
await page.locator('#save').click();
await page.locator('#saveStatus').filter({hasText:'saved and published'}).waitFor();
assert.equal(fullWrites,1);assert.equal(settings.phone,'+263770000009');
rejectNext=true;await page.locator('[name="phone"]').fill('+263770000008');await page.locator('#save').click();
await page.locator('#saveStatus').filter({hasText:'Save temporarily unavailable'}).waitFor();
assert.equal(await page.locator('[name="phone"]').inputValue(),'+263770000008');
console.log('Main save publishes contacts and shows local confirmation; failure preserves entered details.');
console.log('Mobile company contact form: independent save works with empty unrelated images; confirmed publication message and retained fields passed.');
}finally{await browser.close();}});
