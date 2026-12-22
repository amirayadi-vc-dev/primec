const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchFeed, mergeSocial } = require('../meta-feed');

test('connected Page and Instagram posts are paginated, ordered and merged with manual links', async () => {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url: new URL(url), options });
    const facebook = url.pathname.endsWith('/published_posts');
    const after = url.searchParams.get('after');
    const data = facebook
      ? after ? [{ permalink_url: 'https://www.facebook.com/cars/posts/2', created_time: '2026-01-01T00:00:00Z' }]
        : [{ permalink_url: 'https://www.facebook.com/cars/posts/1', created_time: '2026-03-01T00:00:00Z' }]
      : [{ permalink: 'https://www.instagram.com/reel/ABC123/', timestamp: '2026-02-01T00:00:00Z' }];
    return { ok: true, json: async () => ({ data, ...(facebook && !after ? { paging: { next: 'next', cursors: { after: 'cursor' } } } : {}) }) };
  };
  const feed = await fetchFeed({ pageId: '123', pageToken: 'secret', instagramId: '456' }, request);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url.searchParams.get('after'), 'cursor');
  assert.ok(calls.every(call => call.options.headers.Authorization === 'Bearer secret' && !call.url.href.includes('secret')));
  assert.deepEqual(feed.posts.map(post => post.url), [
    'https://www.facebook.com/cars/posts/1',
    'https://www.instagram.com/reel/ABC123/',
    'https://www.facebook.com/cars/posts/2'
  ]);
  const merged = mergeSocial({ posts: [{ url: feed.posts[0].url }, { url: 'https://www.tiktok.com/@cars/video/123' }] },
    { ...feed, connected: true });
  assert.equal(merged.posts.length, 4);
  assert.equal(merged.posts.at(-1).url, 'https://www.tiktok.com/@cars/video/123');
  assert.equal(merged.metaConnected, true);
  assert.ok(!JSON.stringify(merged).includes('secret'));
});

test('a Graph error rejects the entire refresh rather than publishing a partial feed', async () => {
  const request = async () => ({
    ok: false, status: 403, json: async () => ({ error: { message: 'Missing permission' } })
  });
  await assert.rejects(fetchFeed({ pageId: '123', pageToken: 'secret' }, request), /Missing permission/);
});
