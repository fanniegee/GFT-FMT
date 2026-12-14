import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const pages = [
  'gft-spotlight-dashboard.html',
  'gft-spotlight-membership.html',
  'gft-spotlight-profile-editor.html',
  'spotlight-marketing-review.html',
  'spotlight-publishing-hub.html',
  'spotlight-publishing-review.html',
  'spotlight-super-admin.html'
];

test('Spotlight-only pages use the independent identity and premium emblem', async () => {
  for (const page of pages) {
    const html = await readFile(new URL(page, root), 'utf8');
    assert.match(html, /spotlight-independent-brand\.css/, page + ' missing brand theme');
    assert.match(html, /spotlight-icon\.svg/, page + ' missing Spotlight emblem');
    assert.match(html, /class="spotlight-standalone"/, page + ' missing standalone brand scope');
    assert.doesNotMatch(html, /GFT Spotlight Studio/i, page + ' retains former GFT brand name');
  }
});

test('shared Spotlight login uses the same emblem without changing department routes', async () => {
  const js = await readFile(new URL('staff-admin.js', root), 'utf8');
  const html = await readFile(new URL('staff-admin.html', root), 'utf8');
  assert.match(js, /department === 'spotlight'.*spotlight-icon\.svg/s);
  assert.match(js, /target === 'tv'.*Television/s);
  assert.match(js, /target === 'library'.*Library/s);
  assert.match(html, /department-mark img/);
  assert.match(html, /\?department=spotlight/);
});

test('official Spotlight emblem and brand stylesheet are installed', async () => {
  const svg = await readFile(new URL('public/assets/spotlight-icon.svg', root), 'utf8');
  const css = await readFile(new URL('spotlight-independent-brand.css', root), 'utf8');
  const server = await readFile(new URL('gft-server/src/server.js', root), 'utf8');
  assert.match(svg, /Spotlight Studio star/);
  assert.match(svg, /<circle cx="64" cy="64" r="56"/);
  assert.match(svg, />✦<\/text>/);
  for (const colour of ['#D22231', '#171B25', '#34465f', '#164B9A', '#20c8e8', '#F3F5F8']) assert.ok(css.includes(colour));
  assert.match(server, /'\/spotlight-independent-brand\.css'/);
});
