import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const catalog=JSON.parse(readFileSync(new URL('./data/trust-guides.json',import.meta.url),'utf8'));
// Exact Trust Admin invitation roles: department-admin.js trustRoles and founder.html inviteRole. Employee excluded.
const roles=new Set(['Trustees','Family Council','Lawyer','Witness',"Founder's Executive Assistant",'Accountant','Secretary','Super Admin','Finance Admin','Companies Admin','Support']);
export function canReadTrustGuides(actor){return Boolean(actor&&roles.has(actor.role));}
export function installTrustGuides(app,{getAuthenticatedAdmin}){
 app.use('/api/trust-guides',async(req,res,next)=>{
  res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
  try{const actor=await getAuthenticatedAdmin(req);if(!actor)return res.status(401).json({ok:false,error:'Sign in with a Trust Admin account.'});if(!canReadTrustGuides(actor))return res.status(403).json({ok:false,error:'Trust Guides are reserved for Trust Admin accounts, excluding employees and individual company offices.'});next();}catch(error){next(error);}
 });
 app.get('/api/trust-guides',(req,res)=>res.json({ok:true,guides:catalog.guides.map(({id,title,summary,version,date,status})=>({id,title,summary,version,date,status}))}));
 app.get('/api/trust-guides/:id',(req,res)=>{const guide=catalog.guides.find(g=>g.id===req.params.id);if(!guide)return res.status(404).json({ok:false,error:'Guide not found.'});res.json({ok:true,guide});});
 app.get('/api/trust-guides/:id/pdf',(req,res,next)=>{const guide=catalog.guides.find(g=>g.id===req.params.id);if(!guide)return res.status(404).json({ok:false,error:'Guide not found.'});res.download(fileURLToPath(new URL('../private/trust-guides/'+guide.id+'.pdf',import.meta.url)),'GFT-'+guide.id+'-foundational-guide-v1.pdf',error=>{if(error)next(error);});});
}
