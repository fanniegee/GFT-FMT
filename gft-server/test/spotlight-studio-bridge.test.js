import test from 'node:test';
import assert from 'node:assert/strict';
import { installSpotlightStudioBridge } from '../src/spotlight-studio-bridge.js';

test('accepted cross-department collaboration grants only a collaboration-scoped Studio handoff', async () => {
  const routes = [];
  const app = {
    get(path, handler) { routes.push({ method: 'GET', path, handler }); },
    post(path, handler) { routes.push({ method: 'POST', path, handler }); }
  };
  const saved = [];
  const collaborationId = '4f7a5d4e-6c3b-4d2a-9a10-123456789abc';
  const query = async (sql, params = []) => {
    if (sql.includes('SELECT DISTINCT p.department')) {
      return { rows: [{ department: 'artist' }], rowCount: 1 };
    }
    if (sql.includes('FROM spotlight_collaborations')) {
      return { rows: [{ id: collaborationId, subject: 'Produce my single', collaborator: 'Producer One' }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO spotlight_studio_codes')) {
      saved.push(params);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  installSpotlightStudioBridge(app, {
    query,
    getMember: async () => ({ system_id: 'artist-account' }),
    ensureProfiles: async () => {},
    ensureWorkrooms: async () => {}
  });

  async function authorize(queryParams) {
    const route = routes.find(item => item.method === 'GET' && item.path === '/api/spotlight/studio/authorize');
    const response = {
      code: 200, location: '',
      set() { return this; },
      status(code) { this.code = code; return this; },
      redirect(code, url) { this.code = code; this.location = url; return this; }
    };
    await route.handler({ query: queryParams }, response);
    return response;
  }

  const denied = await authorize({ state: 'A'.repeat(43), challenge: 'B'.repeat(43), department: 'music' });
  assert.equal(new URL(denied.location).searchParams.get('error'), 'department_required');
  assert.equal(saved.length, 0);

  const allowed = await authorize({
    state: 'C'.repeat(43), challenge: 'D'.repeat(43),
    department: 'music', collaboration: collaborationId
  });
  const redirect = new URL(allowed.location);
  assert.ok(redirect.searchParams.get('code'));
  assert.equal(redirect.searchParams.has('error'), false);
  assert.equal(saved.length, 1);
  assert.equal(saved[0][4], 'music');
  assert.equal(saved[0][5], collaborationId);
});
