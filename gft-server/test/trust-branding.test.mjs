import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {installTrustBranding} from '../src/trust-branding.js';

test('Trust branding reads the current Admin configuration on each request without caching or unrelated data',async()=>{
  let saved={logo:'assets/gf_trust.png',name:'Guvaza Family Trust',version:1};const app=express();
  installTrustBranding(app,{query:async sql=>{assert.match(sql,/config_value->>'logo'/);assert.match(sql,/public_site/);return {rows:[saved]};}});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url='http://127.0.0.1:'+server.address().port+'/api/public/trust-branding';
  try{const first=await fetch(url);assert.equal(first.headers.get('cache-control'),'no-store');assert.equal((await first.json()).logo,'assets/gf_trust.png');saved={...saved,logo:'assets/changed-trust.png',version:2};assert.equal((await(await fetch(url)).json()).logo,'assets/changed-trust.png');}finally{await new Promise(r=>server.close(r));}
});
test('Marked logos refresh automatically, reject unsafe URLs and leave personal images alone',async()=>{
  const code=await readFile(new URL('../../trust-branding-client.js',import.meta.url),'utf8');const logo={src:'',style:{},alt:''},personal={src:'personal-photo.jpg'},events={},intervals=[];let saved='assets/gf_trust.png',fetches=0;
  vm.runInNewContext(code,{URL,location:{origin:'https://guvazafamilytrust.com'},document:{hidden:false,querySelectorAll:selector=>{assert.equal(selector,'img[data-trust-logo]');return [logo];},addEventListener:(key,fn)=>events[key]=fn},window:{addEventListener:(key,fn)=>events[key]=fn},fetch:async(path,options)=>{fetches++;assert.equal(path,'/api/public/trust-branding');assert.equal(options.cache,'no-store');return {ok:true,json:async()=>({ok:true,logo:saved,name:'The Trust'})};},setInterval:fn=>{intervals.push(fn);return 1;},clearInterval:()=>{}});
  await new Promise(r=>setImmediate(r));assert.equal(logo.src,'https://guvazafamilytrust.com/assets/gf_trust.png');
  saved='assets/changed-trust.png';intervals[0]();await new Promise(r=>setImmediate(r));assert.equal(logo.src,'https://guvazafamilytrust.com/assets/changed-trust.png');assert.equal(logo.alt,'The Trust logo');assert.equal(logo.style.objectFit,'contain');
  saved='javascript:alert(1)';events.focus();await new Promise(r=>setImmediate(r));assert.equal(logo.src,'https://guvazafamilytrust.com/assets/gf_trust.png');assert.equal(personal.src,'personal-photo.jpg');assert.ok(fetches>=3);
});
test('Every affected Trust header is marked for shared branding and loads the client',async()=>{
  for(const file of ['office-communications.html','company-office.html','company-employment.html','companies-settings.html','beneficiary-login.html','beneficiary-portal.html']){const html=await readFile(new URL('../../'+file,import.meta.url),'utf8');assert.match(html,/data-trust-logo/);assert.match(html,/trust-branding-client\.js/);assert.ok(!html.includes('assets/logo.png'));}
});
