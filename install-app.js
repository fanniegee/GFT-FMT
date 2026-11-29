(() => {
  'use strict';
  const app = document.currentScript?.dataset.app;
  const names = {pitstop:'Pitstop Grill',gpts:'GPTS Clients',gft:'Guvaza Family Trust',tv:'GFT.TV',library:'Guvaza Library',clinic:'GGC Clinic'};
  if(!names[app]||!window.isSecureContext)return;
  const companyOrigins={gpts:'https://gpts.guvazafamilytrust.com',pitstop:'https://gpg.guvazafamilytrust.com'};
  const needsSeparate=Boolean(companyOrigins[app]&&location.origin!==companyOrigins[app]);
  let separationReady=false;
  const modern = typeof navigator.install === 'function';
  const android = /Android/i.test(navigator.userAgent);
  const androidEdge = android && /EdgA\//i.test(navigator.userAgent);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const manifest = new URL('/apps/'+app+'.webmanifest',location.href).href;
  const pages={gpts:'/gpts-customer-access.html',pitstop:'/pitstop-store.html',gft:'/index.html',clinic:'/clinic.html',library:'/library.html',tv:'/'};
  const entrance=new URL(pages[app],companyOrigins[app]||location.href);
  const preferenceKey='gft-install-prompt:'+app;
  const preference=()=>{try{return localStorage.getItem(preferenceKey);}catch{return null;}};
  const remember=value=>{try{localStorage.setItem(preferenceKey,value);}catch{}};
  let promptEvent,banner,install,hint,closed=['installed','dismissed'].includes(preference()),busy=false,workerFailed=false;
  function message(text){if(hint){hint.hidden=false;hint.textContent=text;}}
  function remove(reason){if(reason)remember(reason);banner?.remove();banner=null;closed=true;}
  function update(){
    if(!install)return;
    // An installation button is offered only when a real browser method exists.
    install.hidden=needsSeparate?!separationReady:!(modern||promptEvent);
    install.textContent=(needsSeparate?'Open ':'Install ')+names[app]+(needsSeparate?' app':'');
    install.setAttribute('aria-disabled',String(busy));
  }
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();if(needsSeparate)return;promptEvent=event;
    if(!closed){show();update();}
  });
  window.addEventListener('appinstalled',()=>{promptEvent=null;remove('installed');});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/app-worker.js').catch(()=>{
    workerFailed=true;message('App setup could not load. Check your connection and refresh this page.');
  });
  function help(){
    if(needsSeparate){message(separationReady?'Open the separate company app first, then install there. The browser menu on this GFT address refers to the main GFT app.':'The separate company app address is being configured. Do not install from this main GFT page: that installs the GFT app.');return;}
    message(workerFailed?'App setup could not load. Check your connection and refresh.':ios?'In Safari, tap Share, then Add to Home Screen. Enable Open as Web App if offered.':android?'In Chrome, use the browser menu → Add to Home screen → Install. If only Create shortcut is offered, the browser is not offering a full app installation. Stay on this page briefly and interact with it, then check again.':'Use Chrome or Edge’s address-bar install icon, or its menu → Install this page as an app. If already installed, open it from your browser’s Apps list.');
  }
  function show(){
    if(banner||closed)return;
    // Company apps now have independent origins: their standalone window is installed.
    if(standalone&&!needsSeparate){remove('installed');return;}
    banner=document.createElement('aside');banner.className='gft-app-install';
    banner.setAttribute('aria-label',names[app]+' app installation');
    const text=document.createElement('div'),title=document.createElement('strong'),description=document.createElement('p');
    title.textContent='Install '+names[app];
    description.textContent=needsSeparate?'This company app installs from its own website address, separately from GFT.':modern?'Install this app on your device. Your browser will ask you to confirm.':'Install this app from Chrome or Edge. The install button appears when your browser makes installation available.';
    hint=document.createElement('p');hint.hidden=true;hint.setAttribute('role','status');text.append(title,description,hint);
    install=document.createElement('button');install.type='button';install.className='gft-app-install-action';
    install.onclick=async()=>{
      if(busy)return;
      if(needsSeparate){if(separationReady)location.href=entrance.href;return;}
      busy=true;update();
      try{
        if(modern){
          // Invoke immediately during the click, retaining user activation.
          await navigator.install({manifest});
          remove('installed');
        }else if(promptEvent){
          const event=promptEvent;promptEvent=null;update();
          await event.prompt();const result=await event.userChoice;
          if(result.outcome==='accepted')remove('installed');
          else message('Installation was cancelled. You can still use the website.');
        }
      }catch(error){
        message(error.name==='AbortError'?'Installation was cancelled or the browser could not complete it.':error.name==='DataError'?'The browser could not read this app’s installation details. Refresh and try again.':'The browser could not start installation. Use Installation help or try the app’s direct address in Chrome.');
      }finally{busy=false;update();}
    };
    const guidance=document.createElement('button');guidance.type='button';guidance.className='gft-app-later';guidance.textContent='Installation help';guidance.onclick=help;
    banner.append(text,install,guidance);
    if(androidEdge&&!modern&&!needsSeparate){
      const chrome=document.createElement('button');chrome.type='button';chrome.textContent='Open in Chrome';
      chrome.onclick=()=>{location.href='intent://'+entrance.host+entrance.pathname+'#Intent;scheme=https;package=com.android.chrome;end';};banner.append(chrome);
    }else if(!needsSeparate&&standalone&&['gpts','pitstop'].includes(app)){
      const link=document.createElement('a');link.href=entrance.href;link.target='_blank';link.rel='noopener';link.textContent='Open app page in browser';banner.append(link);
    }
    const close=document.createElement('button');close.type='button';close.className='gft-app-later';close.textContent='Not now';close.onclick=()=>remove('dismissed');banner.append(close);document.body.append(banner);update();
    if(workerFailed)message('App setup could not load. Check your connection and refresh this page.');
  }
  if(needsSeparate&&typeof fetch==='function')fetch('/api/company-apps',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(v=>{separationReady=v?.active===true;if(!closed){show();update();if(!separationReady)message('The separate company app address is awaiting activation. Main GFT installation is not offered here.');}}).catch(()=>message('Unable to check the separate app address. Please refresh.'));
  function start(){
    if(standalone&&!needsSeparate){remove('installed');return;}
    if(!needsSeparate&&typeof navigator.getInstalledRelatedApps==='function'){
      navigator.getInstalledRelatedApps().then(apps=>{const found=apps.some(item=>{if(item.platform!=='webapp')return false;try{return new URL(item.url||'',location.href).href===manifest||(item.id&&new URL(item.id,location.href).href===new URL('/apps/'+app,location.href).href);}catch{return false;}});if(found)remove('installed');else show();}).catch(show);
    }else show();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
