import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { installDepartmentAdmin } from '../src/department-admin.js';

test('Department Super Admin dashboards enforce branch-scoped access and record staff changes', async t => {
  const db = new PGlite();
  const run = (client, sql, params = []) => params.length ? client.query(sql, params) : client.exec(sql).then(results => results.at(-1) || { rows: [] });
  const query = (sql, params = []) => run(db, sql, params);
  const withTransaction = fn => db.transaction(client => fn({ query: (sql, params = []) => run(client, sql, params) }));
  const sha256 = value => createHash('sha256').update(String(value)).digest('hex');
  const actors = {
    founder: { admin_id: 'founder-1', name: 'Founder', email: 'founder@example.test', role: 'FOUNDER' },
    other: { admin_id: 'other-1', name: 'Other Admin', email: 'other@example.test', role: 'ADMIN' }
  };
  const getCookie = (req, name) => {
    const part = String(req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='));
    return part ? decodeURIComponent(part.slice(name.length + 1)) : '';
  };
  const app = express();
  app.use(express.json());
  installDepartmentAdmin(app, {
    query, withTransaction,
    getAuthenticatedAdmin: async req => actors[req.get('x-admin')] || null,
    getCookie, sha256,
    createPasswordHash: async value => 'fixture:' + value,
    verifyPassword: async (value, hash) => hash === 'fixture:' + value,
    deliverInvitation: async () => ({ email: { status: 'SENT' }, whatsapp: { status: 'NOT_CONFIGURED' } })
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (method, path, body, headers = {}) => {
    const response = await fetch(base + path, {
      method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: response.status, body: await response.json().catch(() => ({})), cookie: response.headers.get('set-cookie') || '' };
  };
  const path = '/api/staff-admin/spotlight';
  await db.exec('CREATE TABLE gft_admin_accounts(admin_id TEXT PRIMARY KEY,email TEXT,role TEXT)');
  const initialMe = await call('GET', path + '/me'); // creates the department schema
  assert.equal(initialMe.status, 200);
  await query("INSERT INTO gft_department_staff(id,department,email,name,role,password_hash,invited_by) VALUES ('super-1','spotlight','super@example.test','Studio Super','SUPER_ADMIN','fixture:secret-password','founder-1'),('admin-1','spotlight','admin@example.test','Studio Admin','ADMIN','fixture:admin-password','super-1'),('super-2','spotlight','other-super@example.test','Second Super','SUPER_ADMIN','fixture:secret-password','founder-1')");

  const superLogin = await call('POST', path + '/login', { email: 'super@example.test', password: 'secret-password' });
  assert.equal(superLogin.status, 200);
  const superCookie = superLogin.cookie.split(';')[0];
  const headers = { Cookie: superCookie };
  const dashboard = await call('GET', path + '/dashboard', undefined, headers);
  assert.equal(dashboard.status, 200);
  const crossDepartment = await call('GET', '/api/staff-admin/library/dashboard', undefined, headers);
  assert.equal(crossDepartment.status, 401);
  assert.equal(dashboard.body.team.total, 3);
  assert.equal(dashboard.body.actor.role, 'SUPER_ADMIN');

  const team = await call('GET', path + '/team', undefined, headers);
  assert.equal(team.status, 200);
  assert.equal(team.body.members.length, 3);
  assert.equal(JSON.stringify(team.body).includes('password_hash'), false);

  const invitation = await call('POST', path + '/invitations', { name: 'New Department Admin', email: 'new-admin@example.test', role: 'ADMIN' }, headers);
  assert.equal(invitation.status, 201);
  const invitedTeam = await call('GET', path + '/team', undefined, headers);
  const pending = invitedTeam.body.members.find(member => member.email === 'new-admin@example.test');
  assert.ok(pending);
  const revoke = await call('POST', path + '/team/' + pending.id + '/revoke-invitation', {}, headers);
  assert.equal(revoke.status, 200);

  const adminLoginBeforeSuspension = await call('POST', path + '/login', { email: 'admin@example.test', password: 'admin-password' });
  assert.equal(adminLoginBeforeSuspension.status, 200);
  const adminDashboard = await call('GET', path + '/dashboard', undefined, { Cookie: adminLoginBeforeSuspension.cookie.split(';')[0] });
  assert.equal(adminDashboard.status, 403);

  const suspendAdmin = await call('POST', path + '/team/admin-1/status', { active: false }, headers);
  assert.equal(suspendAdmin.status, 200);
  const adminLogin = await call('POST', path + '/login', { email: 'admin@example.test', password: 'admin-password' });
  assert.equal(adminLogin.status, 401);

  const cannotSuspendPeer = await call('POST', path + '/team/super-2/status', { active: false }, headers);
  assert.equal(cannotSuspendPeer.status, 403);

  const founderDashboard = await call('GET', path + '/dashboard', undefined, { 'x-admin': 'founder' });
  assert.equal(founderDashboard.status, 200);
  assert.equal(founderDashboard.body.actor.role, 'FOUNDER');
  const founderAction = await call('POST', path + '/team/super-2/status', { active: false }, { 'Content-Type': 'application/json', 'x-admin': 'founder' });
  assert.equal(founderAction.status, 200);

  const audit = await call('GET', path + '/audit', undefined, headers);
  assert.equal(audit.status, 200);
  assert.ok(audit.body.events.some(event => event.action === 'STAFF_SUSPENDED'));
  assert.ok(audit.body.events.some(event => event.action === 'STAFF_INVITATION_CREATED'));
  assert.ok(audit.body.events.some(event => event.action === 'STAFF_INVITATION_REVOKED'));
  const outsider = await call('GET', '/api/staff-admin/library/dashboard');
  assert.equal(outsider.status, 401);
});