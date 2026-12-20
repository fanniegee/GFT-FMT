import { invitationDeployment } from './central-office-defaults.js';
import { randomBytes } from 'node:crypto';
import rateLimit from 'express-rate-limit';

export function installDepartmentAdmin(app, services) {
  const { query, withTransaction, getAuthenticatedAdmin, getCookie, sha256, createPasswordHash, verifyPassword, deliverInvitation } = services;
  const departments = ['tv', 'spotlight', 'library', 'trust'];
  const trustRoles = new Set(['Trustees','Family Council','Lawyer','Witness',"Founder's Executive Assistant",'Accountant','Secretary','Employee','Super Admin','Finance Admin','Companies Admin','Support']);
  const authorOfficeDefinitions = {
    editorial:{name:'Editorial Office',roles:['Editorial Director','Senior Editor','Developmental Editor','Manuscript Editor','Acquisitions Editor'],capabilities:['manuscript.read','editorial.review','editorial.comment','editorial.recommend_changes']},
    language:{name:'Language & Proofreading Office',roles:['Language Director','Copy Editor','Proofreader','Language Specialist','Style Editor'],capabilities:['manuscript.read','language.edit','proofreading.review','style.check','language.recommend_changes']},
    research:{name:'Research & Verification Office',roles:['Research Director','Research Analyst','Fact-Checker','Reference Specialist','Rights & Permissions Officer'],capabilities:['research.read','research.verify','fact_check','references.review','rights.flag']},
    design:{name:'Design & Production Office',roles:['Creative Director','Book Cover Designer','Book Interior Designer','Typesetter','Production Specialist'],capabilities:['production.brief.read','cover.design','interior.layout','typesetting.prepare','production.recommend_changes']},
    publishing_qa:{name:'Publishing & Quality Assurance Office',roles:['Publishing Director','Publishing Manager','QA Officer','Compliance Officer','Distribution Coordinator','Publishing Records Administrator'],capabilities:['publishing.checklist','quality.review','compliance.flag','publishing.records.read','distribution.prepare','library.publish.final']}
  };
  const base = '/api/staff-admin/:department';
  const cookieName = department => 'gft_department_session_' + department;
  const secret = () => randomBytes(32).toString('base64url');
  let schema;
  const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: true, legacyHeaders: false });

  function route(method, suffix, handler) {
    const middleware = ['/login', '/accept', '/office-accept'].includes(suffix) ? [authLimit] : [];
    app[method](base + suffix, ...middleware, async (req, res) => {
      const { department } = req.params;
      if (!departments.includes(department)) return res.sendStatus(404);
      if (method === 'post' && !req.is('application/json')) return res.sendStatus(415);
      res.set('Cache-Control', 'no-store');
      try {
        schema ??= withTransaction(async client => {
          await client.query("CREATE TABLE IF NOT EXISTS gft_department_staff (id TEXT PRIMARY KEY, department TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL , password_hash TEXT, invite_hash TEXT UNIQUE, invite_expires TIMESTAMPTZ, invited_by TEXT NOT NULL, UNIQUE (department,email)); CREATE TABLE IF NOT EXISTS gft_department_sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES gft_department_staff ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL)");
          await client.query("ALTER TABLE gft_department_staff ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS invitation_notes TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS invitation_delivery JSONB NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE', ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()");
          await client.query("ALTER TABLE gft_department_staff DROP CONSTRAINT IF EXISTS gft_department_staff_role_check");
          await client.query("CREATE TABLE IF NOT EXISTS gft_department_audit_events (event_id TEXT PRIMARY KEY, department TEXT NOT NULL, actor_id TEXT NOT NULL, actor_email TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, target_id TEXT, details JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
          await client.query("CREATE INDEX IF NOT EXISTS gft_department_audit_department_idx ON gft_department_audit_events(department, created_at DESC)");
          await client.query("CREATE INDEX IF NOT EXISTS gft_department_staff_status_idx ON gft_department_staff(department, status, role)");
          await client.query("CREATE TABLE IF NOT EXISTS gft_admin_password_resets (admin_id TEXT PRIMARY KEY REFERENCES gft_admin_accounts(admin_id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL)");
          await client.query("CREATE TABLE IF NOT EXISTS spotlight_author_office_invites (id TEXT PRIMARY KEY, workroom_scope TEXT NOT NULL DEFAULT 'AUTHOR_WORKROOM_01' CHECK (workroom_scope = 'AUTHOR_WORKROOM_01'), office_key TEXT NOT NULL CHECK (office_key IN ('editorial','language','research','design','publishing_qa')), office_name TEXT NOT NULL, role_title TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', assigned_work TEXT NOT NULL DEFAULT '', invitation_notes TEXT NOT NULL DEFAULT '', capabilities JSONB NOT NULL DEFAULT '[]'::jsonb, password_hash TEXT, invite_hash TEXT UNIQUE, invite_expires TIMESTAMPTZ, invited_by TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING', invitation_delivery JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), activated_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (office_key,email))");
          await client.query("CREATE INDEX IF NOT EXISTS spotlight_author_office_invites_scope_idx ON spotlight_author_office_invites(workroom_scope, office_key, status, created_at DESC)");
          await client.query("CREATE TABLE IF NOT EXISTS spotlight_author_office_sessions (token_hash TEXT PRIMARY KEY, appointment_id TEXT NOT NULL REFERENCES spotlight_author_office_invites(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL)");
          await client.query("CREATE INDEX IF NOT EXISTS spotlight_author_office_sessions_expiry_idx ON spotlight_author_office_sessions(expires_at)");
        }).catch(error => {
          schema = undefined;
          throw error;
        });
        await schema;
        return await handler(req, res, department);
      } catch (error) {
        console.error('Department admin request failed', error.code || error.name);
        return res.status(500).json({ error: 'Unable to complete the department administration request.' });
      }
    });
  }

  async function current(req, department) {
    const session = getCookie(req, cookieName(department));
    if (!session) return null;
    const result = await query(
      `SELECT a.id, a.name, a.email, a.role FROM gft_department_sessions s JOIN gft_department_staff a ON a.id = s.staff_id WHERE s.token_hash = $1 AND s.expires_at > NOW() AND a.department = $2 AND a.status = 'ACTIVE'`,
      [sha256(session), department]
    );
    return result.rows[0] || null;
  }

  async function authority(req, department) {
    const admin = await getAuthenticatedAdmin(req);
    const staff = await current(req, department);
    const grant = 'INVITE_' + department.toUpperCase() + '_SUPER_ADMIN';
    const canInviteSuperAdmin = String(admin?.role).toUpperCase() === 'FOUNDER'
      || (department !== 'spotlight' && Array.isArray(admin?.deployment?.permissions) && admin.deployment.permissions.includes(grant));
    const canInviteAdmin = staff?.role === 'SUPER_ADMIN' ||
      (department === 'spotlight' && String(admin?.role).toUpperCase() === 'FOUNDER');
    return { staff, admin, canInviteSuperAdmin, canInviteAdmin };
  }

  route('get', '/me', async (req, res, department) => {
    const { staff, admin, canInviteSuperAdmin, canInviteAdmin } = await authority(req, department);
    return res.json({ staff, canInviteSuperAdmin, canInviteAdmin, canReviewPublishing: department === 'spotlight' && staff?.role === 'SUPER_ADMIN', founder: String(admin?.role).toUpperCase() === 'FOUNDER' });
  });

  async function dashboardActor(req, res, department) {
    if (department === 'trust') { res.sendStatus(404); return null; }
    const { staff, admin } = await authority(req, department);
    const founder = String(admin?.role).toUpperCase() === 'FOUNDER';
    if (!founder && staff?.role !== 'SUPER_ADMIN') {
      res.status(staff ? 403 : 401).json({ error: staff ? 'Department Super Admin access is required.' : 'Sign in with an authorised department account.' });
      return null;
    }
    return { staff, admin, founder, actorId: founder ? admin.admin_id : staff.id, actorEmail: founder ? admin.email : staff.email };
  }

  async function tableExists(table) {
    const result = await query('SELECT to_regclass($1) AS name', ['public.' + table]);
    return Boolean(result.rows[0]?.name);
  }

  async function safeCount(table, where = '', params = []) {
    if (!await tableExists(table)) return 0;
    const result = await query('SELECT COUNT(*)::int AS count FROM ' + table + (where ? ' WHERE ' + where : ''), params);
    return Number(result.rows[0]?.count || 0);
  }

  route('get', '/dashboard', async (req, res, department) => {
    const actor = await dashboardActor(req, res, department);
    if (!actor) return;
    const [team, active, pendingInvitations, suspended] = await Promise.all([
      safeCount('gft_department_staff', 'department = $1', [department]),
      safeCount('gft_department_staff', "department = $1 AND status = 'ACTIVE' AND password_hash IS NOT NULL", [department]),
      safeCount('gft_department_staff', 'department = $1 AND password_hash IS NULL AND invite_hash IS NOT NULL AND invite_expires > NOW()', [department]),
      safeCount('gft_department_staff', "department = $1 AND status <> 'ACTIVE' AND password_hash IS NOT NULL", [department])
    ]);
    const metrics = {};
    if (department === 'spotlight') {
      const [profiles, submitted, approved, collaborations, listings, campaigns, distributions, events] = await Promise.all([
        safeCount('spotlight_profiles', "status = 'published'"),
        safeCount('spotlight_publications', "status IN ('submitted','changes_required')"),
        safeCount('spotlight_publications', "status = 'approved'"),
        safeCount('spotlight_collaborations', "status IN ('pending','accepted')"),
        safeCount('spotlight_marketplace_listings', "status = 'active'"),
        safeCount('spotlight_marketing_campaigns', "status IN ('draft','submitted','approved','scheduled','active','completed')"),
        safeCount('spotlight_marketing_distributions', "status = 'approved'"),
        safeCount('spotlight_marketing_analytics_events')
      ]);
      Object.assign(metrics, { publishedCreatorProfiles: profiles, publicationsAwaitingReview: submitted, approvedPublications: approved, activeCollaborations: collaborations, activeMarketplaceListings: listings, marketingCampaigns: campaigns, approvedDistributions: distributions, recordedChannelEvents: events });
    } else if (department === 'library') {
      const [readers, readingRecords, newsletterSubscribers, publishedWorks, submittedWorks] = await Promise.all([
        safeCount('gft_library_members'),
        safeCount('gft_library_reading'),
        safeCount('gft_library_newsletter'),
        safeCount('spotlight_publications', "destination = 'library' AND status = 'approved'"),
        safeCount('spotlight_publications', "destination = 'library' AND status IN ('submitted','changes_required')")
      ]);
      Object.assign(metrics, { readerAccounts: readers, savedReadingRecords: readingRecords, newsletterSubscribers, publishedWorks, worksAwaitingReview: submittedWorks });
    } else if (department === 'tv') {
      const [approvedWorks, submittedWorks, approvedDistributions, channelEvents] = await Promise.all([
        safeCount('spotlight_publications', "destination = 'tv' AND status = 'approved'"),
        safeCount('spotlight_publications', "destination = 'tv' AND status IN ('submitted','changes_required')"),
        safeCount('spotlight_marketing_distributions', "status = 'approved'"),
        safeCount('spotlight_marketing_analytics_events')
      ]);
      Object.assign(metrics, { approvedTVPublications: approvedWorks, publicationsAwaitingReview: submittedWorks, approvedChannelPlacements: approvedDistributions, recordedViewingEvents: channelEvents });
    }
    let channelBreakdown = [];
    let eventBreakdown = [];
    if (await tableExists('spotlight_marketing_distributions') && await tableExists('spotlight_marketing_analytics_events')) {
      const result = await query(`SELECT d.channel, COUNT(DISTINCT d.distribution_id)::int AS placements,
        COUNT(e.event_id) FILTER (WHERE e.event_type = 'impression')::int AS impressions,
        COUNT(e.event_id) FILTER (WHERE e.event_type = 'play')::int AS plays,
        COUNT(e.event_id) FILTER (WHERE e.event_type = 'complete')::int AS completions,
        COUNT(e.event_id) FILTER (WHERE e.event_type = 'click')::int AS clicks
        FROM spotlight_marketing_distributions d
        LEFT JOIN spotlight_marketing_analytics_events e ON e.distribution_id = d.distribution_id
        WHERE d.status = 'approved' GROUP BY d.channel ORDER BY d.channel`);
      channelBreakdown = result.rows;
    }
    if (await tableExists('spotlight_marketing_analytics_events')) {
      const result = await query('SELECT event_type, COUNT(*)::int AS count FROM spotlight_marketing_analytics_events GROUP BY event_type ORDER BY event_type');
      eventBreakdown = result.rows;
    }
    const activity = await query('SELECT event_id, actor_email, action, target_id, details, created_at FROM gft_department_audit_events WHERE department = $1 ORDER BY created_at DESC LIMIT 12', [department]);
    return res.json({ ok: true, department, actor: { name: actor.founder ? actor.admin.name : actor.staff.name, email: actor.actorEmail, role: actor.founder ? 'FOUNDER' : actor.staff.role }, permissions: { founder: actor.founder, manageTeam: true, inviteSuperAdmin: actor.founder }, team: { total: team, active, pendingInvitations, suspended }, metrics, channelBreakdown, eventBreakdown, activity: activity.rows });
  });

  route('get', '/team', async (req, res, department) => {
    const actor = await dashboardActor(req, res, department);
    if (!actor) return;
    const result = await query("SELECT id, name, email, role, phone, status, invited_by, invitation_delivery, invite_expires, (password_hash IS NOT NULL) AS activated, created_at, updated_at FROM gft_department_staff WHERE department = $1 ORDER BY CASE role WHEN 'SUPER_ADMIN' THEN 0 ELSE 1 END, name", [department]);
    return res.json({ ok: true, members: result.rows });
  });

  route('post', '/team/:id/status', async (req, res, department) => {
    const actor = await dashboardActor(req, res, department);
    if (!actor) return;
    const id = String(req.params.id || '').trim();
    const active = req.body?.active;
    if (!id || typeof active !== 'boolean') return res.status(400).json({ error: 'Choose a valid team member and status.' });
    const changed = await withTransaction(async client => {
      const { rows: [target] } = await client.query('SELECT id, email, role, status FROM gft_department_staff WHERE id = $1 AND department = $2 FOR UPDATE', [id, department]);
      if (!target) return { error: 'Team member not found.', status: 404 };
      if (target.id === actor.actorId) return { error: 'You cannot suspend your own account.', status: 409 };
      if (!actor.founder && target.role !== 'ADMIN') return { error: 'Department Super Admins cannot change another Super Admin account.', status: 403 };
      if (target.status === (active ? 'ACTIVE' : 'SUSPENDED')) return { ok: true, unchanged: true };
      await client.query('UPDATE gft_department_staff SET status = $1, updated_at = NOW() WHERE id = $2', [active ? 'ACTIVE' : 'SUSPENDED', id]);
      if (!active) await client.query('DELETE FROM gft_department_sessions WHERE staff_id = $1', [id]);
      await client.query('INSERT INTO gft_department_audit_events(event_id, department, actor_id, actor_email, action, target_id, details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        ['DEA-' + secret(), department, actor.actorId, actor.actorEmail, active ? 'STAFF_REACTIVATED' : 'STAFF_SUSPENDED', id, JSON.stringify({ email: target.email, role: target.role })]);
      return { ok: true };
    });
    return changed.error ? res.status(changed.status).json({ error: changed.error }) : res.json(changed);
  });

  route('post', '/team/:id/revoke-invitation', async (req, res, department) => {
    const actor = await dashboardActor(req, res, department);
    if (!actor) return;
    const id = String(req.params.id || '').trim();
    const revoked = await withTransaction(async client => {
      const { rows: [target] } = await client.query('SELECT id, email, role FROM gft_department_staff WHERE id = $1 AND department = $2 AND password_hash IS NULL AND invite_hash IS NOT NULL FOR UPDATE', [id, department]);
      if (!target) return { error: 'Pending invitation not found.', status: 404 };
      if (!actor.founder && target.role !== 'ADMIN') return { error: 'Only the Founder can revoke a pending Super Admin invitation.', status: 403 };
      await client.query('DELETE FROM gft_department_staff WHERE id = $1', [id]);
      await client.query('INSERT INTO gft_department_audit_events(event_id, department, actor_id, actor_email, action, target_id, details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        ['DEA-' + secret(), department, actor.actorId, actor.actorEmail, 'STAFF_INVITATION_REVOKED', id, JSON.stringify({ email: target.email, role: target.role })]);
      return { ok: true };
    });
    return revoked.error ? res.status(revoked.status).json({ error: revoked.error }) : res.json(revoked);
  });

  route('get', '/audit', async (req, res, department) => {
    const actor = await dashboardActor(req, res, department);
    if (!actor) return;
    const result = await query('SELECT event_id, actor_email, action, target_id, details, created_at FROM gft_department_audit_events WHERE department = $1 ORDER BY created_at DESC LIMIT 100', [department]);
    return res.json({ ok: true, events: result.rows });
  });

  route('post', '/delegation', async (req, res, department) => {
    if (department === 'trust') return res.sendStatus(404);
    const actor = await getAuthenticatedAdmin(req);
    if (String(actor?.role).toUpperCase() !== 'FOUNDER') return res.sendStatus(403);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const enabled = req.body?.enabled;
    if (!email || typeof enabled !== 'boolean') return res.sendStatus(400);
    const grant = 'INVITE_' + department.toUpperCase() + '_SUPER_ADMIN';
    const updated = await withTransaction(async client => {
      const result = await client.query(
        "SELECT admin_id, deployment FROM gft_admin_accounts WHERE LOWER(email) = $1 AND UPPER(role) <> 'FOUNDER' FOR UPDATE",
        [email]
      );
      if (result.rows.length !== 1) return false;
      const target = result.rows[0];
      const deployment = target.deployment || {};
      const permissions = Array.isArray(deployment.permissions) ? deployment.permissions.filter(value => value !== grant) : [];
      if (enabled) permissions.push(grant);
      await client.query('UPDATE gft_admin_accounts SET deployment = $1::jsonb, updated_at = NOW() WHERE admin_id = $2',
        [JSON.stringify({ ...deployment, permissions }), target.admin_id]);
      await client.query(
        'INSERT INTO gft_admin_audit_events (event_id, admin_id, admin_email, action, details) VALUES ($1,$2,$3,$4,$5::jsonb)',
        ['AUD-' + secret(), actor.admin_id, actor.email, 'DEPARTMENT_INVITE_AUTHORITY_CHANGED',
          JSON.stringify({ department, targetAdminId: target.admin_id, enabled })]
      );
      return true;
    });
    return updated ? res.json({ ok: true }) : res.status(404).json({ error: 'Trust Admin account not found.' });
  });

  route('post', '/invitations', async (req, res, department) => {
    const { staff, admin, canInviteSuperAdmin, canInviteAdmin } = await authority(req, department);
    const role = req.body?.role;
    if (department === 'trust') {
      if (String(admin?.role).toUpperCase() !== 'FOUNDER') return res.sendStatus(403);
      if (!trustRoles.has(role)) return res.status(400).json({ error: 'Choose a valid Trust role.' });
    }
    const inviter = department === 'trust' ? admin.admin_id : role === 'SUPER_ADMIN' && canInviteSuperAdmin ? admin.admin_id
      : role === 'ADMIN' && canInviteAdmin ? (staff?.role === 'SUPER_ADMIN' ? staff.id : admin.admin_id) : null;
    if (!inviter) return res.status(403).json({ error: 'Invitation authority is required.' });
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    if (!name || name.length > 180 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid name and email.' });
    }
    if (department === 'trust' && (await query('SELECT 1 FROM gft_admin_accounts WHERE LOWER(email) = $1', [email])).rows.length) {
      return res.status(409).json({ error: 'A Trust Admin account already exists for this email.' });
    }
    if (department === 'spotlight' && (await query("SELECT 1 FROM gft_admin_accounts WHERE LOWER(email) = $1 AND UPPER(role) <> 'FOUNDER'", [email])).rows.length) {
      return res.status(409).json({ error: 'Trust Admin accounts cannot be invited into Spotlight Studio.' });
    }
    const phone = String(req.body?.phone || '').trim();
    const notes = String(req.body?.notes || '').trim();
    if ((phone && !/^\+[1-9]\d{7,14}$/.test(phone)) || notes.length > 2000 || (department === 'trust' && !phone)) {
      return res.status(400).json({error:'Enter a WhatsApp number with country code (for example +263...) and notes of at most 2000 characters.'});
    }
    const invitation = secret();
    const result = await query(
      "INSERT INTO gft_department_staff (id, department, email, name, role, invite_hash, invite_expires, invited_by,phone,invitation_notes,invitation_delivery) VALUES ($1,$2,$3,$4,$5,$6,NOW() + INTERVAL '48 hours',$7,$8,$9,'{}'::jsonb) ON CONFLICT (department,email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, invite_hash = EXCLUDED.invite_hash, invite_expires = EXCLUDED.invite_expires, invited_by = EXCLUDED.invited_by, phone = EXCLUDED.phone, invitation_notes = EXCLUDED.invitation_notes, invitation_delivery = '{}'::jsonb WHERE gft_department_staff.password_hash IS NULL AND gft_department_staff.role = EXCLUDED.role RETURNING id",
      [secret(), department, email, name, role, sha256(invitation), inviter, phone, notes]
    );
    if (!result.rows.length) return res.status(409).json({ error: 'An account or invitation already exists for this email.' });
    const path = (department === 'trust' ? '/admin.html#invite=' : '/staff-admin.html?department=' + department + '#invite=') + invitation;
    let delivery;
    try { delivery = await deliverInvitation({email,phone,name,role,notes,path}); }
    catch { delivery = {email:{status:'FAILED'},whatsapp:{status:'FAILED'}}; }
    await query('UPDATE gft_department_staff SET invitation_delivery=$1::jsonb WHERE id=$2 AND invite_hash=$3',
      [JSON.stringify(delivery),result.rows[0].id,sha256(invitation)]);
    if (department !== 'trust') {
      const actorId = staff?.id || admin?.admin_id || inviter;
      const actorEmail = staff?.email || admin?.email || '';
      await query('INSERT INTO gft_department_audit_events(event_id, department, actor_id, actor_email, action, target_id, details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        ['DEA-' + secret(), department, actorId, actorEmail, 'STAFF_INVITATION_CREATED', result.rows[0].id,
          JSON.stringify({ email, name, role, delivery })]);
    }
    return res.status(201).json({ path, delivery });
  });


  // Dedicated WORKROOM 01 appointment authentication is separate from Spotlight employee accounts.
  const officeCookieName = 'gft_spotlight_author_office_session';
  function officeCookieOptions() {
    return { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' };
  }
  async function currentAuthorOffice(req) {
    const token = getCookie(req, officeCookieName);
    if (!token) return null;
    const result = await query(
      `SELECT a.id,a.office_key,a.office_name,a.role_title,a.name,a.email,a.assigned_work,a.invitation_notes,a.capabilities,a.status
       FROM spotlight_author_office_sessions s JOIN spotlight_author_office_invites a ON a.id=s.appointment_id
       WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.workroom_scope='AUTHOR_WORKROOM_01'
       AND a.status='ACTIVE' AND a.password_hash IS NOT NULL`,
      [sha256(token)]
    );
    return result.rows[0] || null;
  }

  route('get', '/office-me', async (req,res,department) => {
    if (department !== 'spotlight') return res.sendStatus(404);
    const appointment = await currentAuthorOffice(req);
    if (!appointment) return res.status(401).json({error:'Sign in with your WORKROOM 01 professional-office appointment.'});
    const pages = {editorial:'/spotlight-workroom01-editorial-dashboard.html',language:'/spotlight-workroom01-language-dashboard.html',research:'/spotlight-workroom01-research-dashboard.html',design:'/spotlight-workroom01-design-dashboard.html',publishing_qa:'/spotlight-workroom01-publishing-qa-dashboard.html'};
    return res.json({ok:true,appointment:{id:appointment.id,officeKey:appointment.office_key,office:appointment.office_name,roleTitle:appointment.role_title,name:appointment.name,email:appointment.email,assignedWork:appointment.assigned_work,notes:appointment.invitation_notes,capabilities:appointment.capabilities},path:pages[appointment.office_key]});
  });

  route('post', '/office-login', async (req,res,department) => {
    if (department !== 'spotlight') return res.sendStatus(404);
    const email=String(req.body?.email||'').trim().toLowerCase(), password=String(req.body?.password||'');
    const result=await query("SELECT id,password_hash FROM spotlight_author_office_invites WHERE workroom_scope='AUTHOR_WORKROOM_01' AND LOWER(email)=$1 AND status='ACTIVE' AND password_hash IS NOT NULL",[email]);
    const appointment=result.rows[0];
    if(!appointment?.password_hash || !password || password.length>200 || !await verifyPassword(password,appointment.password_hash))
      return res.status(401).json({error:'Email or password is incorrect, or this appointment is inactive.'});
    const token=secret();
    await query("INSERT INTO spotlight_author_office_sessions(token_hash,appointment_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '8 hours')",[sha256(token),appointment.id]);
    return res.cookie(officeCookieName,token,{...officeCookieOptions(),maxAge:28800000}).json({ok:true});
  });

  route('post', '/office-logout', async (req,res,department) => {
    if (department !== 'spotlight') return res.sendStatus(404);
    const token=getCookie(req,officeCookieName);
    if(token) await query('DELETE FROM spotlight_author_office_sessions WHERE token_hash=$1',[sha256(token)]);
    return res.clearCookie(officeCookieName,officeCookieOptions()).json({ok:true});
  });

  // Dedicated invitation registry: strictly WORKROOM 01, never a department-admin role.
  route('get', '/office-invitations', async (req,res,department) => {
    if (department !== 'spotlight') return res.sendStatus(404);
    const actor = await dashboardActor(req,res,department); if (!actor) return;
    const result = await query("SELECT id,workroom_scope,office_key,office_name,role_title,name,email,phone,assigned_work,invitation_notes,capabilities,status,invite_expires,invited_by,invitation_delivery,created_at,activated_at FROM spotlight_author_office_invites WHERE workroom_scope='AUTHOR_WORKROOM_01' ORDER BY office_key,created_at DESC");
    return res.json({ok:true,workroom:'WORKROOM 01 – AUTHOR’S WORKROOM',invitations:result.rows});
  });

  route('post', '/office-invitations', async (req,res,department) => {
    if (department !== 'spotlight') return res.sendStatus(404);
    const actor = await dashboardActor(req,res,department); if (!actor) return;
    const officeKey=String(req.body?.officeKey||''), definition=authorOfficeDefinitions[officeKey], roleTitle=String(req.body?.roleTitle||'');
    if (!definition || !definition.roles.includes(roleTitle)) return res.status(400).json({error:'Choose a valid WORKROOM 01 office and appointment role.'});
    const name=String(req.body?.name||'').trim(), email=String(req.body?.email||'').trim().toLowerCase();
    const phone=String(req.body?.phone||'').trim(), assignedWork=String(req.body?.assignedWork||'').trim(), notes=String(req.body?.notes||'').trim();
    if (!name || name.length>180 || email.length>254 || !email.includes('@') || !email.includes('.')) return res.status(400).json({error:'Enter a valid full name and email address.'});
    if ((phone && !phone.startsWith('+')) || assignedWork.length>1200 || notes.length>2000) return res.status(400).json({error:'Check the WhatsApp number and assignment details.'});
    const token=secret(), id='AWR01-'+secret(), capabilities=definition.capabilities;
    let saved;
    try {
      saved=await query("INSERT INTO spotlight_author_office_invites (id,workroom_scope,office_key,office_name,role_title,name,email,phone,assigned_work,invitation_notes,capabilities,invite_hash,invite_expires,invited_by,status) VALUES ($1,'AUTHOR_WORKROOM_01',$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,NOW()+INTERVAL '48 hours',$12,'PENDING') RETURNING id",
        [id,officeKey,definition.name,roleTitle,name,email,phone,assignedWork,notes,JSON.stringify(capabilities),sha256(token),actor.actorId]);
    } catch(error) { if(error.code==='23505') return res.status(409).json({error:'An invitation or appointment already exists for this email in that office.'}); throw error; }
    const path='/staff-admin.html?department=spotlight#office-invite='+token;
    let delivery;
    try { delivery=await deliverInvitation({email,phone,name,role:roleTitle,notes:[definition.name,'WORKROOM 01 – AUTHOR’S WORKROOM',assignedWork,notes].filter(Boolean).join(' · '),path}); }
    catch { delivery={email:{status:'FAILED'},whatsapp:{status:'FAILED'}}; }
    await query('UPDATE spotlight_author_office_invites SET invitation_delivery=$1::jsonb,updated_at=NOW() WHERE id=$2 AND invite_hash=$3',[JSON.stringify(delivery),id,sha256(token)]);
    await query('INSERT INTO gft_department_audit_events(event_id,department,actor_id,actor_email,action,target_id,details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
      ['DEA-'+secret(),'spotlight',actor.actorId,actor.actorEmail,'AUTHOR_WORKROOM_01_OFFICE_INVITATION_CREATED',id,JSON.stringify({workroom:'AUTHOR_WORKROOM_01',officeKey,officeName:definition.name,roleTitle,email,capabilities,delivery})]);
    return res.status(201).json({ok:true,path,delivery,invitationId:saved.rows[0].id});
  });

  route('post', '/office-invitations/:id/revoke', async (req,res,department) => {
    if (department !== 'spotlight') return res.sendStatus(404);
    const actor=await dashboardActor(req,res,department); if(!actor)return;
    const result=await query("DELETE FROM spotlight_author_office_invites WHERE id=$1 AND workroom_scope='AUTHOR_WORKROOM_01' AND status='PENDING' AND password_hash IS NULL RETURNING id,email,office_key,role_title",[req.params.id]);
    if(!result.rows.length)return res.status(404).json({error:'Pending WORKROOM 01 office invitation not found.'});
    const target=result.rows[0];
    await query('INSERT INTO gft_department_audit_events(event_id,department,actor_id,actor_email,action,target_id,details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
      ['DEA-'+secret(),'spotlight',actor.actorId,actor.actorEmail,'AUTHOR_WORKROOM_01_OFFICE_INVITATION_REVOKED',target.id,JSON.stringify({email:target.email,officeKey:target.office_key,roleTitle:target.role_title})]);
    return res.json({ok:true});
  });

  route('post', '/office-invitations/:id/status', async (req,res,department) => {
    if (department !== 'spotlight') return res.sendStatus(404);
    const actor=await dashboardActor(req,res,department); if(!actor)return;
    if(typeof req.body?.active!=='boolean')return res.status(400).json({error:'Choose an active or suspended status.'});
    const result=await query("UPDATE spotlight_author_office_invites SET status=$1,updated_at=NOW() WHERE id=$2 AND workroom_scope='AUTHOR_WORKROOM_01' AND password_hash IS NOT NULL RETURNING id,email,office_key,role_title,status",
      [req.body.active?'ACTIVE':'SUSPENDED',req.params.id]);
    if(!result.rows.length)return res.status(404).json({error:'Activated WORKROOM 01 office appointment not found.'});
    const target=result.rows[0];
    if(!req.body.active) await query('DELETE FROM spotlight_author_office_sessions WHERE appointment_id=$1',[target.id]);
    await query('INSERT INTO gft_department_audit_events(event_id,department,actor_id,actor_email,action,target_id,details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
      ['DEA-'+secret(),'spotlight',actor.actorId,actor.actorEmail,req.body.active?'AUTHOR_WORKROOM_01_OFFICE_REACTIVATED':'AUTHOR_WORKROOM_01_OFFICE_SUSPENDED',target.id,JSON.stringify({email:target.email,officeKey:target.office_key,roleTitle:target.role_title})]);
    return res.json({ok:true,appointment:target});
  });

  route('post', '/office-accept', async (req,res,department) => {
    if(department!=='spotlight')return res.sendStatus(404);
    const token=String(req.body?.token||''), password=String(req.body?.password||'');
    if(token.length!==43||password.length<12||password.length>200)return res.status(400).json({error:'Provide a valid private invitation and a password of 12 to 200 characters.'});
    const accepted=await withTransaction(async client=>{
      const result=await client.query("SELECT id,office_key,office_name,role_title,email FROM spotlight_author_office_invites WHERE workroom_scope='AUTHOR_WORKROOM_01' AND invite_hash=$1 AND invite_expires>NOW() AND password_hash IS NULL AND status='PENDING' FOR UPDATE",[sha256(token)]);
      if(!result.rows.length)return null;
      const appointment=result.rows[0];
      await client.query("UPDATE spotlight_author_office_invites SET password_hash=$1,invite_hash=NULL,invite_expires=NULL,status='ACTIVE',activated_at=NOW(),updated_at=NOW() WHERE id=$2",[await createPasswordHash(password),appointment.id]);
      await client.query('INSERT INTO gft_department_audit_events(event_id,department,actor_id,actor_email,action,target_id,details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        ['DEA-'+secret(),'spotlight',appointment.id,appointment.email,'AUTHOR_WORKROOM_01_OFFICE_INVITATION_ACCEPTED',appointment.id,JSON.stringify({officeKey:appointment.office_key,officeName:appointment.office_name,roleTitle:appointment.role_title})]);
      const session=secret();
      await client.query("INSERT INTO spotlight_author_office_sessions(token_hash,appointment_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '8 hours')",[sha256(session),appointment.id]);
      return {...appointment,session};
    });
    if(!accepted)return res.status(400).json({error:'This office invitation has expired, been revoked, or has already been used.'});
    const pages={editorial:'/spotlight-workroom01-editorial-dashboard.html',language:'/spotlight-workroom01-language-dashboard.html',research:'/spotlight-workroom01-research-dashboard.html',design:'/spotlight-workroom01-design-dashboard.html',publishing_qa:'/spotlight-workroom01-publishing-qa-dashboard.html'};
    return res.cookie(officeCookieName,accepted.session,{...officeCookieOptions(),maxAge:28800000}).json({ok:true,workroom:'WORKROOM 01 – AUTHOR’S WORKROOM',office:accepted.office_name,roleTitle:accepted.role_title,path:pages[accepted.office_key]});
  });

  route('post', '/password-reset', async (req,res,department)=>{
    if(department!=='trust') return res.sendStatus(404);
    const founder=await getAuthenticatedAdmin(req);
    if(String(founder?.role).toUpperCase()!=='FOUNDER') return res.sendStatus(403);
    const adminId=typeof req.body?.adminId==='string'?req.body.adminId.trim():'';
    if(!adminId || adminId.length>180) return res.sendStatus(400);
    const token=secret();
    const saved=await withTransaction(async client=>{
      const {rows}=await client.query(
        "SELECT admin_id FROM gft_admin_accounts WHERE admin_id=$1 AND active AND UPPER(status)='ACTIVE' AND UPPER(role)<>'FOUNDER' FOR UPDATE",[adminId]);
      if(!rows.length) return false;
      await client.query(
        "INSERT INTO gft_admin_password_resets (admin_id,token_hash,expires_at) VALUES ($1,$2,NOW()+INTERVAL '1 hour') ON CONFLICT(admin_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at",
        [adminId,sha256(token)]
      );
      await client.query("INSERT INTO gft_admin_audit_events(event_id,admin_id,admin_email,action,details) VALUES ($1,$2,$3,'ADMIN_PASSWORD_RESET_ISSUED',$4::jsonb)",
        ['AUD-'+secret(),founder.admin_id,founder.email,JSON.stringify({targetAdminId:adminId})]);
      return true;
    });
    return saved ? res.json({path:'/admin.html#invite='+token}) : res.status(404).json({error:'Active Trust Admin account unavailable.'});
  });

  route('post', '/accept', async (req, res, department) => {
    const invitation = String(req.body?.token || '');
    const password = String(req.body?.password || '');
    if (!/^[\w-]{43}$/.test(invitation) || password.length < 12 || password.length > 200) {
      return res.status(400).json({ error: 'Provide a valid invitation and a password of 12 to 200 characters.' });
    }
    const accepted = await withTransaction(async client => {
      if(department==='trust'){
        const {rows:[reset]}=await client.query('SELECT admin_id FROM gft_admin_password_resets WHERE token_hash=$1 AND expires_at>NOW()',[sha256(invitation)]);
        if(reset){
          const {rows:[admin]}=await client.query("SELECT admin_id,email FROM gft_admin_accounts WHERE admin_id=$1 AND active AND UPPER(status)='ACTIVE' AND UPPER(role)<>'FOUNDER' FOR UPDATE",[reset.admin_id]);
          if(!admin) return false;
          const consumed=await client.query('DELETE FROM gft_admin_password_resets WHERE admin_id=$1 AND token_hash=$2 AND expires_at>NOW() RETURNING admin_id',[admin.admin_id,sha256(invitation)]);
          if(!consumed.rows.length) return false;
          await client.query("UPDATE gft_admin_accounts SET password_hash=$1,password_algorithm='scrypt',updated_at=NOW() WHERE admin_id=$2",[await createPasswordHash(password),admin.admin_id]);
          await client.query('DELETE FROM gft_admin_sessions WHERE admin_id=$1',[admin.admin_id]);
          await client.query("INSERT INTO gft_admin_audit_events(event_id,admin_id,admin_email,action,details) VALUES ($1,$2,$3,'ADMIN_PASSWORD_RESET_COMPLETED','{}'::jsonb)",
            ['AUD-'+secret(),admin.admin_id,admin.email]);
          return true;
        }
      }
      const match = await client.query(
        'SELECT id, name, email, role, phone, invitation_notes FROM gft_department_staff WHERE department = $1 AND invite_hash = $2 AND invite_expires > NOW() AND password_hash IS NULL FOR UPDATE',
        [department, sha256(invitation)]
      );
      if (!match.rows.length) return false;
      if (department === 'trust') {
        const { id, name, email, role } = match.rows[0];
        if (!trustRoles.has(role)) return false;
        await client.query("INSERT INTO gft_admin_accounts (admin_id,name,email,role,permissions,tasks,deployment,password_hash,password_algorithm,status,active,invited_at,activated_at) VALUES ($1,$2,$3,$4,'[]','[]','{\"modules\":[\"dashboard\"],\"permissions\":[]}', $5,'scrypt','ACTIVE',TRUE,NOW(),NOW())",
          [id, name, email, role, await createPasswordHash(password)]);
        const notes = match.rows[0].invitation_notes;
        const tasks = notes ? [{id:secret(),title:'Invitation assignment',description:notes,dueDate:'',priority:'Normal',status:'ASSIGNED'}] : [];
        await client.query('UPDATE gft_admin_accounts SET deployment=$1::jsonb WHERE admin_id=$2',
          [JSON.stringify(invitationDeployment(role,{invitationPhone:match.rows[0].phone,tasks})),id]);
        await client.query('DELETE FROM gft_department_staff WHERE id = $1', [id]);
        return true;
      }
      await client.query('UPDATE gft_department_staff SET password_hash = $1, invite_hash = NULL, invite_expires = NULL, updated_at = NOW() WHERE id = $2',
        [await createPasswordHash(password), match.rows[0].id]);
      await client.query('INSERT INTO gft_department_audit_events(event_id, department, actor_id, actor_email, action, target_id, details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        ['DEA-' + secret(), department, match.rows[0].id, match.rows[0].email, 'STAFF_INVITATION_ACCEPTED', match.rows[0].id,
          JSON.stringify({ role: match.rows[0].role })]);
      return true;
    });
    return accepted ? res.json({ ok: true }) : res.status(400).json({ error: 'This invitation has expired or has already been used.' });
  });

  function cookie(department) {
    return { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' };
  }

  route('post', '/login', async (req, res, department) => {
    if (department === 'trust') return res.sendStatus(404);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const result = await query("SELECT id,password_hash FROM gft_department_staff WHERE department = $1 AND email = $2 AND status = 'ACTIVE'", [department, email]);
    const admin = result.rows[0];
    if (!admin?.password_hash || !password || password.length > 200 || !await verifyPassword(password, admin.password_hash)) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const session = secret();
    await query("INSERT INTO gft_department_sessions VALUES ($1,$2,NOW() + INTERVAL '8 hours')", [sha256(session), admin.id]);
    return res.cookie(cookieName(department), session, { ...cookie(department), maxAge: 28800000 }).json({ ok: true });
  });

  route('post', '/logout', async (req, res, department) => {
    const session = getCookie(req, cookieName(department));
    if (session) await query('DELETE FROM gft_department_sessions WHERE token_hash = $1', [sha256(session)]);
    return res.clearCookie(cookieName(department), cookie(department)).json({ ok: true });
  });
}

