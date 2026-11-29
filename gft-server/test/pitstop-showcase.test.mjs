import test from 'node:test';import assert from 'node:assert/strict';import express from 'express';import {PGlite} from '@electric-sql/pglite';import {randomUUID} from 'node:crypto';import {readFile} from 'node:fs/promises';
import {installPitstopStore} from '../src/pitstop-store.js';
test('showcase defaults are additive, editable only by authorised managers and survive older settings forms',async()=>{
 const db=new PGlite(),run=async(c,s,a=[])=>a.length?c.query(s,a):(await c.exec(s)).at(-1)||{rows:[]},query=(s,a)=>run(db,s,a),withTransaction=fn=>db.transaction(c=>fn({query:(s,a)=>run(c,s,a)}));
 const app=express();app.use(express.json());const init=target=>installPitstopStore(target,{query,withTransaction,getAdmin:async req=>req.get('x-founder')?{admin_id:'F',role:'FOUNDER'}:null,getCookie:()=>null,key:''});await init(app).ensureSchema();
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/pitstop`;
 const save=(body,founder=true)=>fetch(base+'/manage/settings',{method:'POST',headers:{'Content-Type':'application/json',...(founder?{'x-founder':'yes'}:{})},body:JSON.stringify(body)});
 try{
  const current=(await query('SELECT data,version FROM pitstop_settings')).rows[0];assert.equal(current.data.welcomeMedia.length,5);assert.equal(current.data.welcomeMedia.filter(m=>m.type==='video').length,2);assert.equal(current.data.offerSections.length,6);
  assert.equal((await save({version:current.version,settings:current.data},false)).status,401);
  const changed={...current.data,offerIntro:'A custom company introduction',welcomeMedia:[{type:'image',src:'assets/GPG-Slides/pitstop-breakfast.jpg',caption:'Our breakfast selection'}]};
  assert.equal((await save({version:current.version,settings:changed})).status,200);
  let saved=(await query('SELECT data,version FROM pitstop_settings')).rows[0];const legacy={...saved.data};delete legacy.offerIntro;delete legacy.welcomeMedia;delete legacy.offerSections;
  assert.equal((await save({version:saved.version,settings:legacy})).status,200);
  await init(express()).ensureSchema();saved=(await query('SELECT data,version FROM pitstop_settings')).rows[0];assert.equal(saved.data.offerIntro,changed.offerIntro);assert.deepEqual(saved.data.welcomeMedia,changed.welcomeMedia);
  const invalid={...saved.data,welcomeMedia:[{type:'video',src:'javascript:alert(1)',caption:'Invalid'}]};assert.equal((await save({version:saved.version,settings:invalid})).status,400);
  for(const name of ['grill','salad']){const file=await readFile(new URL('../../assets/GPG-Slides/pitstop-'+name+'.mp4',import.meta.url));assert.equal(file.subarray(4,8).toString(),'ftyp');}
 }finally{await new Promise(r=>server.close(r));await db.close();}
});
