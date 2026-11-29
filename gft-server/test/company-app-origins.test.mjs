import test from 'node:test';import assert from 'node:assert/strict';import express from 'express';
import {installCompanyAppOrigins} from '../src/company-app-origins.js';
test('company origins isolate installation and retain main-site management without losing verification tokens',async()=>{
 const app=express();app.set('trust proxy',true);installCompanyAppOrigins(app,{enabled:true});app.use((req,res)=>res.json({path:req.path}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const request=(path,host)=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{headers:{'x-forwarded-host':host},redirect:'manual'});
 try{
  const gpts=await request('/gpts-customer-access.html?mode=verify&token=original','guvazafamilytrust.com');assert.equal(gpts.headers.get('location'),'https://gpts.guvazafamilytrust.com/gpts-customer-access.html?mode=verify&token=original');
  assert.equal((await request('/pitstop-store.html','guvazafamilytrust.com')).headers.get('location'),'https://gpg.guvazafamilytrust.com/pitstop-store.html');
  assert.equal((await request('/','gpg.guvazafamilytrust.com')).headers.get('location'),'/pitstop-store.html');
  assert.equal((await request('/apps/gft.webmanifest','gpg.guvazafamilytrust.com')).status,404);
  assert.equal((await request('/apps/pitstop.webmanifest','gpg.guvazafamilytrust.com')).status,200);
  assert.equal((await request('/pitstop-manage.html','gpg.guvazafamilytrust.com')).headers.get('location'),'https://guvazafamilytrust.com/pitstop-manage.html');
  assert.equal((await request('/api/pitstop/public','gpg.guvazafamilytrust.com')).status,200);
  assert.equal((await request('/index.html','guvazafamilytrust.com')).status,200);
 }finally{await new Promise(r=>server.close(r));}
});
test('main company pages are not redirected to unactivated domains',async()=>{
 const app=express();app.set('trust proxy',true);installCompanyAppOrigins(app,{enabled:false});app.use((req,res)=>res.sendStatus(200));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{const base=`http://127.0.0.1:${server.address().port}`;assert.equal((await fetch(base+'/pitstop-store.html',{headers:{'x-forwarded-host':'guvazafamilytrust.com'},redirect:'manual'})).status,200);assert.equal((await(await fetch(base+'/api/company-apps')).json()).active,false);}finally{await new Promise(r=>server.close(r));}
});
