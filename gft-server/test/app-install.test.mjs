import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../../install-app.js',import.meta.url),'utf8');
function boot({modern=false,standalone=false,userAgent='Chrome',reject,app='gpts',main=false,active=false,storage=new Map(),related}={}){
 const events=new Map();
 class Element{constructor(tag){this.tag=tag;this.children=[];this.hidden=false;this.attrs={};}append(...items){this.children.push(...items);}setAttribute(k,v){this.attrs[k]=v;}remove(){this.removed=true;}}
 const body=new Element('body'),calls=[];
 const navigator={userAgent,serviceWorker:{register:async()=>({})}};
 if(modern)navigator.install=async options=>{calls.push(options);if(reject)throw Object.assign(Error(),{name:reject});};
 const context={URL,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},document:{currentScript:{dataset:{app}},readyState:'complete',body,createElement:tag=>new Element(tag)},window:{isSecureContext:true,addEventListener:(n,fn)=>events.set(n,fn)},location:{origin:'https://'+(app==='pitstop'?'gpg':'gpts')+'.guvazafamilytrust.com',href:'https://'+(app==='pitstop'?'gpg':'gpts')+'.guvazafamilytrust.com/gpts-customer-access.html?token=private'},navigator,matchMedia:()=>({matches:standalone})};
 if(main){context.location.origin='https://guvazafamilytrust.com';context.location.href='https://guvazafamilytrust.com/pitstop-store.html';context.fetch=async()=>({ok:true,json:async()=>({active})});}
 if(related)navigator.getInstalledRelatedApps=async()=>related;
 vm.runInNewContext(source,context);
 const banner=()=>body.children.at(-1),button=()=>banner().children.find(n=>n.className==='gft-app-install-action');
 return {calls,events,banner,button,context};
}
test('modern install button invokes the correct GPTS or Pitstop manifest',async()=>{
 for(const app of ['gpts','pitstop']){const b=boot({modern:true,app});assert.equal(b.button().hidden,false);await b.button().onclick();assert.equal(b.calls[0].manifest,'https://'+(app==='pitstop'?'gpg':'gpts')+'.guvazafamilytrust.com/apps/'+app+'.webmanifest');assert.equal(b.banner().removed,true);}
});
test('legacy browser shows an actual install action only after browser readiness and consumes its prompt once',async()=>{
 const b=boot();assert.equal(b.button().hidden,true);let count=0;
 b.events.get('beforeinstallprompt')({preventDefault(){},prompt:async()=>count++,userChoice:Promise.resolve({outcome:'accepted'})});
 assert.equal(b.button().hidden,false);await b.button().onclick();assert.equal(count,1);assert.equal(b.banner().removed,true);
});
test('cancel and browser failure never claim success; modern installation can be retried',async()=>{
 const b=boot({modern:true,reject:'AbortError'});await b.button().onclick();assert.ok(!b.banner().removed);assert.equal(b.button().hidden,false);assert.equal(b.calls.length,1);assert.match(b.banner().children[0].children[2].textContent,/cancelled/);
});
test('Android Edge handoff uses the canonical app entrance without private query tokens',()=>{
 const b=boot({userAgent:'Android EdgA/140',app:'pitstop'});const button=b.banner().children.find(n=>n.textContent==='Open in Chrome');button.onclick();assert.match(b.context.location.href,/pitstop-store\.html#Intent/);assert.ok(!b.context.location.href.includes('private'));
});

test('main GFT pages never install the company app from the wrong origin',async()=>{for(const active of [false,true]){const b=boot({modern:true,app:'pitstop',main:true,active});await new Promise(r=>setImmediate(r));assert.equal(b.button().hidden,!active);await b.button().onclick();assert.equal(b.calls.length,0);if(active)assert.equal(b.context.location.href,'https://gpg.guvazafamilytrust.com/pitstop-store.html');}});

test('installed standalone company apps never show the banner, including after reopening in the browser',()=>{const storage=new Map();const app=boot({standalone:true,storage});assert.equal(app.banner(),undefined);const browser=boot({modern:true,storage});assert.equal(browser.banner(),undefined);});
test('successful installation and Not now persist independently for each app',async()=>{const storage=new Map();const a=boot({modern:true,storage});await a.button().onclick();assert.equal(boot({modern:true,storage}).banner(),undefined);const pit=boot({app:'pitstop',storage});assert.ok(pit.banner());pit.banner().children.find(n=>n.textContent==='Not now').onclick();assert.equal(boot({app:'pitstop',storage}).banner(),undefined);});
test('browser installed-app detection suppresses an existing company app without trusting another app identity',async()=>{const b=boot({related:[{platform:'webapp',id:'/apps/gpts'}]});await new Promise(r=>setImmediate(r));assert.equal(b.banner(),undefined);const other=boot({related:[{platform:'webapp',id:'/apps/gft'}]});await new Promise(r=>setImmediate(r));assert.ok(other.banner());});
