import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {installTrustGuides,canReadTrustGuides} from '../src/trust-guides.js';

test('Trust Guides require the exact Trust Admin invitation roles and protect every download',async t=>{
 const app=express();installTrustGuides(app,{getAuthenticatedAdmin:async req=>req.headers['x-test-role']?{role:req.headers['x-test-role']}:null});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));const base='http://127.0.0.1:'+server.address().port;
 const get=(path,role)=>fetch(base+path,{headers:role?{'x-test-role':role}:{}});
 for(const role of ['Super Admin','Trustees','Family Council','Lawyer','Witness',"Founder's Executive Assistant",'Accountant','Secretary','Finance Admin','Companies Admin','Support']){assert.equal(canReadTrustGuides({role}),true);assert.equal((await get('/api/trust-guides',role)).status,200);}
 for(const role of [undefined,'Employee','FOUNDER','MANAGEMENT','ACCOUNTING','FINANCE','SUPER_ADMIN','GGC_SUPER_ADMIN','Unknown'])for(const path of ['/api/trust-guides','/api/trust-guides/deed','/api/trust-guides/deed/pdf'])assert.equal((await get(path,role)).status,role?403:401);
 const list=await (await get('/api/trust-guides','Accountant')).json();assert.equal(list.guides.length,3);
 for(const item of list.guides){const response=await get('/api/trust-guides/'+item.id,'Accountant');assert.match(response.headers.get('cache-control'),/no-store/);const {guide}=await response.json();assert.match(guide.status,/NOT ADOPTED/);assert.ok(guide.sections.length>12);assert.doesNotMatch(JSON.stringify(guide),/spotlight/i);const pdf=await get('/api/trust-guides/'+item.id+'/pdf','Accountant');assert.equal(pdf.status,200);assert.match(pdf.headers.get('content-disposition'),/attachment/);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');}
 assert.equal((await get('/api/trust-guides/missing','Accountant')).status,404);assert.equal((await get('/api/trust-guides/missing/pdf','Accountant')).status,404);
 const source=await readFile(new URL('../src/server.js',import.meta.url),'utf8');const publicFiles=source.slice(source.indexOf('const publicFiles = ['),source.indexOf('];',source.indexOf('const publicFiles = [')));assert.doesNotMatch(publicFiles,/private\/trust-guides|trust-guides\.json/);
});
