(() => {
  'use strict';
  const message = text => { document.getElementById('familyGateStatus').textContent=text; };
  let checking=false;
  async function request(path,options={}) {
    const response=await fetch('/api/beneficiary'+path,{cache:'no-store',credentials:'same-origin',...options});
    if(response.status===401){location.replace('beneficiary-login.html');throw Error('Please sign in again.');}
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(data.error||'Unable to check your account. Please refresh.');
    return data;
  }
  async function check(){
    if(checking)return;checking=true;
    try{
      await request('/wallet-access/lock',{method:'POST'});
      if('BroadcastChannel' in window){const channel=new BroadcastChannel('gft-wallet-lock');channel.postMessage('locked');channel.close();}
      await request('/me');message('');
    }catch(error){message(error.message);}finally{checking=false;}
  }
  document.getElementById('familySignOut').addEventListener('click',async()=>{
    try{await request('/logout',{method:'POST'});location.replace('beneficiary-login.html');}catch(error){message(error.message);}
  });
  window.addEventListener('focus',check);
  window.addEventListener('pageshow',event=>{if(event.persisted)check();});
  check();
})();
