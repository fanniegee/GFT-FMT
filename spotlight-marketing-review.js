(() => {
const $=id=>document.getElementById(id),queue=$('queue'),distributionQueue=$('distributionQueue'),notice=$('notice');
const api=async(path,opt={})=>{const r=await fetch(path,{credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},...opt});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Review request failed.');return d};
const node=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
function render(items){queue.replaceChildren();if(!items.length){queue.append(node('div','empty','There are no submitted marketing campaigns awaiting review.'));return}items.forEach(x=>{const c=node('article','card');c.append(node('h2','',x.title),node('div','meta',x.department+' · Submitted '+new Date(x.submitted_at).toLocaleString()),node('p','', 'Objective: '+x.objective),node('p','', 'Audience: '+x.audience),node('p','',x.description),node('p','', 'Channels: '+(x.channels||[]).join(', ')),node('p','', 'Proposed dates: '+(x.start_date||'Not set')+' to '+(x.end_date||'Not set')));(x.assets||[]).forEach(a=>{const p=node('p','asset',a.kind+': '+a.label+' — ');const link=node('a','',a.url);link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';p.append(link);c.append(p)});const note=node('textarea','field');note.rows=3;note.maxLength=2000;note.placeholder='Reviewer note (required for rejection or requested changes)';const actions=node('div','actions');[['Approve','approved','good'],['Request changes','changes_required',''],['Reject','rejected','warn']].forEach(([label,decision,cls])=>{const b=node('button','btn '+cls,label);b.type='button';b.addEventListener('click',async()=>{b.disabled=true;try{await api('/api/spotlight/marketing/review/'+encodeURIComponent(x.campaign_id),{method:'POST',body:JSON.stringify({decision,note:note.value})});notice.textContent='Decision recorded.';await load()}catch(e){notice.textContent=e.message;b.disabled=false}});actions.append(b)});c.append(note,actions);queue.append(c)})}
function renderDistributions(items){
 distributionQueue.replaceChildren();
 if(!items.length){distributionQueue.append(node('div','empty','There are no submitted GFT.TV placements awaiting review.'));return}
 items.forEach(x=>{
  const c=node('article','card');
  c.append(node('h2','',x.campaign_title),node('div','meta',x.channel+' · '+x.publication_title+' · '+new Date(x.submitted_at).toLocaleString()),
   node('p','',x.objective||''),node('p','',x.campaign_description||''));
  (x.assets||[]).forEach(a=>{if(!a.url)return;const p=node('p','asset',a.kind+': '+a.label+' — '),link=node('a','',a.url);link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';p.append(link);c.append(p)});
  const note=node('textarea','field');note.rows=3;note.maxLength=2000;note.placeholder='Note required for rejection or requested changes';
  const actions=node('div','actions');
  [['Approve placement','approved','good'],['Request changes','changes_required',''],['Reject','rejected','warn']].forEach(([label,decision,cls])=>{
   const b=node('button','btn '+cls,label);b.type='button';b.addEventListener('click',async()=>{b.disabled=true;try{
    await api('/api/spotlight/marketing/distribution/review/'+encodeURIComponent(x.distribution_id),{method:'POST',body:JSON.stringify({decision,note:note.value})});
    notice.textContent='Distribution decision recorded.';await load();
   }catch(e){notice.textContent=e.message;b.disabled=false}});
   actions.append(b);
  });
  c.append(note,actions);distributionQueue.append(c);
 });
}
async function load(){
 try{
  const [campaigns,placements]=await Promise.all([api('/api/spotlight/marketing/review'),api('/api/spotlight/marketing/distribution/review')]);
  render(campaigns.items||[]);renderDistributions(placements.items||[]);
 }catch(e){notice.textContent=e.message;queue.replaceChildren(node('div','empty',e.message));distributionQueue.replaceChildren(node('div','empty',e.message))}
}
load();
})();