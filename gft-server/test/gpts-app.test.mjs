import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {installDepartmentApps} from '../src/department-apps.js';

test('GPTS manifest has separate app identity, client login launch and real correctly sized icons',async()=>{
 const root=fileURLToPath(new URL('../../',import.meta.url));
 const app=express();installDepartmentApps(app,root);
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
  const base=`http://127.0.0.1:${server.address().port}`;
  const response=await fetch(base+'/apps/gpts.webmanifest');assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/application\/manifest\+json/);
  const manifest=await response.json(),gft=await(await fetch(base+'/apps/gft.webmanifest')).json();
  assert.notEqual(manifest.id,gft.id);assert.equal(manifest.start_url,'/gpts-customer-access.html');assert.equal(manifest.display,'standalone');assert.equal(manifest.name,'GPTS Clients');
  for(const size of [192,512]){const icon=manifest.icons.find(i=>i.sizes===`${size}x${size}`);assert.ok(icon);const meta=await sharp(root+icon.src).metadata();assert.equal(meta.width,size);assert.equal(meta.height,size);assert.equal(meta.format,'png');}
  assert.equal((await fetch(base+'/apps/unknown.webmanifest')).status,404);
  const worker=await(await fetch(base+'/app-worker.js')).text();assert.ok(!worker.includes('caches.open'));assert.match(worker,/no-store/);
  for(const page of ['gpts.html','gpts-customer-access.html','gpts-customer.html','gpts-customer-controls.html','gpts-exchange-rates.html'])assert.match(await readFile(root+page,'utf8'),/rel="manifest" href="\/apps\/gpts.webmanifest"/);
 }finally{await new Promise(r=>server.close(r));}
});
