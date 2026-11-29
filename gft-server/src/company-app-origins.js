export const companyApps=Object.freeze({
 gpts:{origin:'https://gpts.guvazafamilytrust.com',page:'/gpts-customer-access.html',manifest:'/apps/gpts.webmanifest',pages:['/gpts.html','/gpts-customer-access.html','/gpts-customer.html','/gpts-customer-controls.html','/gpts-exchange-rates.html']},
 pitstop:{origin:'https://gpg.guvazafamilytrust.com',page:'/pitstop-store.html',manifest:'/apps/pitstop.webmanifest',pages:['/pitstop-store.html']}
});
export function installCompanyAppOrigins(app,{enabled=process.env.COMPANY_APPS_ACTIVE==='true'}={}){
 app.get('/api/company-apps',(_req,res)=>res.set('Cache-Control','no-store').json({active:enabled,apps:companyApps}));
 app.use((req,res,next)=>{
  const company=Object.values(companyApps).find(c=>new URL(c.origin).hostname===req.hostname);
  if(company){
   if(req.path.startsWith('/apps/')&&req.path.endsWith('.webmanifest')&&req.path!==company.manifest)return res.sendStatus(404);
   if(req.path==='/'||req.path==='/index.html')return res.redirect(302,company.page);
   if(['/founder.html','/admin.html','/pitstop-manage.html','/gpts-operations.html','/gpts-payments-admin.html','/gpts-founder-manual.html','/company.html','/companies.html','/about.html','/contact.html'].includes(req.path))return res.redirect(302,'https://guvazafamilytrust.com'+req.originalUrl);
  }else if(enabled&&['guvazafamilytrust.com','www.guvazafamilytrust.com'].includes(req.hostname)){
   const destination=Object.values(companyApps).find(c=>c.pages.includes(req.path));
   if(destination)return res.redirect(302,destination.origin+req.originalUrl);
  }
  next();
 });
}
