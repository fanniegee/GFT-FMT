import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

test('Company direct contacts link individual numbers, email, website and map address', async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  for(const width of [390,1280]) {
   const page=await browser.newPage({viewport:{width,height:800}});
   let address='gpg.guvazafamilytrust.com';
   await page.route('https://fixture.test/**',r=>r.fulfill({json:{ok:true,identity:{name:'Company'},settings:{phone:'+263787597169 | +27712442203 | +263780346293',whatsapp:'+263787597169 +27712442203',email:'gpgadmin@guvazafamilytrust.com, bookings@example.test',address,hours:'0630–2200'}}}));
   await page.goto('https://fixture.test/company.html?id=2');
   const script=await readFile(new URL('../../company-site-contacts.js',import.meta.url),'utf8');
   for(const maps of [false,true]) {
    if(maps) address='Harare, Zimbabwe';
    await page.setContent('<div class="company-header">Company</div>');
    await page.addScriptTag({content:script});
    await page.locator('#company-direct-contacts').waitFor();
    assert.deepEqual(await page.locator('a[href^="tel:"]').evaluateAll(es=>es.map(e=>e.getAttribute('href'))),['tel:+263787597169','tel:+27712442203','tel:+263780346293']);
    assert.deepEqual(await page.locator('a[href^="https://wa.me/"]').evaluateAll(es=>es.map(e=>e.href)),['https://wa.me/263787597169','https://wa.me/27712442203']);
    assert.equal(await page.locator('a[href="mailto:gpgadmin@guvazafamilytrust.com"]').count(),1);
    assert.equal(await page.locator('a[href="mailto:bookings@example.test"]').count(),1);
    if(width===1280) assert((await page.locator('a[href="mailto:gpgadmin@guvazafamilytrust.com"]').boundingBox()).height < 40);
    assert.equal(await page.locator(maps?'a[href*="maps/search/"]':'a[href="https://gpg.guvazafamilytrust.com/"]').count(),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   await page.close();
  }
 } finally {await browser.close();}
});
