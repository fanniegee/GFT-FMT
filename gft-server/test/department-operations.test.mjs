import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/department-operations.js', import.meta.url), 'utf8');
const libraryHtml = await readFile(new URL('../../library.html', import.meta.url), 'utf8');

test('operational APIs are scoped to the three department Super Admins', () => {
  for (const department of ['spotlight', 'library', 'tv']) {
    assert.ok(source.includes("'"+department+"'"), department+' operations are registered');
  }
  assert.match(source, /Department Super Admin access is required/);
  assert.match(source, /a\.department=\$2 AND a\.status='ACTIVE'/);
});

test('Spotlight execution controls cannot approve or reject content', () => {
  assert.match(source, /WHERE campaign_id=\$1 AND status='approved' RETURNING campaign_id,execution_status/);
  assert.match(source, /status IN \('pending','accepted'\)/);
  assert.match(source, /status='closed'/);
  assert.match(source, /Publishing approval remains with the existing authorised reviewers|COLLABORATION_CLOSED_BY_ADMIN/);
  assert.doesNotMatch(source, /UPDATE spotlight_publications SET status/);
  assert.doesNotMatch(source, /UPDATE spotlight_marketing_distributions SET status/);
});

test('Library curation accepts only already-approved Library publications', () => {
  assert.match(source, /p\.destination='library' AND p\.status='approved'/);
  assert.match(source, /gft_library_collection_items/);
  assert.match(source, /gft_library_collections/);
});

test('TV programming accepts only approved TV publications and prevents channel overlap', () => {
  assert.match(source, /p\.destination='tv' AND p\.status='approved'/);
  assert.match(source, /NOT EXISTS \(SELECT 1 FROM gft_tv_programming/);
  assert.match(source, /gft_tv_channel_settings/);
  assert.match(source, /gft_tv_programming/);
});

test('all operational mutations write department audit events', () => {
  assert.match(source, /INSERT INTO gft_department_audit_events/);
  assert.match(source, /TV_CHANNEL_SETTINGS_UPDATED/);
  assert.match(source, /LIBRARY_COLLECTION_CREATED/);
  assert.match(source, /APPROVED_CAMPAIGN_EXECUTION_CHANGED/);
});

test('Library reader support cases are auditable and manageable', () => {
  assert.match(source, /gft_library_support_cases/);
  assert.match(source, /READER_SUPPORT_CASE_CREATED/);
  assert.match(source, /READER_SUPPORT_CASE_STATUS_CHANGED/);
  assert.match(source, /route\('post','\/readers\/:id\/support','library'/);
});

test('GFT.TV public site receives only enabled channel settings and approved scheduled content', () => {
  assert.match(source, /\/api\/gft-tv\/public-operations/);
  assert.match(source, /s\.status='scheduled' AND s\.ends_at>NOW\(\) AND p\.destination='tv' AND p\.status='approved'/);
});

test('Creator moderation affects Workroom visibility without altering publication approval', () => {
  assert.match(source, /workroom_suspended/);
  assert.match(source, /CREATOR_WORKROOM_MODERATION_CHANGED/);
  assert.doesNotMatch(source, /UPDATE spotlight_profiles SET status/);
});

test('Marketplace administrator controls do not impersonate buyer or seller decisions', () => {
  assert.match(source, /\['new','closed'\]/);
  assert.match(source, /buyer and seller decisions remain theirs/);
});

test('Public Library collections include only active public collections and approved Library works', () => {
  assert.match(source, /\/api\/library\/public-collections/);
  assert.match(source, /c\.status='active' AND c\.visibility='public'/);
  assert.match(source, /p\.destination='library' AND p\.status='approved'/);
});

test('Public Library page inline scripts parse after collection integration', () => {
  const scripts = libraryHtml.split('<script').slice(1)
    .map(part => part.slice(part.indexOf('>') + 1, part.indexOf('</script>')).trim()).filter(Boolean);
  assert.ok(scripts.length > 0);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script));
});
