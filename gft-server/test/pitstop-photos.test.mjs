import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import express from 'express';
import sharp from 'sharp';
import {PGlite} from '@electric-sql/pglite';
import {installPitstopStore} from '../src/pitstop-store.js';

test('reference photo migration preserves custom photography, prices and availability, and is repeatable',async()=>{
 const db=new PGlite(),run=async(c,s,a=[])=>a.length?c.query(s,a):(await c.exec(s)).at(-1)||{rows:[]},query=(s,a)=>run(db,s,a),withTransaction=fn=>db.transaction(c=>fn({query:(s,a)=>run(c,s,a)}));
 const init=()=>installPitstopStore(express(),{query,withTransaction,getAdmin:async()=>null,getCookie:()=>null,key:''}).ensureSchema();
 try{
  await init();const custom='/api/pitstop/images/'+randomUUID();
  await query("UPDATE pitstop_settings SET data=(data||$1::jsonb)-'stayRoomImage'-'stayLoungeImage' WHERE id=1",[JSON.stringify({restaurantImage:custom,stayImage:'assets/pitstop-stay.svg'})]);
  await query("UPDATE pitstop_products SET price=12.50,available=TRUE,image='assets/pitstop-dining.svg' WHERE category='MEALS'");
  await init();const row=(await query('SELECT data,version FROM pitstop_settings')).rows[0];
  assert.equal(row.data.restaurantImage,custom);assert.equal(row.data.stayImage,'assets/pitstop-stay.jpg');assert.equal(row.data.stayRoomImage,'assets/pitstop-bedroom.jpg');assert.equal(row.data.stayLoungeImage,'assets/pitstop-lounge.jpg');
  const p=(await query("SELECT * FROM pitstop_products WHERE category='MEALS'")).rows[0];assert.equal(p.image,'assets/GPG-Slides/pitstop-dining.jpg');assert.equal(p.price,'12.50');assert.equal(p.available,true);
  await init();assert.equal((await query('SELECT version FROM pitstop_settings')).rows[0].version,row.version);
  const root=fileURLToPath(new URL('../../',import.meta.url));for(const name of ['dining','drinks','pantry','stay','bedroom','lounge']){const meta=await sharp(root+(['dining','drinks'].includes(name)?'assets/GPG-Slides/':'assets/')+'pitstop-'+name+'.jpg').metadata();assert.equal(meta.format,'jpeg');assert.ok(meta.width>=900);}
 }finally{await db.close();}
});
