(() => {
 'use strict';
 const $=id=>document.getElementById(id);if(!$('gptsAccountNumber'))return;
 let number=null,loading=false;
 const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
 function amount(value){const n=BigInt(value);const sign=n<0n?'-':'';const absolute=n<0n?-n:n;return sign+(absolute/100n)+'.'+String(absolute%100n).padStart(2,'0');}
 async function api(path){const response=await fetch('/api/gpts-payments/customer/account'+path,{cache:'no-store',credentials:'same-origin'});if(response.status===401){clear();location.replace('gpts-customer-access.html');throw Error('Please sign in.');}const data=await response.json();if(!response.ok||!data.ok)throw Error(data.error||'Unable to load account records.');return data;}
 function clear(){number=null;$('gptsAccountNumber').textContent='Account unavailable';$('gptsAccountHolder').textContent='—';$('gptsCardState').textContent='No card issued';$('copyAccountNumber').disabled=true;$('gptsAccountBalances').replaceChildren();$('gptsAccountReceipts').replaceChildren();}
 async function load(){if(loading)return;loading=true;$('refreshAccount').disabled=true;
  try{const data=await api('');number=data.account.number;$('gptsAccountNumber').textContent=number||'Reference not available';$('gptsAccountHolder').textContent=data.account.customerName;$('copyAccountNumber').disabled=!number;
   $('gptsAccountState').textContent=({RESTRICTED:'Account restricted — contact payments support',IDENTITY_VERIFIED:'Financial identity verified',VERIFICATION_PENDING:'Financial identity verification pending'})[data.account.status]||'Account status unavailable';
   $('gptsCardState').textContent='Awaiting issuer';$('gptsCardNumber').textContent='No card issued';
   $('gptsBankDetails').textContent='Receiving details are not issued. Do not send a bank transfer to your GPTS reference.';
   $('gptsCardDetails').textContent='Your selected design is Graphite Circuit. Visa card issuance requires an approved issuing partner; no card number, expiry or spending facility has been issued.';
   const balances=$('gptsAccountBalances');balances.replaceChildren();
   if(!data.balances.length)balances.append(node('p','No customer funds are recorded.'));
   for(const row of data.balances){const card=node('article','');card.className='gpts-funds-row';card.append(node('strong',row.currency.trim()),node('span','Available: '+amount(row.available_minor)),node('span','Reserved: '+amount(row.reserved_minor)));balances.append(card);}
   const receipts=$('gptsAccountReceipts');receipts.replaceChildren();if(!data.receipts.length)receipts.append(node('p','No confirmed payments yet.'));
   for(const receipt of data.receipts){const summary=receipt.summary,card=node('article','');card.className='gpts-receipt-row';card.append(node('strong','Settled payment · '+receipt.transfer_id),node('p',summary.sourceCurrency+' '+amount(summary.sendMinor)+' → '+summary.receiveCurrency+' '+amount(summary.receiveMinor)),node('small','Provider reference: '+summary.reference+' · '+new Date(receipt.created_at).toLocaleString()));receipts.append(card);}
   $('accountProfileStatus').textContent='Your account records are up to date.';
  }catch(error){clear();$('accountProfileStatus').textContent=error.message;}finally{loading=false;$('refreshAccount').disabled=false;}
 }
 $('refreshAccount').onclick=load;
 $('copyAccountNumber').onclick=async()=>{try{await navigator.clipboard.writeText(number);$('accountProfileStatus').textContent='GPTS reference copied.';}catch{$('accountProfileStatus').textContent='Select and copy the displayed GPTS reference.';}};
 const cell=value=>{let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
 $('gptsStatementForm').onsubmit=async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;
  try{const dates=Object.fromEntries(new FormData(event.currentTarget));if(dates.from&&dates.to&&dates.from>dates.to)throw Error('The start date must not be after the end date.');const query=new URLSearchParams(Object.entries(dates).filter(([,v])=>v));const data=await api('/statement'+(query.size?'?'+query:''));
   const rows=[['GPTS reference','Date','Journal','Transfer','Type','Currency','Bucket','Customer movement']];
   for(const row of data.rows)rows.push([data.accountNumber,row.created_at,row.journal_id,row.transfer_id,row.kind,row.currency,row.balance_bucket,amount(row.customer_movement_minor)]);
   const csv=rows.map(row=>row.map(cell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='GPTS-account-activity.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   $('accountProfileStatus').textContent=data.truncated?'Downloaded the latest 1,000 entries. Narrow the date range for remaining activity.':data.rows.length?'Account activity downloaded.':'No ledger activity in this period. The downloaded file contains the headings only.';
  }catch(error){$('accountProfileStatus').textContent=error.message;}finally{button.disabled=false;}
 };
 window.addEventListener('pagehide',clear);window.addEventListener('pageshow',event=>{if(event.persisted)load();});load();
})();
