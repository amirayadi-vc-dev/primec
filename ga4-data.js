const fs = require('node:fs');
const crypto = require('node:crypto');

const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const DATA_API = 'https://analyticsdata.googleapis.com/v1beta';
const PERIODS = [7, 30, 90];
const CACHE_MS = 5 * 60 * 1000;

const httpError = (status, message) => Object.assign(new Error(message), { status });

// GA4_CREDENTIALS: service-account JSON, raw or base64. GA4_CREDENTIALS_FILE / GOOGLE_APPLICATION_CREDENTIALS: path to that JSON.
function readCredentials(env) {
  let raw = (env.GA4_CREDENTIALS || '').trim();
  const file = env.GA4_CREDENTIALS_FILE || env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!raw && file) raw = fs.readFileSync(file, 'utf8');
  if (!raw) return null;
  if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
  const credentials = JSON.parse(raw);
  if (!credentials.client_email || !credentials.private_key) throw new Error('GA4_CREDENTIALS : clé de compte de service invalide.');
  return credentials;
}

const base64url = value => Buffer.from(value).toString('base64url');

function createGa4Client({ propertyId, credentials, fetch = globalThis.fetch, now = () => Date.now() }) {
  let token = null, pendingToken = null;
  const cache = new Map();

  function accessToken() {
    if (token && token.expires > now() + 60000) return Promise.resolve(token.value);
    pendingToken ||= requestToken().finally(() => { pendingToken = null; });
    return pendingToken;
  }

  async function requestToken() {
    const tokenUri = credentials.token_uri || 'https://oauth2.googleapis.com/token';
    const iat = Math.floor(now() / 1000);
    const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({ iss: credentials.client_email, scope: SCOPE, aud: tokenUri, iat, exp: iat + 3600 }))}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), credentials.private_key).toString('base64url');
    const response = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw httpError(502, `Connexion Google refusée : ${body.error_description || body.error || response.status}`);
    token = { value: body.access_token, expires: now() + (body.expires_in || 3600) * 1000 };
    return token.value;
  }

  async function call(method, body) {
    const response = await fetch(`${DATA_API}/properties/${propertyId}:${method}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw httpError(502, `Google Analytics : ${data.error?.message || response.status}`);
    return data;
  }

  const range = days => ({ startDate: `${days - 1}daysAgo`, endDate: 'today' });
  const top = (dimension, metric, limit) => ({
    dateRanges: [], dimensions: [{ name: dimension }], metrics: [{ name: metric }],
    orderBys: [{ metric: { metricName: metric }, desc: true }], limit
  });
  const rows = report => report?.rows || [];
  const dims = row => row.dimensionValues.map(value => value.value);
  const num = (row, index = 0) => Number(row.metricValues[index]?.value) || 0;

  async function fetchReport(days) {
    const current = range(days);
    const previous = { startDate: `${days * 2 - 1}daysAgo`, endDate: `${days}daysAgo` };
    const requests = [
      { dateRanges: [current, previous], metrics: ['activeUsers', 'sessions', 'screenPageViews', 'averageSessionDuration'].map(name => ({ name })) },
      { dateRanges: [current], dimensions: [{ name: 'date' }], metrics: [{ name: 'activeUsers' }], orderBys: [{ dimension: { dimensionName: 'date' } }], limit: 400 },
      { ...top('pagePathPlusQueryString', 'screenPageViews', 10), dimensions: [{ name: 'pageTitle' }, { name: 'pagePathPlusQueryString' }] },
      top('sessionSource', 'sessions', 6),
      top('deviceCategory', 'activeUsers', 5)
    ].map(request => ({ ...request, dateRanges: request.dateRanges.length ? request.dateRanges : [current] }));
    const [batch, countries] = await Promise.all([
      call('batchRunReports', { requests }),
      call('runReport', { ...top('countryId', 'activeUsers', 6), dateRanges: [current] })
    ]);
    const [kpi, daily, pages, sources, devices] = batch.reports || [];

    // With two date ranges GA adds a "dateRange" dimension (date_range_0 = current, date_range_1 = previous).
    const totals = { current: [0, 0, 0, 0], previous: [0, 0, 0, 0] };
    rows(kpi).forEach(row => {
      const key = row.dimensionValues?.[0]?.value === 'date_range_1' ? 'previous' : 'current';
      totals[key] = [0, 1, 2, 3].map(index => num(row, index));
    });
    const toTotals = ([users, sessions, pageViews, duration]) => ({ users, sessions, pageViews, duration: Math.round(duration) });

    const byDate = new Map(rows(daily).map(row => [dims(row)[0], num(row)]));
    const today = new Date(now());
    const dailySeries = Array.from({ length: days }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - index));
      const key = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
      return { date: `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6)}`, value: byDate.get(key) || 0 };
    });
    const bars = report => rows(report).map(row => [dims(row)[0], num(row)]);

    return {
      configured: true,
      propertyId,
      days,
      updatedAt: new Date(now()).toISOString(),
      totals: toTotals(totals.current),
      previous: toTotals(totals.previous),
      daily: dailySeries,
      pages: rows(pages).map(row => { const [title, path] = dims(row); return { title, path, views: num(row) }; }),
      sources: bars(sources),
      devices: bars(devices),
      countries: bars(countries)
    };
  }

  return {
    async report(days) {
      if (!PERIODS.includes(days)) throw httpError(400, 'Période invalide (7, 30 ou 90 jours).');
      const cached = cache.get(days);
      if (cached && cached.expires > now()) return cached.value;
      const value = await fetchReport(days);
      cache.set(days, { value, expires: now() + CACHE_MS });
      return value;
    }
  };
}

function ga4FromEnvironment(env = process.env, options = {}) {
  const propertyId = String(env.GA4_PROPERTY_ID || '').replace(/^properties\//, '').trim();
  if (!/^\d+$/.test(propertyId)) return null;
  const credentials = readCredentials(env);
  return credentials ? createGa4Client({ propertyId, credentials, ...options }) : null;
}

module.exports = { createGa4Client, ga4FromEnvironment, readCredentials, PERIODS };
