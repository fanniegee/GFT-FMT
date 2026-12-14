import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { installSpotlightWorkrooms } from '../src/spotlight-workrooms.js';

test('Spotlight creators can collaborate across departments in one shared inbox', async t => {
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
      details JSONB NOT NULL DEFAULT '{}'::jsonb, status TEXT NOT NULL DEFAULT 'draft',
      workroom_suspended BOOLEAN NOT NULL DEFAULT FALSE, workroom_listed BOOLEAN NOT NULL DEFAULT FALSE
    )
  `);
  await query(`
    CREATE TABLE spotlight_collaborations (
      collaboration_id TEXT PRIMARY KEY, department TEXT NOT NULL,
      sender_id TEXT NOT NULL, recipient_id TEXT NOT NULL,
      sender_name TEXT NOT NULL, recipient_name TEXT NOT NULL,
      kind TEXT NOT NULL, subject TEXT NOT NULL, proposal TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (sender_id <> recipient_id)
    )
  `);
  await query(`
    CREATE UNIQUE INDEX spotlight_collaborations_open_pair_idx
      ON spotlight_collaborations (department, LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id))
      WHERE status IN ('pending', 'accepted')
  `);
  installSpotlightWorkrooms(app, {
    query,
    withTransaction: async callback => callback({ query }),
    getMember: async req => req.member || null,
    ensureProfiles: async () => {}
  });

  await query(`
    INSERT INTO spotlight_profiles(profile_id,owner_system_id,department,display_name,status)
    VALUES
      ('artist-profile','artist-account','artist','Singer One','published'),
      ('producer-profile','producer-account','music','Producer One','published')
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
    await route.handler({ params, body, query: queryParams, member: member ? { system_id: member } : null }, response);
    return response;
  }

  const directory = await call('GET','/api/spotlight/workrooms/artist/creators','artist-account',{}, { department:'music' });
  assert.equal(directory.code,200);
  const migrated = await query(\`SELECT column_name FROM information_schema.columns WHERE table_name = 'spotlight_collaborations' AND column_name IN ('sender_department','recipient_department')\`);
  assert.equal(migrated.rows.length,2);
  assert.ok(directory.data.profiles.some(profile => profile.profile_id === 'artist-profile'));
  assert.ok(directory.data.profiles.some(profile => profile.profile_id === 'producer-profile'));

  const proposal = await call('POST','/api/spotlight/workrooms/artist/collaborations','artist-account',{
    senderProfile:'artist-profile', recipientProfile:'producer-profile',
    kind:'Project partnership', subject:'Produce my single', proposal:'I would like to collaborate on a new single.'
  });
  assert.equal(proposal.code,201);
  const collaborationId = proposal.data.collaboration_id;

  const producerInbox = await call('GET','/api/spotlight/workrooms/music/collaborations','producer-account');
  assert.equal(producerInbox.code,200);
  assert.equal(producerInbox.data.collaborations.length,1);
  assert.equal(producerInbox.data.collaborations[0].outgoing,false);
  assert.equal(producerInbox.data.collaborations[0].sender_department,'artist');
  assert.equal(producerInbox.data.collaborations[0].recipient_department,'music');

  const accepted = await call('PATCH',`/api/spotlight/workrooms/music/collaborations/${collaborationId}`,'producer-account',{action:'accepted'});
  assert.equal(accepted.code,200);
  assert.equal(accepted.data.status,'accepted');

  const sent = await call('POST',`/api/spotlight/workrooms/music/collaborations/${collaborationId}/messages`,'producer-account',{body:'Let us plan the arrangement.'});
  assert.equal(sent.code,201);
  const thread = await call('GET',`/api/spotlight/workrooms/artist/collaborations/${collaborationId}/messages`,'artist-account');
  assert.equal(thread.code,200);
  assert.equal(thread.data.messages.length,1);
  assert.equal(thread.data.messages[0].body,'Let us plan the arrangement.');
  assert.equal(thread.data.messages[0].mine,false);

  const reverseDuplicate = await call('POST','/api/spotlight/workrooms/music/collaborations','producer-account',{
    senderProfile:'producer-profile', recipientProfile:'artist-profile',
    kind:'Project partnership', subject:'Reverse request', proposal:'This should not create a duplicate open collaboration.'
  });
  assert.equal(reverseDuplicate.code,409);
});
