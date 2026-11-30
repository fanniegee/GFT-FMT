export function installTrustBranding(app,{query}) {
  app.get('/api/public/trust-branding',async(_req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      const row=(await query("SELECT config_value->>'logo' AS logo,config_value->>'name' AS name,version FROM configuration WHERE config_key='public_site' LIMIT 1")).rows[0];
      if(!row)return res.status(404).json({ok:false,error:'Trust branding has not been configured.'});
      return res.json({ok:true,logo:row.logo||'',name:row.name||'Guvaza Family Trust',version:row.version});
    }catch{return res.status(503).json({ok:false,error:'Trust branding is temporarily unavailable.'});}
  });
}
