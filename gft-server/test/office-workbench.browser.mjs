import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
test('Office workbench forms function on mobile and desktop without exposing other office tools',async t=>{
 const root=fileURLToPath(new URL('../../',import.meta.url)),app=express();
 app.get(['/office-workbench.html','/office-workbench-client.js','/company-office.css','/typography.css','/trust-branding-client.js','/assets/gf_trust.png','/assets/fonts/Montserrat.ttf'],(req,res)=>res.sendFile(req.path.slice(1),{root}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
 t.after(async()=>{await browser.close();await new Promise(r=>server.close(r));});
 const companyId='11111111-1111-4111-8111-111111111111',employmentId='22222222-2222-4222-8222-222222222222';
 for(const scenario of [{office:'employee',width:390,line:null},{office:'trust',width:1280,line:'ACCOUNTING'}]){
  await t.test(scenario.office+' '+scenario.width+'px',async()=>{
   const context=await browser.newContext({viewport:{width:scenario.width,height:950}}),page=await context.newPage(),errors=[],posts=[];let savedSalary=null,failFirst=true;
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());if(url.origin!==base)return route.abort();
    if(!url.pathname.startsWith('/api/'))return route.continue();
    let result={ok:true};
    const path=url.pathname;
    if(path==='/api/public/trust-branding')result={ok:true,logo:'/assets/gf_trust.png',name:'Guvaza Family Trust'};
    else if(path.endsWith('/me'))result={ok:true,actor:{key:scenario.office+':fixture',name:'UI Test Account',role:scenario.line?'Accountant':'Employee',kind:scenario.office,line:scenario.line,central:false,founder:false,companyId:scenario.office==='employee'?companyId:null},manual:['Read your own office guide.','Submit documents and qualifications privately.','Set salary receiving details and follow their review.'],countries:{ZW:{name:'Zimbabwe',methods:['Bank transfer','EcoCash'],currencies:['USD','ZWG']},ZA:{name:'South Africa',methods:['Bank transfer','FNB eWallet'],currencies:['ZAR']}},secureSalaryStorage:true,salary:savedSalary,employment:null,companies:[{company_id:companyId,name:'UI fixture company'}],kinds:scenario.line?['PAYABLE','PAYROLL','RECEIVABLE']:['LEAVE','ATTENDANCE','HANDOVER']};
    else if(path.endsWith('/documents')&&req.method()==='GET')result={ok:true,documents:[]};
    else if(path.endsWith('/documents/upload')){posts.push({path,body:'multipart'});result={ok:true,id:'fixture-document'};}
    else if(path.endsWith('/salary-review'))result={ok:true,destinations:[]};
    else if(path.endsWith('/payslips'))result={ok:true,payslips:[]};
    else if(path.endsWith('/notices'))result={ok:true,emailConfigured:false,notices:[]};
    else if(path.endsWith('/overview'))result={ok:true,companies:[{name:'UI fixture company',officers:0,overdue_tasks:0,submitted_records:0}]};
    else if(path.endsWith('/payroll-employees'))result={ok:true,employees:[{id:employmentId,employee_number:'EMP-001',name:'Test Employee',status:'ACTIVE',salary_status:'VERIFIED',terms_status:'VERIFIED'}]};
    else if(path.endsWith('/salary')&&req.method()==='POST'){const body=req.postDataJSON();posts.push({path,body});savedSalary={residence:body.residence,method:body.method,currency:body.currency,masked:'••••0001',status:'SUBMITTED',version:1};}
    else if(path.endsWith('/operations')&&req.method()==='POST'){posts.push({path,body:req.postDataJSON()});if(failFirst&&scenario.line){failFirst=false;return route.fulfill({status:503,json:{error:'Isolated retry fixture'}});}result={ok:true,id:'fixture-operation'};}
    else if(path.endsWith('/operations'))result={ok:true,operations:[]};
    else return route.fulfill({status:404,json:{error:'Unknown test API '+path}});
    return route.fulfill({json:result});
   });
   await page.goto(base+'/office-workbench.html?office='+scenario.office);
   await page.waitForFunction(()=>document.querySelector('#identity').textContent.includes('recorded'));
   await page.addStyleTag({content:"@font-face{font-family:Montserrat;src:url('/assets/fonts/Montserrat.ttf')}body{font-family:Montserrat,Arial,sans-serif!important}"});
   assert.equal(await page.locator('#salaryCountry').inputValue(),'');
   await page.locator('#salaryCountry').selectOption('ZW');
   const methods=await page.locator('#salaryMethod option').allTextContents();assert.ok(methods.includes('EcoCash'));assert.ok(!methods.includes('FNB eWallet'));
   await page.locator('#salaryMethod').selectOption('Bank transfer');await page.locator('#salaryCurrency').selectOption('USD');
   for(const [name,value] of Object.entries({provider:'Fixture Bank',holder:'Test Employee',number:'TEST-ACCOUNT-0001',branch:'Test branch'}))await page.locator('#salaryForm [name='+name+']').fill(value);
   await page.locator('#salaryForm [name=consent]').check();await page.locator('#salaryForm button').click();
   await page.waitForFunction(()=>document.querySelector('#salarySummary').textContent.includes('0001'));
   assert.ok(!await page.locator('#salarySummary').textContent().then(s=>s.includes('TEST-ACCOUNT-0001')));
   const form=page.locator('#operationForm');
   if(scenario.line){await page.locator('#companySelect').selectOption(companyId);await page.locator('#operationKind').selectOption('PAYROLL');await page.locator('#loadPayrollRoster').click();await page.getByRole('button',{name:'Add to payroll',exact:true}).click();await form.locator('[name=payrollRows]').fill('EMP-001,1000.00,60.00,1.80,31.50,4.00,2.70');await form.locator('[name=payPeriodStart]').fill('2026-11-01');await form.locator('[name=payPeriodEnd]').fill('2026-11-30');await form.locator('[name=currency]').fill('USD');await form.locator('[name=amount]').fill('900.00');}
   else {assert.equal(await page.locator('#accounts').isVisible(),false);assert.equal(await page.locator('#people').isVisible(),false);assert.equal(await page.locator('#legal').isVisible(),false);}
   for(const [name,value] of Object.entries({title:'Test work request',date:'2026-11-30',period:'2026-11',dueDate:'2026-12-10',reference:'UI-FIXTURE-001',description:'Isolated browser workflow fixture'}))await form.locator('[name='+name+']').fill(value);
   await form.getByRole('button',{name:'Submit to the review workflow',exact:true}).click();
   if(scenario.line){await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Isolated retry'));await form.getByRole('button',{name:'Submit to the review workflow',exact:true}).click();}
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Saved successfully'));
   const ops=posts.filter(p=>p.path.endsWith('/operations'));assert.equal(ops.length,scenario.line?2:1);
   if(scenario.line){assert.equal(ops[0].body.requestId,ops[1].body.requestId);assert.equal(ops[0].body.payroll[0].employmentId,employmentId);assert.equal(ops[0].body.payroll[0].deductions,'100.00');assert.equal(await page.locator('#payrollRowsLabel').isVisible(),false);}
   assert.deepEqual(errors,[]);
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1);assert.equal(overflow,false,'Page must fit its viewport');
   if(process.env.OFFICE_SCREENSHOT_DIR)await page.screenshot({path:process.env.OFFICE_SCREENSHOT_DIR+'/office-workbench-'+scenario.width+'.png',fullPage:true});
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));assert.equal(await page.locator('#salaryForm [name=number]').inputValue(),'');
   await context.close();
  });
 }
});
