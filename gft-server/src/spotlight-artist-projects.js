import { randomUUID } from 'node:crypto';

const base = '/api/spotlight/music-projects';
const clean = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
// These are project-only authorizations; actual audio capture and file delivery belong to the later production-software phase.
const artistPermissions = ['view_project_brief', 'view_instructions', 'send_messages', 'submit_vocal_recordings', 'review_vocal_feedback', 'respond_to_revision_requests'];
const producerPermissions = ['manage_project', 'manage_beats', 'manage_arrangement', 'manage_instrumentation', 'manage_tracks', 'manage_mixing', 'manage_mastering', 'invite_artists'];

export function installSpotlightArtistProjects(app, { query, withTransaction, getMember, ensureProfiles }) {
  let schema;
  function ensureSchema() {
    schema ??= (async () => {
      await ensureProfiles();
      await query('ALTER TABLE spotlight_profiles ADD COLUMN IF NOT EXISTS workroom_suspended BOOLEAN NOT NULL DEFAULT FALSE');
      await query('ALTER TABLE spotlight_profiles ADD COLUMN IF NOT EXISTS workroom_listed BOOLEAN NOT NULL DEFAULT FALSE');
      await query(`
        CREATE TABLE IF NOT EXISTS spotlight_music_projects (
          project_id UUID PRIMARY KEY,
          owner_system_id TEXT NOT NULL,
          producer_profile_id TEXT NOT NULL REFERENCES spotlight_profiles(profile_id),
          title TEXT NOT NULL,
          brief TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed','archived')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS spotlight_music_projects_owner_idx
          ON spotlight_music_projects(owner_system_id, updated_at DESC);
        CREATE TABLE IF NOT EXISTS spotlight_music_project_invites (
          invitation_id UUID PRIMARY KEY,
          project_id UUID NOT NULL REFERENCES spotlight_music_projects(project_id) ON DELETE CASCADE,
          artist_profile_id TEXT NOT NULL REFERENCES spotlight_profiles(profile_id),
          artist_system_id TEXT NOT NULL,
          invited_by_system_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','revoked')),
          permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          responded_at TIMESTAMPTZ,
          revoked_at TIMESTAMPTZ
        );
        ALTER TABLE spotlight_music_project_invites
          DROP CONSTRAINT IF EXISTS spotlight_music_project_invites_project_id_artist_system_id_key;
        CREATE UNIQUE INDEX IF NOT EXISTS spotlight_music_project_invites_open_pair_idx
          ON spotlight_music_project_invites(project_id, artist_system_id)
          WHERE status IN ('pending','accepted');
        CREATE INDEX IF NOT EXISTS spotlight_music_project_invites_artist_idx
          ON spotlight_music_project_invites(artist_system_id, status, created_at DESC);
        CREATE TABLE IF NOT EXISTS spotlight_music_project_messages (
          message_id BIGSERIAL PRIMARY KEY,
          project_id UUID NOT NULL REFERENCES spotlight_music_projects(project_id) ON DELETE CASCADE,
          sender_system_id TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    })().catch(error => { schema = undefined; throw error; });
    return schema;
  }

  function route(handler) {
    return async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      try {
        const member = await getMember(req);
        if (!member) return res.status(401).json({ error: 'Spotlight sign-in required.' });
        await ensureSchema();
        return await handler(req, res, member.system_id);
      } catch (error) {
        console.error('Spotlight music project error:', error);
        return res.status(500).json({ error: 'The music project request could not be completed.' });
      }
    };
  }

  async function projectRole(projectId, memberId) {
    const result = await query(`
      SELECT p.project_id, p.owner_system_id, p.title, p.brief, p.status,
             CASE WHEN p.owner_system_id = $2 THEN 'producer' ELSE 'connected_artist_music_production_access' END AS role,
             CASE WHEN p.owner_system_id = $2 THEN $3::jsonb ELSE i.permissions END AS permissions
      FROM spotlight_music_projects p
      LEFT JOIN spotlight_music_project_invites i
        ON i.project_id = p.project_id AND i.artist_system_id = $2 AND i.status = 'accepted'
      WHERE p.project_id = $1 AND (p.owner_system_id = $2 OR i.invitation_id IS NOT NULL)
      LIMIT 1
    `, [projectId, memberId, JSON.stringify(producerPermissions)]);
    return result.rows[0] || null;
  }

  app.get(base + '/artists', route(async (req, res, memberId) => {
    const q = clean(req.query.q, 100);
    const result = await query(`
      SELECT profile_id, display_name, headline, details->>'portraitUrl' AS portrait_url
      FROM spotlight_profiles
      WHERE department = 'artist' AND status = 'published'
        AND COALESCE(workroom_suspended, FALSE) = FALSE
        AND ($1 = '' OR position(lower($1) IN lower(concat_ws(' ', display_name, headline, biography))) > 0)
      ORDER BY display_name LIMIT 30
    `, [q]);
    res.json({ artists: result.rows });
  }));

  app.post(base, route(async (req, res, memberId) => {
    const producerProfileId = clean(req.body?.producerProfileId, 120);
    const title = clean(req.body?.title, 160);
    const brief = clean(req.body?.brief, 4000);
    if (!producerProfileId || !title) return res.status(400).json({ error: 'Choose your Music Production profile and enter a project title.' });
    const id = randomUUID();
    const result = await query(`
      INSERT INTO spotlight_music_projects(project_id, owner_system_id, producer_profile_id, title, brief)
      SELECT $1, $2, profile_id, $4, $5 FROM spotlight_profiles
      WHERE profile_id = $3 AND owner_system_id = $2 AND department = 'music' AND status IN ('draft','published')
      RETURNING project_id, title, brief, status, created_at
    `, [id, memberId, producerProfileId, title, brief]);
    if (!result.rowCount) return res.status(403).json({ error: 'An active Music Production profile owned by your account is required to create a project.' });
    res.status(201).json({ project: result.rows[0], role: 'producer', permissions: producerPermissions });
  }));

  app.get(base, route(async (_req, res, memberId) => {
    const result = await query(`
      SELECT p.project_id, p.title, p.brief, p.status, p.updated_at,
        CASE WHEN p.owner_system_id = $1 THEN 'producer' ELSE 'connected_artist_music_production_access' END AS role,
        CASE WHEN p.owner_system_id = $1 THEN '[]'::jsonb ELSE i.permissions END AS permissions
      FROM spotlight_music_projects p
      LEFT JOIN spotlight_music_project_invites i
        ON i.project_id = p.project_id AND i.artist_system_id = $1 AND i.status = 'accepted'
      WHERE p.owner_system_id = $1 OR i.invitation_id IS NOT NULL
      ORDER BY p.updated_at DESC LIMIT 100
    `, [memberId]);
    res.json({ projects: result.rows });
  }));

  app.post(base + '/:projectId/invitations', route(async (req, res, memberId) => {
    const artistProfileId = clean(req.body?.artistProfileId, 120);
    if (!artistProfileId) return res.status(400).json({ error: 'Choose an Artist profile to invite.' });
    const id = randomUUID();
    const result = await query(`
      INSERT INTO spotlight_music_project_invites
        (invitation_id, project_id, artist_profile_id, artist_system_id, invited_by_system_id, permissions)
      SELECT $1, p.project_id, a.profile_id, a.owner_system_id, $3, $4::jsonb
      FROM spotlight_music_projects p
      JOIN spotlight_profiles a ON a.profile_id = $2 AND a.department = 'artist'
        AND (a.status = 'published' OR (a.status = 'draft' AND a.workroom_listed = TRUE)) AND COALESCE(a.workroom_suspended, FALSE) = FALSE
      WHERE p.project_id = $5 AND p.owner_system_id = $3 AND p.status = 'active'
        AND p.owner_system_id <> a.owner_system_id
      ON CONFLICT (project_id, artist_system_id) WHERE status IN ('pending','accepted') DO NOTHING
      RETURNING invitation_id, project_id, artist_profile_id, status, permissions, created_at
    `, [id, artistProfileId, memberId, JSON.stringify(artistPermissions), req.params.projectId]);
    if (!result.rowCount) return res.status(409).json({ error: 'Project or listed Artist profile unavailable, self-invitations are not allowed, or this artist already has an invitation.' });
    res.status(201).json({ invitation: result.rows[0], role: 'connected_artist', permissions: artistPermissions });
  }));

  app.get(base + '/invitations', route(async (_req, res, memberId) => {
    const result = await query(`
      SELECT i.invitation_id, i.project_id, i.status, i.permissions, i.created_at,
             p.title AS project_title, p.brief AS project_brief,
             a.display_name AS artist_name,
             i.artist_system_id = $1 AS is_invited_artist,
             i.invited_by_system_id = $1 AS is_inviting_producer
      FROM spotlight_music_project_invites i
      JOIN spotlight_music_projects p ON p.project_id = i.project_id
      JOIN spotlight_profiles a ON a.profile_id = i.artist_profile_id
      WHERE i.artist_system_id = $1 OR i.invited_by_system_id = $1
      ORDER BY i.created_at DESC LIMIT 100
    `, [memberId]);
    res.json({ invitations: result.rows });
  }));

  app.patch(base + '/invitations/:invitationId', route(async (req, res, memberId) => {
    const action = req.body?.action;
    if (!['accept','decline','revoke'].includes(action)) return res.status(400).json({ error: 'Choose accept, decline or revoke.' });
    const result = await query(`
      UPDATE spotlight_music_project_invites
      SET status = CASE WHEN $3 = 'accept' THEN 'accepted' WHEN $3 = 'decline' THEN 'declined' ELSE 'revoked' END,
          responded_at = CASE WHEN $3 IN ('accept','decline') THEN NOW() ELSE responded_at END,
          revoked_at = CASE WHEN $3 = 'revoke' THEN NOW() ELSE revoked_at END
      WHERE invitation_id = $1 AND (
        ($2 = artist_system_id AND status = 'pending' AND $3 IN ('accept','decline')) OR
        ($2 = invited_by_system_id AND status IN ('pending','accepted') AND $3 = 'revoke')
      )
      RETURNING invitation_id, project_id, status, permissions
    `, [req.params.invitationId, memberId, action]);
    if (!result.rowCount) return res.status(409).json({ error: 'Invitation action unavailable. Only the invited artist can accept or decline; only the inviting producer can revoke.' });
    res.json({ invitation: result.rows[0] });
  }));

  app.get(base + '/:projectId', route(async (req, res, memberId) => {
    const project = await projectRole(req.params.projectId, memberId);
    if (!project) return res.status(404).json({ error: 'Project unavailable to this account.' });
    const messages = await query(`
      SELECT message_id, sender_system_id = $2 AS mine, body, created_at
      FROM spotlight_music_project_messages
      WHERE project_id = $1 ORDER BY message_id DESC LIMIT 100
    `, [req.params.projectId, memberId]);
    res.json({ project, messages: messages.rows.reverse(), permissions: project.permissions });
  }));

  app.post(base + '/:projectId/messages', route(async (req, res, memberId) => {
    const body = clean(req.body?.body, 2000);
    if (!body) return res.status(400).json({ error: 'Enter a message of up to 2,000 characters.' });
    const role = await projectRole(req.params.projectId, memberId);
    if (!role || role.status !== 'active') return res.status(404).json({ error: 'Active project unavailable to this account.' });
    const saved = await query(`
      INSERT INTO spotlight_music_project_messages(project_id, sender_system_id, body)
      VALUES($1,$2,$3) RETURNING message_id, body, created_at
    `, [req.params.projectId, memberId, body]);
    await query('UPDATE spotlight_music_projects SET updated_at = NOW() WHERE project_id = $1', [req.params.projectId]);
    res.status(201).json({ message: saved.rows[0] });
  }));

  app.get(base + '/:projectId/access', route(async (req, res, memberId) => {
    const project = await projectRole(req.params.projectId, memberId);
    if (!project || project.status !== 'active') return res.status(403).json({ error: 'No active access to this project.' });
    res.json({ projectId: project.project_id, role: project.role, permissions: project.permissions });
  }));

  return ensureSchema;
}
