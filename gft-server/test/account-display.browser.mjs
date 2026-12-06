import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
test('Password and PIN visibility, dynamic forms and exact bold IDs',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});try{
 const page=await browser.newPage();await page.setContent('<form><label>Password<input id="secret" type="password" value="keep-secret" required></label><label>PIN<input id="pin" type="password" inputmode="numeric" value="123456"></label><button type="submit">Login</button></form><p id="record">Member GFT-GEN4-057 and GFT-GEN3-011</p><input id="reservedSystemId" value="GFT-GEN5-008"><div id="dynamic"></div>');
 await page.evaluate(()=>{window.submits=0;document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();window.submits++;});});
 await page.addScriptTag({content:await readFile(new URL('../../account-display.js',import.meta.url),'utf8')});
 await page.getByRole('button',{name:'Show password',exact:true}).click();assert.equal(await page.locator('#secret').getAttribute('type'),'text');assert.equal(await page.locator('#secret').inputValue(),'keep-secret');assert.equal(await page.evaluate(()=>window.submits),0);
 await page.getByRole('button',{name:'Hide password',exact:true}).click();assert.equal(await page.locator('#secret').getAttribute('type'),'password');
 await page.getByRole('button',{name:'Show PIN',exact:true}).click();assert.equal(await page.locator('#pin').inputValue(),'123456');
 await page.getByRole('button',{name:'Login',exact:true}).click();assert.equal(await page.locator('#pin').getAttribute('type'),'password');assert.equal(await page.evaluate(()=>window.submits),1);
 assert.equal(await page.locator('#record').textContent(),'Member GFT-GEN4-057 and GFT-GEN3-011');assert.equal(await page.locator('#record strong').count(),2);assert.equal(await page.locator('#record strong').first().evaluate(e=>getComputedStyle(e).fontWeight),'800');
 await page.evaluate(()=>document.getElementById('dynamic').innerHTML='<input type="password" aria-label="New password"><p>GFT-GEN6-009</p>');await page.locator('#dynamic .gft-password-toggle').waitFor();await page.locator('#dynamic strong').waitFor();assert.equal(await page.locator('#dynamic strong').textContent(),'GFT-GEN6-009');
 await page.evaluate(()=>document.getElementById('record').textContent='Updated GFT-GEN4-058');await page.locator('#record strong').waitFor();assert.equal(await page.locator('#record').textContent(),'Updated GFT-GEN4-058');
 await page.setViewportSize({width:390,height:844});assert(await page.getByRole('button',{name:'Show PIN',exact:true}).isVisible());
 }finally{await browser.close();}
});
