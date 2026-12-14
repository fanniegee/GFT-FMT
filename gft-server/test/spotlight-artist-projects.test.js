import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { installSpotlightArtistProjects } from '../src/spotlight-artist-projects.js';

function harness(db) {
  const routes = [];
  const app = {
    get(path, handler) { routes.push({ method: 'GET', path, handler }); },
    post(path, handler) { routes.push({ method: 'POST', path, handler }); },
    patch(path, handler) { routes.push({ method: 'PATCH', path, handler }); }
  };
  const query = (sql, params = []) => db.query(sql, params);
  installSpotlightArtistProjects(app, {
    query,
    withTransaction: async callback => callback({ query }),
    getMember: async req => req.member || null,
    ensureProfiles: async () => query(`
      CREATE TABLE IF NOT EXISTS spotlight_profiles (
        profile_id TEXT PRIMARY KEY, owner_system_id TEXT NOT NULL,
        department TEXT NOT NULL, display_name TEXT NOT NULL,
        headline TEXT NOT NULL DEFAULT '', biography TEXT NOT NULL DEFAULT '',
        details JSONB NOT NULL DEFAULT '{}'::jsonb, status TEXT NOT NULL DEFAULT 'draft'
      )
    `)
  });
  async function call(method, path, member, { body = {}, query: queryParams = {} } = {}) {
    const parts = path.split('/').filter(Boolean);
    const route = routes.find(candidate => {
      if (candidate.method !== method) return false;
      const pattern = candidate.path.split('/').filter(Boolean);
      return pattern.length === parts.length && pattern.every((part, index) => part.startsWith(':') || part === parts[index]);
    });
    assert.ok(route, 'route exists: ' + method + ' ' + path);
    const pattern = route.path.split('/').filter(Boolean);
    const params = {};
    pattern.forEach((part, index) => { if (part.startsWith(':')) params[part.slice(1)] = parts[index]; });
    const response = {
      code: 200, data: null,
      set() { return this; },
      status(code) { this.code = code; return this; },
      json(data) { this.data = data; return this; }
    };
    await route.handler({ params, body, query: queryParams, member: member ? { system_id: member } : null }, response);
    return response;
  }
  return { call, ensure: () => installSpotlightArtistProjects };
}

