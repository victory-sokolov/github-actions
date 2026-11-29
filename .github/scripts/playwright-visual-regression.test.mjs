import test from 'node:test';
import assert from 'node:assert/strict';
import { getRoutes } from './playwright-visual-regression.mjs';

test('combines newline routes and sitemap locations without duplicates', () => {
  const routes = getRoutes('/\n/about\n/', '<urlset><url><loc>https://example.com/blog?x=1&amp;y=2</loc></url></urlset>');
  assert.deepEqual(routes, ['/', '/about', '/blog?x=1&y=2']);
});

test('an empty route list can be supplied when the sitemap contains routes', () => {
  assert.deepEqual(getRoutes('', '<urlset><url><loc>https://example.com/a</loc></url></urlset>'), ['/a']);
});

test('invalid sitemap locations are rejected', () => {
  assert.throws(() => getRoutes('', '<loc>not a URL</loc>'), TypeError);
});
