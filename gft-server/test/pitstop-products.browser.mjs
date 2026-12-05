import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
test('Product editor publishes currency-labelled prices and shows local validation',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
 const page=await browser.newPage();
 const html=(await readFile(new URL('../../pitstop-manage.html',import.meta.url),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,'');
 const source=await readFile(new URL('../../pitstop-manage-client.js',import.meta.url),'utf8');
 let saved=null, reject=false; const products=[];
 await page.route('https://fixture.test/**',r=>{
 const url=new URL(r.request().url());
 if(url.pathname.endsWith('/products')) {if(reject)return r.fulfill({status:403,json:{ok:false,error:'Your management session has expired. Sign in again.'}});saved=r.request().postDataJSON();products.splice(0,products.length,{...saved,id:'11111111-1111-4111-8111-111111111111'});return r.fulfill({json:{ok:true,id:products[0].id}});}
 return r.fulfill({json:{ok:true,settings:{currency:'USD',zones:[],open:false},version:1,products,managers:[],central:true,storageReady:true}});
 });
 await page.goto('https://fixture.test/pitstop-manage.html'); await page.setContent(html);await page.addScriptTag({content:source});
 await page.locator('#manageContent').waitFor({state:'visible'});
 await page.locator('[name=name]').fill('GPG Boss Box');await page.locator('[name=price]').fill('USD$12.00');await page.locator('[name=image]').fill('assets/GPG-Products/combo.png');await page.locator('[name=available]').check();
 await page.getByRole('button',{name:'Save product',exact:true}).click();
 await page.locator('#productStatus').filter({hasText:'Product saved and published'}).waitFor();
 assert.equal(saved.price,'12.00');assert.equal(saved.available,true);assert.equal(saved.image,'assets/GPG-Products/combo.png');
 const existingId=products[0].id;
 await page.getByRole('button',{name:'New product',exact:true}).click();
 await page.locator('#productPicker').selectOption(existingId);
 assert.match(await page.locator('#productEditorTitle').textContent(),/Editing: GPG Boss Box/);
 await page.locator('[name=price]').fill('15.50');
 await page.getByRole('button',{name:'Save product',exact:true}).click();
 await page.locator('#productStatus').filter({hasText:'Product saved and published'}).waitFor();
 assert.equal(saved.id,existingId);assert.equal(saved.price,'15.50');assert.equal(products.length,1);
 saved=null;await page.locator('[name=price]').fill('12.999');await page.getByRole('button',{name:'Save product',exact:true}).click();
 await page.locator('#productStatus').filter({hasText:'at most two decimal places'}).waitFor();assert.equal(saved,null);
 await page.locator('[name=name]').fill('X');await page.getByRole('button',{name:'Save product',exact:true}).click();
 await page.locator('#productStatus').filter({hasText:'Please check name'}).waitFor();
 await page.locator('[name=name]').fill('GPG Boss Box');await page.locator('[name=price]').fill('12.00');reject=true;
 await page.getByRole('button',{name:'Save product',exact:true}).click();
 await page.locator('#manageStatus').filter({hasText:'Your management session has expired'}).waitFor();
 assert.equal(saved,null);

 } finally {await browser.close();}
});
