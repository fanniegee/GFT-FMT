// Seed only untouched invitation deployments; preserve all Founder customisation.
export const CENTRAL_OFFICE_GRANTS=Object.freeze({'Companies Admin':'companies:manage',Accountant:'bookkeeping:manage','Finance Admin':'finances:manage'});
export function invitationDeployment(role,extra={}){
  const grant=CENTRAL_OFFICE_GRANTS[role];
  return {modules:['dashboard'],permissions:grant?[grant]:[],...extra,...(grant?{centralOfficeDefaults:1}:{})};
}
export function needsCentralOfficeDefaults(admin){
  if(!CENTRAL_OFFICE_GRANTS[admin?.role])return false;
  const d=admin.deployment;
  return d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).every(k=>['modules','permissions','tasks','invitationPhone'].includes(k))&&Array.isArray(d.modules)&&d.modules.length===1&&d.modules[0]==='dashboard'&&Array.isArray(d.permissions)&&d.permissions.length===0;
}
export async function ensureCentralOfficeDefaults(admin,withTransaction){
  if(!needsCentralOfficeDefaults(admin))return admin;
  return withTransaction(async c=>{
    const {rows:[fresh]}=await c.query('SELECT role,deployment FROM gft_admin_accounts WHERE admin_id=$1 FOR UPDATE',[admin.admin_id]);
    if(!needsCentralOfficeDefaults(fresh))return {...admin,...fresh};
    const deployment=invitationDeployment(fresh.role,fresh.deployment);
    deployment.permissions=[CENTRAL_OFFICE_GRANTS[fresh.role]];
    await c.query('UPDATE gft_admin_accounts SET deployment=$1::jsonb,updated_at=NOW() WHERE admin_id=$2',[JSON.stringify(deployment),admin.admin_id]);
    await c.query("INSERT INTO gft_admin_audit_events(event_id,admin_id,admin_email,action,details) VALUES($1,$2,$3,'CENTRAL_OFFICE_INVITATION_DEFAULTS',$4::jsonb)",['AUD-OFFICE-'+admin.admin_id,admin.admin_id,admin.email,JSON.stringify({role:fresh.role,permission:CENTRAL_OFFICE_GRANTS[fresh.role]})]);
    return {...admin,role:fresh.role,deployment};
  });
}
