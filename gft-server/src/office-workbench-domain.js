import {z} from 'zod';
export const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
export const cents=v=>{const [a,b='']=v.split('.');return BigInt(a)*100n+BigInt(b.padEnd(2,'0'));};
export const money=v=>`${v/100n}.${String(v%100n).padStart(2,'0')}`;
export const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;});
export const amount=z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/);
export const period=z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
export const kinds={TRUST_EMPLOYMENT:{line:'MANAGEMENT',route:['ROOT_ADMIN','FOUNDER']},TRUST_PAYROLL:{line:'ACCOUNTING',route:['ACCOUNTING','FINANCE','FOUNDER'],money:true},PURCHASE_REQUEST:{line:'MANAGEMENT',route:['MANAGEMENT','FINANCE','FOUNDER'],money:true},BUDGET:{line:'FINANCE',route:['FINANCE','FOUNDER'],money:true},CASH_FORECAST:{line:'FINANCE',route:['FINANCE'],money:true},PAYABLE:{line:'ACCOUNTING',route:['ACCOUNTING','FINANCE','FOUNDER'],money:true},RECEIVABLE:{line:'ACCOUNTING',route:['ACCOUNTING'],money:true},PAYROLL:{line:'ACCOUNTING',route:['ACCOUNTING','FINANCE','FOUNDER'],money:true},PERFORMANCE:{line:'MANAGEMENT',route:['MANAGEMENT']},LEAVE:{route:['SUPERVISOR']},ATTENDANCE:{route:['SUPERVISOR']},HANDOVER:{route:['SUPERVISOR']}};
export const operationInput=z.object({requestId:z.string().uuid(),companyId:z.string().uuid().optional(),kind:z.enum(Object.keys(kinds)),title:z.string().trim().min(2).max(180),date:day,dueDate:day,period,reference:z.string().trim().min(2).max(120),currency:z.string().regex(/^[A-Z]{3}$/).optional(),amount:amount.optional(),description:z.string().trim().min(5).max(4000),documentId:z.string().uuid().optional(),payPeriodStart:day.optional(),payPeriodEnd:day.optional(),payroll:z.array(z.object({employmentId:z.string().uuid(),gross:amount,deductions:amount,deductionItems:z.array(z.object({name:z.enum(['PAYE','AIDS levy','NSSA','NEC','Other']),amount}).strict()).min(1).max(10)}).strict()).min(1).max(200).optional()}).strict();
export function validateOperation(v){
 if(v.date.slice(0,7)!==v.period)fail(400,'The document date must belong to its reporting period.');
 if(kinds[v.kind].money&&(!v.currency||v.amount===undefined||cents(v.amount)<=0n))fail(400,'Enter a positive amount and currency.');
 if(['PAYROLL','TRUST_PAYROLL'].includes(v.kind)){
  if(!v.payroll)fail(400,'Payroll requires employee gross pay and entered deductions.');if(!v.payPeriodStart||!v.payPeriodEnd||v.payPeriodEnd<v.payPeriodStart)fail(400,'Enter a valid payroll start and end date.');
  if(new Set(v.payroll.map(x=>x.employmentId)).size!==v.payroll.length)fail(400,'An employee occurs twice in payroll.');
  let total=0n;for(const row of v.payroll){if(row.deductionItems.reduce((n,x)=>n+cents(x.amount),0n)!==cents(row.deductions))fail(400,'Payroll deduction items must equal total deductions.');if(cents(row.deductions)>cents(row.gross))fail(400,'Deductions exceed gross pay.');total+=cents(row.gross)-cents(row.deductions);}
  if(total!==cents(v.amount))fail(400,'Payroll amount must equal the net total after entered deductions.');
 }else if(v.payroll)fail(400,'Payroll rows belong only on payroll submissions.');
}
export function parseStatement(csv){
 if(typeof csv!=='string'||csv.length>250000)fail(400,'Use a statement CSV under 250 KB.');
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<csv.length;i++){const c=csv[i];if(c==='"'){if(quoted&&csv[i+1]==='"'){cell+='"';i++;}else if(quoted)quoted=false;else if(!cell)quoted=true;else fail(400,'Invalid CSV quoting.');}else if(!quoted&&(c===','||c==='\n')){row.push(cell);cell='';if(c==='\n'){if(row.some(v=>v.trim()))rows.push(row);row=[];}}else if(c!=='\r')cell+=c;}
 if(quoted)fail(400,'CSV has an unclosed quote.');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
 const header=rows.shift()?.map(s=>s.replace(/^\uFEFF/,'').trim().toLowerCase());
 if(JSON.stringify(header)!==JSON.stringify(['date','reference','currency','amount']))fail(400,'CSV headers must be date,reference,currency,amount. Amount is signed: incoming positive, outgoing negative.');
 if(!rows.length||rows.length>500)fail(400,'Import between 1 and 500 statement lines.');
 return rows.map((r,i)=>{
  if(r.length!==4)fail(400,'Invalid statement line '+(i+2));
  const [date,reference,currency,value]=r.map(s=>s.trim());
  if(!day.safeParse(date).success||!reference||reference.length>160||!/^[A-Z]{3}$/.test(currency)||! /^-?\d{1,12}(?:\.\d{1,2})?$/.test(value))fail(400,'Check statement line '+(i+2));
  const negative=value.startsWith('-'),absolute=negative?value.slice(1):value;
  return {date,reference,currency,amount:(negative?'-':'')+money(cents(absolute))};
 });
}
export async function lockPeriod(c,companyId,value){
 await c.query("INSERT INTO office_work_periods(company_id,period) VALUES($1,$2) ON CONFLICT DO NOTHING",[companyId,value]);
 const {rows:[row]}=await c.query('SELECT status FROM office_work_periods WHERE company_id=$1 AND period=$2 FOR UPDATE',[companyId,value]);
 if(row.status==='CLOSED')fail(409,'This office reporting period is closed. Ask Founder to reopen it with a reason.');
}
export const periodSchema=`CREATE TABLE IF NOT EXISTS office_work_periods(company_id UUID NOT NULL,period TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'OPEN',closed_by TEXT,closed_at TIMESTAMPTZ,close_note TEXT,PRIMARY KEY(company_id,period))`;
export function manualFor(a){
 const common=['Upload your own CV, qualifications and supporting documents under My documents. PDF, JPEG and PNG files up to 5 MB are stored privately on the server. A submitted qualification is not verified until an authorised reviewer records a decision.','Open Incoming work for items awaiting your office. Read the supporting document before reviewing. You cannot review your own submission. Use Return with a reason when corrections are needed.','Payments remain under Founder authority. Reviewed or authorised records do not prove payment or settlement. Never treat a payroll proposal, budget or invoice as a wallet credit.','Use Office communications for suggestions or queries. Keep your own office selected; changing the environment does not grant another office’s access. Follow replies in the same case.'];
 const specific=a.line==='MANAGEMENT'?['Use People to link an employee account to a formal employment record in the same company. Names and emails must match; invitations do not create employment contracts.','Prepare purchasing and performance reports. Review leave and attendance for your own team. Use the existing employment register for contracts, amendments and employment reporting.']:a.line==='ACCOUNTING'?['Maintain the company chart of accounts, prepare payables, receivables and payroll proposals using actual approved inputs. Payroll deductions are entered values; no statutory rates are invented.','Import a bank statement using date,reference,currency,amount. Negative amounts are outflows. Match each row to one real ledger entry. Review matches and resolve exceptions; imports do not create ledger money.','Close a company reporting period only after pending records and statement exceptions are resolved and journals balance. Founder can reopen a closed period with a recorded reason.']:a.line==='FINANCE'?['Prepare budgets and cash forecasts. Review funding, purchasing and payroll proposals at the Finance stage before Founder authorisation.','Compare authorised budgets with authorised spending commitments in Reports. These are commitments, not settled payments. Use the existing company ledger for confirmed balances.']:['Submit your documents and qualifications, record attendance, request leave and document a proposed handover. Your manager receives the relevant submission. A handover does not grant another account your permissions.'];
 if(a.founder)specific.unshift('Review final financial requests and approved policy proposals. No request executes a real payment from this workspace. Use existing verified payment and ledger workflows for execution and settlement.');
 common.push('Set your country of residence and preferred salary receiving method under Salary details. Enter only bank or wallet receiving information, never a PIN or password. Details are encrypted, masked in lists and require independent review after each change.','Download a GFT payslip under Payslips once your payroll has been authorised. A payslip marked AUTHORISED is not proof of bank settlement.');
 if(a.kind==='employee'||a.role==='Employee')common[3]='Send work updates to your manager through your employee workspace. For office queries or escalation, contact the assigned manager; an employee account does not open a supervising Admin inbox.';
 return [...specific,...common];
}
