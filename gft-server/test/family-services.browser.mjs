import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
test('Family Chat has one Library control and a separate accessible benefits guide',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});try{
 const page=await browser.newPage();
 const html=await readFile(new URL('../../beneficiary-family.html',import.meta.url),'utf8');
 const scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(s=>s.trim());
 await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));
 await page.addStyleTag({content:await readFile(new URL('../../beneficiary-family.css',import.meta.url),'utf8')});
 await page.addScriptTag({content:await readFile(new URL('../../portalData.js',import.meta.url),'utf8')});
 for(const script of scripts)await page.addScriptTag({content:script});
 const library=page.locator('#familyLibraryButton'),benefits=page.locator('#familyBenefitsButton');
 assert.equal(await page.locator('[aria-controls="familyLibrary"]').count(),1);assert.equal(await page.locator('#familyLibrary summary').count(),0);
 assert(await page.locator('#familyLibrary').isHidden());assert(await page.locator('#familyBenefits').isHidden());
 await library.click();assert.equal(await library.getAttribute('aria-expanded'),'true');
 for(const text of ['Library Access','Permitted Trust Materials','My Downloads','My Issued Materials','Monthly Library Access'])assert(await page.locator('#libraryContent').getByText(text,{exact:true}).first().isVisible());
 await library.click();assert(await page.locator('#familyLibrary').isHidden());
 await benefits.focus();await page.keyboard.press('Enter');assert(await page.locator('#familyBenefits').isVisible());assert.equal(await benefits.getAttribute('aria-expanded'),'true');
 for(const text of ['A. Immediate support','B. Long-term opportunities','C. Stewardship across generations','2. Income beyond company contributions','3. Controls that protect the family','4. An illustrative income mix'])assert(await page.getByRole('heading',{name:text,exact:true}).isVisible());
 assert.match(await page.locator('#familyBenefits').textContent(),/not adopted GFT targets/);
 await library.focus();await page.keyboard.press('Space');assert(await page.locator('#familyLibrary').isVisible());assert(await page.locator('#familyBenefits').isHidden());assert.equal(await benefits.getAttribute('aria-expanded'),'false');
 for(const width of [1280,390]){await page.setViewportSize({width,height:844});await benefits.click();if(await page.locator('#familyBenefits').isHidden())await benefits.click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 }finally{await browser.close();}
});
