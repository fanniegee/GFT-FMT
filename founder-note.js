(() => {
  'use strict';
  const context = document.currentScript.dataset.office;
  const sections = [
    ['A lasting family foundation', 'I recognised the professional potential, talents and abilities within our family clan. Seeing what our people could achieve inspired me to establish this vision: to bring that potential together through lasting family enterprises and create opportunities for present and future generations. My vision is to build fully operational family companies owned by the Guvaza Family Trust: businesses that serve real customers, create employment, keep reliable accounts and preserve productive assets for the rising generations. The aim is enduring generational wealth, supported by responsible work and stewardship, rather than dependence on occasional gifts.'],
    ['Equal standing, with a clear lineage rule', 'Every verified, eligible beneficiary—male or female—has equal standing and receives the same share in a beneficiary distribution. A Guvaza daughter and her direct biological children qualify equally with other eligible beneficiaries. Her grandchildren do not qualify through her branch. Eligible descendants through the male line continue across generations. Biological lineage must be established through the official registration process; a surname, family-tree entry or reserved GFT ID alone does not establish payout eligibility.'],
    ['How the companies support the family', 'Each participating family company sets apart its designated percentage of monthly net profit for the Trust. Genuine profit must first be verified by the Trust audit team, and the company’s Accounts office must approve its contribution. Company income, net profit, an approved contribution and money actually received by the Trust are distinct records. Family benefits are supported by these recorded contributions, while disciplined reinvestment helps the companies endure.'],
    ['How beneficiary shares work', 'For a distribution authorised through the Founder platform, the amount available for beneficiary sharing is divided equally among the eligible beneficiaries included in that distribution. Equal status does not promise a fixed amount or an automatic monthly payment: the share depends on available funds, the eligible beneficiary count and the Trust’s approval requirements. Approval, execution and confirmed settlement remain separate.'],
    ['Care, knowledge and family connection', 'The Guvaza Geriatric Clinic expresses our commitment to dignified health and elder care, respecting independence and involving families in appropriate support. The GFT Library supports reading, learning, knowledge and the preservation of family stories. GFT.TV provides a place for family information, culture, educational content and connection across generations. These services strengthen the family alongside its companies; access and delivery follow each service’s published arrangements and availability. Beneficiary status alone does not promise that every service is free.'],
    ['Our shared responsibility', 'Beneficiaries and office holders share a duty to protect family records, respect one another, report concerns and preserve Trust resources. Administrators must work within their assigned authority and keep decisions accountable. This note is the foundation of the Founder’s vision: build sound companies, protect equal beneficiary standing within the lineage rules, and pass lasting opportunity to the next generation. It explains the vision; it does not replace the Trust’s governing documents or recorded approval controls.']
  ];
  const style = document.createElement('style');
  style.textContent = '.gft-founder-note{box-sizing:border-box;min-width:0;margin:18px 0;padding:24px;border:1px solid #d8b66c;border-top:5px solid #b98a32;border-radius:18px;background:linear-gradient(125deg,#fff9ec,#fff 60%);color:#30232b;box-shadow:0 6px 20px #3613230b;font-family:Montserrat,Arial,sans-serif}.founder-note-heading{display:flex;align-items:center;gap:16px}.founder-note-heading>div{min-width:0}.founder-note-heading img{width:72px;height:72px;flex:0 0 72px;object-fit:contain;background:#fff;border:1px solid #ead8b7;border-radius:14px;padding:5px;box-sizing:border-box}.gft-founder-note h2{margin:5px 0 12px;color:#7d1d3c;font-size:24px}.gft-founder-note h3{margin:22px 0 8px;color:#7d1d3c;font-size:16px}.gft-founder-note p{font-size:14px;line-height:1.85;margin:8px 0;overflow-wrap:anywhere}.gft-founder-note .founder-eyebrow{font-size:11px;font-weight:700;letter-spacing:.12em;color:#78581e}.gft-founder-note summary{cursor:pointer;padding:12px 0;font-size:14px;font-weight:700;color:#7d1d3c}.gft-founder-note .founder-signature{border-top:1px solid #e7d8be;padding-top:16px;margin-top:20px;font-weight:700}@media(max-width:480px){.gft-founder-note{padding:18px}.gft-founder-note h2{font-size:21px}}';
  document.head.append(style);
  const card = document.createElement('section');
  card.className = 'gft-founder-note'; card.hidden = true;
  card.setAttribute('aria-label', "The Founder's Note");
  function add(parent,tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;parent.append(n);return n;}
  const header=add(card,'div','','founder-note-heading');
  const logo=add(header,'img','');logo.src='/assets/gf_trust.png';logo.alt='Guvaza Family Trust logo';logo.setAttribute('data-trust-logo','');
  const titles=add(header,'div','');add(titles,'div','THE GUVAZA FAMILY TRUST','founder-eyebrow');
  add(titles,'h2',"The Founder's Note");
  add(card,'p','Building enduring family companies, equal opportunity and a foundation for generational wealth.');
  const details=add(card,'details','');add(details,'summary',"Read the Founder's vision");
  for(const [title,text] of sections){add(details,'h3',title);add(details,'p',text);}
  add(details,'p','Fannie Gee · Founder, Guvaza Family Trust','founder-signature');
  function anchor(){return context==='beneficiary'?document.getElementById('view-home')||document.querySelector('.family-shell'):context==='company'?document.getElementById('workspace'):document.getElementById('sec-dashboard');}
  async function eligible(){
    const endpoint=context==='beneficiary'?'/api/beneficiary/me':context==='company'?'/api/company-offices/me':'/api/admin/me';
    const r=await fetch(endpoint,{credentials:'same-origin',cache:'no-store'});if(!r.ok)return false;const v=await r.json();
    if(context==='beneficiary')return v.ok===true&&v.authenticated===true&&Boolean(v.beneficiary);
    if(context==='company')return v.actor?.central===true;
    return v.ok===true&&v.authenticated===true&&Boolean(v.admin)&&!['EMPLOYEE','FOUNDER'].includes(String(v.admin.role||'').trim().toUpperCase())&&Boolean(v.admin.role);
  }
  let busy=false;
  async function refresh(){if(busy||document.hidden)return;busy=true;try{const allowed=await eligible();const target=anchor();if(allowed&&target&&!card.isConnected){const guideRow=context==='beneficiary'?document.getElementById('familyTrustGuides'):null;const intro=context==='beneficiary'?target.querySelector(':scope > .family-intro'):null;if(guideRow)guideRow.prepend(card);else if(intro)intro.after(card);else target.prepend(card);window.dispatchEvent(new Event('gft-branding-updated'));}card.hidden=!allowed;}catch{card.hidden=true;}finally{busy=false;}}
  refresh();const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);
  document.addEventListener('submit',()=>setTimeout(refresh,1200));
  document.addEventListener('click',()=>{if(card.hidden||!card.isConnected)setTimeout(refresh,1200);});
  window.addEventListener('pagehide',()=>{clearInterval(timer);card.hidden=true;});
})();
