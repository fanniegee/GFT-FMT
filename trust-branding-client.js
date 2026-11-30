(()=>{
  'use strict';
  const fallback=new URL('/assets/gf_trust.png',location.origin).href;
  let loading=false,timer;
  function source(value){
    if(typeof value!=='string'||!value.trim())return fallback;
    if(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value))return value;
    try{const url=new URL(value.trim(),location.origin+'/');return url.protocol==='https:'||(url.protocol==='http:'&&url.origin===location.origin)?url.href:fallback;}catch{return fallback;}
  }
  function paint(value,name){for(const image of document.querySelectorAll('img[data-trust-logo]')){
    image.style.objectFit='contain';image.alt=(name||'Guvaza Family Trust')+' logo';
    image.onerror=()=>{if(image.src!==fallback)image.src=fallback;else image.style.visibility='hidden';};
    const next=source(value);if(image.src!==next){image.style.visibility='visible';image.src=next;}
  }}
  async function refresh(){if(loading||document.hidden)return;loading=true;try{const r=await fetch('/api/public/trust-branding',{cache:'no-store',credentials:'omit'});if(!r.ok)return;const v=await r.json();if(v.ok)paint(v.logo,v.name);}catch{/* The current official fallback remains available during an outage. */}finally{loading=false;}}
  paint('/assets/gf_trust.png');
  const start=()=>{clearInterval(timer);timer=setInterval(refresh,30000);refresh();};start();
  window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});window.addEventListener('pageshow',event=>{if(event.persisted)start();});window.addEventListener('pagehide',()=>clearInterval(timer));window.addEventListener('gft-branding-updated',refresh);
})();
