import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
test('Company homepage return button stays inside the right edge of its identity banner',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});try{
 for(const file of ['company.html','gpts.html'])for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});const html=(await readFile(new URL('../../'+file,import.meta.url),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');await page.setContent(html);
  await page.locator('#compName').evaluate(e=>e.textContent='Guvaza Pro-Technology Solutions');assert.equal(await page.locator('.header-text #backBtn').count(),1);assert.equal(await page.locator('#backBtn').count(),1);
  const banner=await page.locator('.header-text').boundingBox(),button=await page.locator('#backBtn').boundingBox(),title=await page.locator('#compName').boundingBox();
  assert(button.x>=banner.x&&button.x+button.width<=banner.x+banner.width+1);assert(button.y>=banner.y&&button.y+button.height<=banner.y+banner.height+1);assert(banner.x+banner.width-button.x-button.width<26);
  if(width>600)assert(title.x+title.width<=button.x);else assert(button.y>=title.y+title.height);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(file==='gpts.html')assert.equal(await page.locator('#backBtn').getAttribute('href'),'companies.html');await page.close();
 }
 }finally{await browser.close();}
});