test('Connected Artist invitations are project-scoped, role-limited and revocable', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const routes = [];
  const app = {
    get(path, handler) { routes.push({ method: 'GET', path, handler }); },
    post(path, handler) { routes.push({ method: 'POST', path, handler }); },
    patch(path, handler) { routes.push({ method: 'PATCH', path, handler }); }
  };
  const query = (sql, params = []) => db.query(sql, params);
  await query(`
    CREATE TABLE spotlight_profiles (
      profile_id TEXT PRIMARY KEY, owner_system_id TEXT NOT NULL,
      department TEXT NOT NULL, display_name TEXT NOT NULL,
      headline TEXT NOT NULL DEFAULT '', biography TEXT NOT NULL DEFAULT '',
      details JSONB NOT NULL DEFAULT '{}'::jsonb, status TEXT NOT NULL DEFAULT 'draft'
    )
  `);
  const ensureSchema = installSpotlightArtistProjects(app, {
    query, withTransaction: async callback => callback({ query }),
    getMember: async req => req.member || null,
    ensureProfiles: async () => {}
  });
  await ensureSchema();
  await query(`
    INSERT INTO spotlight_profiles(profile_id,owner_system_id,department,display_name,status,workroom_suspended,workroom_listed)
    VALUES
      ('producer-profile','producer-account','music','Producer One','published',FALSE,FALSE),
      ('artist-profile','artist-account','artist','Singer One','published',FALSE,FALSE),
      ('other-artist-profile','other-account','artist','Other Singer','published',FALSE,FALSE)
  `);

  async function call(method, path, member, body = {}, queryParams = {}) {
    const parts = path.split('/').filter(Boolean);
    const route = routes.find(candidate => {
      if (candidate.method !== method) return false;
      const pattern = candidate.path.split('/').filter(Boolean);
      return pattern.length === parts.length && pattern.every((part, index) => part.startsWith(':') || part === parts[index]);
    });
    assert.ok(route, 'route exists: ' + method + ' ' + path);
    const pattern = route.path.split('/').filter(Boolean), params = {};
    pattern.forEach((part, index) => { if (part.startsWith(':')) params[part.slice(1)] = parts[index]; });
    const response = { code: 200, data: null, set(){return this;}, status(code){this.code=code;return this;}, json(data){this.data=data;return this;} };
    await route.handler({ params, body, query: queryParams, member: { system_id: member } }, response);
    return response;
  }

  const created = await call('POST','/api/spotlight/music-projects','producer-account',{
    producerProfileId:'producer-profile',title:'First Single',brief:'Vocal collaboration'
  });
  assert.equal(created.code,201);
  const projectId=created.data.project.project_id;

  const invited=await call('POST',`/api/spotlight/music-projects/${projectId}/invitations`,'producer-account',{artistProfileId:'artist-profile'});
  assert.equal(invited.code,201);
  const invitationId=invited.data.invitation.invitation_id;

  const pendingAccess=await call('GET',`/api/spotlight/music-projects/${projectId}/access`,'artist-account');
  assert.equal(pendingAccess.code,403);

  const outsider=await call('GET',`/api/spotlight/music-projects/${projectId}`,'other-account');
  assert.equal(outsider.code,404);

  const accepted=await call('PATCH',`/api/spotlight/music-projects/invitations/${invitationId}`,'artist-account',{action:'accept'});
  assert.equal(accepted.code,200);
  const artistAccess=await call('GET',`/api/spotlight/music-projects/${projectId}/access`,'artist-account');
  assert.equal(artistAccess.code,200);
  assert.equal(artistAccess.data.role,'connected_artist_music_production_access');
  assert.ok(artistAccess.data.permissions.includes('submit_vocal_recordings'));
  assert.ok(!artistAccess.data.permissions.includes('manage_beats'));

  const producerAccess=await call('GET',`/api/spotlight/music-projects/${projectId}/access`,'producer-account');
  assert.equal(producerAccess.data.role,'producer');
  assert.ok(producerAccess.data.permissions.includes('manage_mixing'));

  const revoked=await call('PATCH',`/api/spotlight/music-projects/invitations/${invitationId}`,'producer-account',{action:'revoke'});
  assert.equal(revoked.code,200);
  const afterRevoke=await call('GET',`/api/spotlight/music-projects/${projectId}/access`,'artist-account');
  assert.equal(afterRevoke.code,403);
});

test('Artist-only account cannot create a producer project', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const routes = [];
  const app = { get(path,handler){routes.push({method:'GET',path,handler});},post(path,handler){routes.push({method:'POST',path,handler});},patch(path,handler){routes.push({method:'PATCH',path,handler});} };
  const query=(sql,params=[])=>db.query(sql,params);
  await query(`CREATE TABLE spotlight_profiles(profile_id TEXT PRIMARY KEY,owner_system_id TEXT NOT NULL,department TEXT NOT NULL,display_name TEXT NOT NULL,headline TEXT NOT NULL DEFAULT '',biography TEXT NOT NULL DEFAULT '',details JSONB NOT NULL DEFAULT '{}'::jsonb,status TEXT NOT NULL DEFAULT 'draft')`);
  installSpotlightArtistProjects(app,{query,withTransaction:async callback=>callback({query}),getMember:async req=>req.member,ensureProfiles:async()=>{}});
  await query(`INSERT INTO spotlight_profiles(profile_id,owner_system_id,department,display_name) VALUES('artist-only','singer-only','artist','Singer')`);
  const route=routes.find(r=>r.method==='POST'&&r.path==='/api/spotlight/music-projects');
  const res={code:200,data:null,set(){return this;},status(code){this.code=code;return this;},json(data){this.data=data;return this;}};
  await route.handler({member:{system_id:'singer-only'},body:{producerProfileId:'artist-only',title:'Not a producer project'}},res);
  assert.equal(res.code,403);
});
