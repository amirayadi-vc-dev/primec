const { parseSocialUrl } = require('./social-links');

const GRAPH = 'https://graph.facebook.com/v27.0';

async function graph(path, token, params = {}, request = fetch) {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await request(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json();
  if (!response.ok || result.error) {
    throw new Error(`Meta Graph API : ${result.error?.message || `HTTP ${response.status}`}`);
  }
  return result;
}

async function pages(token, request = fetch) {
  const result = await graph('me/accounts', token, { fields: 'id,name,access_token', limit: '100' }, request);
  return result.data || [];
}

async function collect(path, token, fields, request = fetch) {
  const posts = [];
  let after;
  const cursors = new Set();
  while (true) {
    const result = await graph(path, token, { fields, limit: '100', ...(after ? { after } : {}) }, request);
    if (!Array.isArray(result.data)) throw new Error('Réponse de publications Meta invalide.');
    posts.push(...result.data);
    if (!result.paging?.next) return posts;
    after = result.paging.cursors?.after;
    if (!after || cursors.has(after)) throw new Error('Pagination des publications Meta invalide.');
    cursors.add(after);
  }
}

async function fetchFeed(account, request = fetch) {
  const facebook = await collect(`${encodeURIComponent(account.pageId)}/published_posts`, account.pageToken,
    'id,permalink_url,created_time', request);
  const instagram = account.instagramId
    ? await collect(`${encodeURIComponent(account.instagramId)}/media`, account.pageToken,
      'id,permalink,timestamp', request)
    : [];
  const posts = [...facebook.map(item => ({ url: item.permalink_url, date: item.created_time })),
    ...instagram.map(item => ({ url: item.permalink, date: item.timestamp }))]
    .map(item => ({ ...item, parsed: parseSocialUrl(item.url) }))
    .filter(item => item.parsed && item.parsed.platform !== 'tiktok')
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .map(item => ({ ...item.parsed, date: item.date }));
  return { posts, updatedAt: new Date().toISOString() };
}

function mergeSocial(social, feed) {
  const manual = social.posts || [];
  const seen = new Set(manual.map(post => post.url));
  const automatic = (feed.posts || []).filter(post => {
    if (seen.has(post.url)) return false;
    seen.add(post.url);
    return true;
  });
  return { ...social, posts: [...automatic, ...manual], metaConnected: Boolean(feed.connected) };
}

module.exports = { graph, pages, fetchFeed, mergeSocial };
