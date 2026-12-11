import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {createGptsCustomers} from '../src/gpts-customers.js';
import {installGptsPayments,corridors} from '../src/gpts-payments.js';
import {parseReport} from '../src/gpts-exchange-rates.js';

test('existing country and currency constraints upgrade without losing records; Malawi remains awaiting provider',async()=>{
 const db=new PGlite();
 const run=async(c,s,a=[])=>a.length?c.query(s,a):(await c.exec(s)).at(-1)||{rows:[]};
 const query=(s,a)=>run(db,s,a),withTransaction=fn=>db.transaction(c=>fn({query:(s,a)=>run(c,s,a)}));
 const init=async()=>{const customers=createGptsCustomers({query,withTransaction});await customers.ensureSchema();const payments=installGptsPayments(express(),{query,withTransaction,ensureCustomers:customers.ensureSchema});await payments.ensureSchema();};
 try{
  await init();
  const id=randomUUID();
  await query("INSERT INTO gpts_customers(customer_id,email,full_name,password_hash,country,service) VALUES($1,'existing@isolated.test','Existing Customer','isolated-test-hash','ZW','BOTH')",[id]);
  await db.exec("ALTER TABLE gpts_customers DROP CONSTRAINT gpts_customers_country_check; ALTER TABLE gpts_customers ADD CONSTRAINT gpts_customers_country_check CHECK(country IN('ZW','ZA','BW','ZM','MZ')); ALTER TABLE gpts_payment_instructions DROP CONSTRAINT gpts_payment_instructions_currency_check; ALTER TABLE gpts_payment_instructions ADD CONSTRAINT gpts_payment_instructions_currency_check CHECK(currency IN('USD','ZWG','ZAR','BWP','ZMW','MZN'));");
  await init();
  assert.equal((await query('SELECT customer_id FROM gpts_customers')).rows[0].customer_id,id);
  const migratedAccount=(await query('SELECT account_number FROM gpts_client_accounts WHERE customer_id=$1',[id])).rows[0];
  assert.match(migratedAccount.account_number,/^GPTS-\d{14}$/,'existing customers receive a permanent internal reference during migration');
  assert.equal(BigInt(migratedAccount.account_number.slice(5))%97n,1n,'migration uses the same account-reference checksum');
  await init();
  assert.equal((await query('SELECT account_number FROM gpts_client_accounts WHERE customer_id=$1',[id])).rows[0].account_number,migratedAccount.account_number,'schema re-entry does not replace an existing reference');
  await query("INSERT INTO gpts_customers(customer_id,email,full_name,password_hash,country,service) VALUES($1,'malawi@isolated.test','Malawi Customer','isolated-test-hash','MW','PAYMENTS')",[randomUUID()]);
  await query("INSERT INTO gpts_payment_instructions(instruction_id,customer_id,client_request_id,payload_hash,corridor_id,currency,amount,recipient_name,payout_method) VALUES($1,$2,$3,'isolated','MW-ZW','MWK',100,'Recipient','BANK')",[randomUUID(),id,randomUUID()]);
  await assert.rejects(query("UPDATE gpts_customers SET country='XX' WHERE customer_id=$1",[id]));
  const routes=(await query("SELECT * FROM gpts_payment_corridors WHERE corridor_id IN('ZW-MW','MW-ZW')")).rows;
  assert.equal(routes.length,2);assert.ok(routes.every(r=>r.status==='AWAITING_PROVIDER'));assert.equal(corridors.length,30);
 }finally{await db.close();}
});

test('MWK official rows are preserved, absent rows allowed, malformed and duplicate rows rejected',()=>{
 const text='CURRENCY INDICES BID ASK MID RATE BID RATE ASK RATE MID RATE\nINTERBANK RATE\nUSD 1 1 1 25 27 26\nZAR 17 19 18 1 3 2\nBWP 1 3 2 1 3 2\nZMW/ZMK 20 22 21 1 3 2\nMZN/MET 60 64 62 1 3 2\nNovember 27, 2026';
 assert.equal(parseReport(text,'2026-11-27').length,5);
 const row='\nMWK 1700 1800 1750 1 3 2';
 assert.equal(parseReport(text+row,'2026-11-27').at(-1).bid,'1700');
 assert.throws(()=>parseReport(text+row+row,'2026-11-27'));
 assert.throws(()=>parseReport(text+'\nMWK unavailable','2026-11-27'));
});

test('Founder manual uses the actual protected route: unauthenticated redirect, Admin forbidden, Founder allowed without caching',async()=>{
 const source=await readFile(new URL('../src/server.js',import.meta.url),'utf8');
 const start=source.indexOf("app.get(['/gpts-payments-admin.html','/gpts-founder-manual.html'],");
 assert.ok(start>=0);const block=source.slice(start,source.indexOf('app.get(publicFiles',start));
 const app=express();
 new Function('app','getAuthenticatedAdmin',block)(app,async req=>req.get('x-role')?{role:req.get('x-role')}:null);
 app.get('/gpts-founder-manual.html',(_req,res)=>res.send('manual'));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{const url=`http://127.0.0.1:${server.address().port}/gpts-founder-manual.html`;
 assert.equal((await fetch(url,{redirect:'manual'})).status,302);
 assert.equal((await fetch(url,{headers:{'x-role':'SUPER ADMIN'}})).status,403);
 const result=await fetch(url,{headers:{'x-role':'FOUNDER'}});assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'no-store');
 }finally{await new Promise(r=>server.close(r));}
});
