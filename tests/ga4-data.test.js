const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createGa4Client, ga4FromEnvironment } = require('../ga4-data');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const credentials = { client_email: 'reader@project.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const row = (dimensions, metrics) => ({ dimensionValues: dimensions.map(value => ({ value })), metricValues: metrics.map(value => ({ value: String(value) })) });

test('GA4 report signs a service-account token, maps the Data API reports and caches them', async () => {
  const now = new Date(2026, 11, 10, 12).getTime();
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    if (url === 'https://oauth2.googleapis.com/token') {
      const [header, claims, signature] = new URLSearchParams(options.body.toString()).get('assertion').split('.');
      assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, 'base64url')));
      assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).scope, 'https://www.googleapis.com/auth/analytics.readonly');
      return Response.json({ access_token: 'token-1', expires_in: 3600 });
    }
    assert.equal(options.headers.Authorization, 'Bearer token-1');
    if (url.endsWith('properties/123456:batchRunReports')) {
      const { requests } = JSON.parse(options.body);
      assert.deepEqual(requests[0].dateRanges, [{ startDate: '6daysAgo', endDate: 'today' }, { startDate: '13daysAgo', endDate: '7daysAgo' }]);
      return Response.json({ reports: [
        { rows: [row(['date_range_0'], [40, 52, 180, 95.6]), row(['date_range_1'], [20, 25, 90, 80])] },
        { rows: [row(['20261209'], [12]), row(['20261210'], [7])] },
        { rows: [row(['Accueil', '/'], [120])] },
        { rows: [row(['(direct)'], [30]), row(['google'], [22])] },
        { rows: [row(['mobile'], [31])] }
      ] });
    }
    if (url.endsWith('properties/123456:runReport')) return Response.json({ rows: [row(['TN'], [25])] });
    throw new Error(`Unexpected ${url}`);
  };
  const client = createGa4Client({ propertyId: '123456', credentials, fetch, now: () => now });
  const report = await client.report(7);

  assert.deepEqual(report.totals, { users: 40, sessions: 52, pageViews: 180, duration: 96 });
  assert.deepEqual(report.previous, { users: 20, sessions: 25, pageViews: 90, duration: 80 });
  assert.equal(report.daily.length, 7);
  assert.deepEqual(report.daily.slice(-2), [{ date: '2026-12-09', value: 12 }, { date: '2026-12-10', value: 7 }]);
  assert.equal(report.daily[0].value, 0);
  assert.deepEqual(report.pages, [{ title: 'Accueil', path: '/', views: 120 }]);
  assert.deepEqual(report.sources, [['(direct)', 30], ['google', 22]]);
  assert.deepEqual(report.countries, [['TN', 25]]);

  await client.report(7);
  assert.equal(calls.length, 3, 'second call is served from cache');
  await assert.rejects(client.report(14), /Période invalide/);
});

test('GA4 is disabled without a numeric property ID or credentials', () => {
  const encoded = Buffer.from(JSON.stringify(credentials)).toString('base64');
  assert.equal(ga4FromEnvironment({ GA4_CREDENTIALS: encoded }), null);
  assert.equal(ga4FromEnvironment({ GA4_PROPERTY_ID: '123456' }), null);
  assert.ok(ga4FromEnvironment({ GA4_PROPERTY_ID: 'properties/123456', GA4_CREDENTIALS: encoded }));
  assert.throws(() => ga4FromEnvironment({ GA4_PROPERTY_ID: '1', GA4_CREDENTIALS: '{"client_email":"x"}' }), /invalide/);
});
