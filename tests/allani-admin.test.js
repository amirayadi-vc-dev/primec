const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const password = 'isolated-admin-test-password';
const fixtureFiles = [
  'server.js', 'storage.js', 'ga4-data.js', 'admin.html', 'index.html', 'i18n.js', 'social-links.js', 'meta-feed.js',
  'front-office/sync.js', 'front-office/admin-i18n.js', 'front-office/contact.js',
  'front-office/analytics.js', 'front-office/demo-admin.js', 'front-office/info-page.js', 'front-office/assets/logo.jpg'
];

test('live site renders the Prime Cars footer without the demo notice', () => {
  const { renderLiveSite } = require('../front-office/sync');
  const html = renderLiveSite({ data: { cars: [], social: { posts: [] } } });
  const footer = html.match(/<footer class="footer">[\s\S]*?<\/footer>/)?.[0];
  assert.ok(footer);
  assert.match(footer, /class="logo-img footer-logo" aria-label="Prime Cars, accueil"/);
  assert.match(footer, /class="footer-contact"/);
  assert.match(footer, /© Prime Cars · 2026/);
  assert.doesNotMatch(html, /DEMO MOCK-UP|MAQUETTE DE DÉMONSTRATION|Concept de marque/);
});

async function unusedPort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return port;
}

test('production rejects unsafe configuration before opening a listener', () => {
  const env = { ...process.env, NODE_ENV: 'production', DATABASE_URL: '', DATABASE_URL_POOLED: '',
    ADMIN_PASSWORD: password, BASE_URL: 'https://example.com' };
  for (const [overrides, message] of [
    [{}, /DATABASE_URL/],
    [{ DATABASE_URL: 'postgres://localhost/example', ADMIN_PASSWORD: '' }, /ADMIN_PASSWORD/],
    [{ DATABASE_URL: 'postgres://localhost/example', BASE_URL: 'http://example.com' }, /BASE_URL/],
    [{ DATABASE_URL: 'postgres://localhost/example', BASE_URL: 'https://example.com/path' }, /BASE_URL/]
  ]) {
    const result = spawnSync(process.execPath, [path.join(root, 'server.js')], {
      cwd: root, env: { ...env, ...overrides }, encoding: 'utf8', timeout: 10000
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
  }
});

test('vehicle uploads accept 25 photos and reject a 26th', async t => {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-limit-test-'));
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const exited = new Promise(resolve => server.once('exit', resolve));
      server.kill();
      await exited;
    }
    await fs.rm(fixture, { recursive: true, force: true });
  });
  const dataDir = path.join(fixture, 'data');
  await fs.mkdir(dataDir);
  await fs.writeFile(path.join(dataDir, 'cars.json'), '[]');
  await fs.writeFile(path.join(dataDir, 'social.json'), JSON.stringify({ posts: [], live: { active: false } }));
  const port = await unusedPort();
  const base = `http://127.0.0.1:${port}`;
  let output = '';
  server = spawn(process.execPath, [path.join(root, 'server.js')], {
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port), ADMIN_PASSWORD: password, BASE_URL: base,
      DATABASE_URL: '', DATABASE_URL_POOLED: '', DATABASE_SCHEMA: '', DATA_DIR: dataDir,
      UPLOAD_DIR: path.join(fixture, 'uploads'), STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '',
      MAMO_API_KEY: '', ADMIN_EMAIL: '', RESEND_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stdout.on('data', chunk => { output += chunk; });
  server.stderr.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 10000;
  while (true) {
    if (server.exitCode !== null) throw new Error(`Test server exited: ${output}`);
    try { if ((await fetch(`${base}/api/social`)).ok) break; }
    catch (error) {
      if (Date.now() > deadline) throw new Error(`Test server did not start: ${output}`, { cause: error });
    }
    if (Date.now() > deadline) throw new Error(`Test server did not start: ${output}`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const login = await fetch(`${base}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const request = (url, options = {}) => fetch(base + url, {
    ...options, headers: { ...options.headers, Cookie: cookie }
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64');
  const photosForm = count => {
    const body = new FormData();
    for (const [key, value] of Object.entries({
      brand: 'Test', name: 'Test car', year: '2025', km: '1000', price: '12000',
      fuel: 'Essence', origin: 'France', kind: 'occasion', status: 'available'
    })) body.set(key, value);
    for (let index = 0; index < count; index++) body.append('photos', new Blob([png], { type: 'image/png' }), `test-${index}.png`);
    return body;
  };
  const create = await request('/api/admin/cars', { method: 'POST', body: photosForm(25) });
  assert.equal(create.status, 201);
  const car = await create.json();
  assert.equal(car.images.length, 25);
  assert.equal(car.image, car.images[0]);
  const carUrl = `/api/admin/cars/${encodeURIComponent(car.id)}`;
  const update = await request(carUrl, { method: 'PUT', body: photosForm(25) });
  assert.equal(update.status, 200);
  const updatedPhotos = (await update.json()).images;
  assert.equal(updatedPhotos.length, 25);
  const excessCreate = await request('/api/admin/cars', { method: 'POST', body: photosForm(26) });
  assert.equal(excessCreate.status, 400);
  assert.match((await excessCreate.json()).error, /Envoi des photos invalide/);
  const excessUpdate = await request(carUrl, { method: 'PUT', body: photosForm(26) });
  assert.equal(excessUpdate.status, 400);
  assert.match((await excessUpdate.json()).error, /Envoi des photos invalide/);
  const savedCar = (await (await fetch(`${base}/api/cars`)).json()).find(item => item.id === car.id);
  assert.deepEqual(savedCar.images, updatedPhotos);
});

test('Node /allani is authenticated and editable; the static snapshot uses an isolated demo', async t => {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'allani-admin-test-'));
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const exited = new Promise(resolve => server.once('exit', resolve));
      server.kill();
      await exited;
    }
    await fs.rm(fixture, { recursive: true, force: true });
  });
  for (const file of fixtureFiles) {
    const destination = path.join(fixture, file);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(path.join(root, file), destination);
  }
  await fs.mkdir(path.join(fixture, 'data'), { recursive: true });
  await fs.writeFile(path.join(fixture, 'data', 'cars.json'), '[]');
  await fs.writeFile(path.join(fixture, 'data', 'social.json'), JSON.stringify({ posts: [], live: { active: false } }));
  const port = await unusedPort();
  const base = `http://127.0.0.1:${port}`;
  const sentEmails = [];
  const resend = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      sentEmails.push({ authorization: req.headers.authorization, ...JSON.parse(body) });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"id":"test"}');
    });
  });
  await new Promise(resolve => resend.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => resend.close(resolve)));
  let output = '';
  server = spawn(process.execPath, [path.join(fixture, 'server.js')], {
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port), ADMIN_PASSWORD: password, BASE_URL: base,
      ADMIN_EMAIL: 'admin@example.com', RESEND_API_KEY: 're_test', RESEND_API_URL: `http://127.0.0.1:${resend.address().port}/emails`,
      DATABASE_URL: '', DATABASE_URL_POOLED: '', DATABASE_SCHEMA: '', DATA_DIR: '', UPLOAD_DIR: '',
      STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '', MAMO_API_KEY: '',
      NODE_PATH: [path.join(root, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stdout.on('data', chunk => { output += chunk; });
  server.stderr.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 10000;
  while (true) {
    if (server.exitCode !== null) throw new Error(`Test server exited: ${output}`);
    try { await fetch(`${base}/api/social`); break; }
    catch (error) {
      if (Date.now() > deadline) throw new Error(`Test server did not start: ${output}`, { cause: error });
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  const page = await fetch(`${base}/allani?section=add-car&lang=en`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  const html = await page.text();
  assert.match(html, /const adminReadOnly = false;/);
  assert.match(html, /api\('\/api\/admin\/me'\)\.then\(showApp\)\.catch\(showLogin\)/);
  assert.match(html, /id="f-photos"/);
  assert.match(html, /<label for="f-carOrigin">Regional specs :<\/label><select id="f-carOrigin" name="carOrigin">/);
  for (const regionalSpec of ['GCC', 'Chinese', 'American', 'Canadian', 'European', 'Japanese', 'Korean', 'Other']) {
    assert.match(html, new RegExp(`<option>${regionalSpec}</option>`));
  }
  assert.match(html, /id="f-origin" name="origin"/);
  assert.match(html, /id="f-transmission" name="transmission"><option value="">À confirmer<\/option><option>Manuelle<\/option><option>Automatique<\/option>/);
  assert.doesNotMatch(html, /const snapshot = /);
  assert.doesNotMatch(html, /#logout, #car-form \.actions/);
  assert.match(html, /class="light hidden" id="logout"/);
  assert.equal((await fetch(`${base}/allani/?section=social&lang=ar`)).status, 200);
  assert.equal((await fetch(`${base}/admin`)).status, 404);
  assert.equal((await fetch(`${base}/admin?section=add-car&lang=en`)).status, 404);

  for (const route of ['/info', '/info/']) {
    const info = await fetch(`${base}${route}`);
    assert.equal(info.status, 200);
    assert.equal(info.headers.get('cache-control'), 'no-store');
    const infoHtml = await info.text();
    assert.match(infoHtml, /Prime Cars · Liens & réseaux sociaux/);
    assert.ok(infoHtml.includes('<meta property="og:url" content="https://primecar-uae-tunis.com/info/">'));
    assert.ok(infoHtml.includes('<a class="cta" href="/">'));
    assert.match(infoHtml, /data:image\/jpeg;base64,/);
  }

  for (const route of ['/qrcode', '/qrcode/']) {
    const response = await fetch(`${base}${route}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const card = await response.text();
    assert.match(card, /Scannez-moi/);
    assert.ok(card.includes('QR code : https://primecar-uae-tunis.com/info/'));
    assert.ok(card.includes('href="/qrcode/qr-code.svg"'));
  }
  const qrDownload = await fetch(`${base}/qrcode/qr-code.svg`);
  assert.equal(qrDownload.status, 200);
  assert.match(qrDownload.headers.get('content-type'), /^image\/svg\+xml/);
  assert.equal(qrDownload.headers.get('cache-control'), 'no-store');
  assert.ok((await qrDownload.text()).includes('QR code : https://primecar-uae-tunis.com/info/'));
  assert.match((await fetch(`${base}/qrcode/qr-code.svg/`)).headers.get('content-type'), /^image\/svg\+xml/);
  for (const [slug, name] of [['fares-allani', 'Fares Allani'], ['adel-rjaibi', 'Adel Rjaibi']]) {
    for (const suffix of ['', '/']) {
      const badge = await fetch(`${base}/qrcode/${slug}${suffix}`);
      assert.equal(badge.status, 200);
      assert.equal(badge.headers.get('cache-control'), 'no-store');
      const html = await badge.text();
      assert.ok(html.includes(`<p class="badge-name">${name}</p>`));
      assert.ok(html.includes('QR code : https://primecar-uae-tunis.com/info/'));
      assert.ok(html.includes('href="/qrcode/qr-code.svg"'));
    }
  }
  assert.equal((await fetch(`${base}/qrcode/unknown`)).status, 404);

  assert.equal((await fetch(`${base}/api/admin/me`)).status, 401);
  assert.equal((await fetch(`${base}/api/admin/cars`, { method: 'POST' })).status, 401);
  assert.equal((await fetch(`${base}/api/admin/social`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/admin/meta/status`)).status, 401);
  assert.equal((await fetch(`${base}/api/admin/static-site`, { method: 'PUT', body: new FormData() })).status, 401);
  const login = await fetch(`${base}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password })
  });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /Max-Age=28800\b/);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const request = (url, options = {}) => fetch(base + url, {
    ...options, headers: { ...options.headers, Cookie: cookie }
  });
  assert.deepEqual(await (await request('/api/admin/meta/status')).json(), {
    configured: false, connected: false, pageName: '', instagram: false,
    pending: false, updatedAt: null, count: 0, error: ''
  });
  assert.equal((await request('/api/admin/meta/connect')).status, 503);
  assert.equal((await request('/api/admin/me')).status, 200);
  const carFields = {
    brand: 'Test', name: 'Test car', year: '2025', km: '1000', price: '12000',
    fuel: 'Essence', origin: 'France', kind: 'occasion', status: 'available'
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(carFields)) form.append(key, value);
  form.set('color', '  Noir métallisé  ');
  form.set('carOrigin', 'GCC');
  form.set('transmission', 'Manuelle');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64');
  form.append('photos', new Blob([png], { type: 'image/png' }), 'test.png');
  const create = await request('/api/admin/cars', { method: 'POST', body: form });
  assert.equal(create.status, 201);
  const car = await create.json();
  assert.equal(car.name, 'Test car');
  assert.equal(car.color, 'Noir métallisé');
  assert.equal(car.carOrigin, 'GCC');
  assert.equal(car.transmission, 'Manuelle');
  assert.equal(car.origin, 'France');
  assert.equal(car.images.length, 1);
  assert.equal((await fetch(base + car.image)).status, 200);
  const publicCar = (await (await fetch(`${base}/api/cars`)).json())[0];
  assert.equal(publicCar.id, car.id);
  assert.equal(publicCar.color, 'Noir métallisé');
  assert.equal(publicCar.carOrigin, 'GCC');
  assert.equal(publicCar.transmission, 'Manuelle');

  const carUpdate = new FormData();
  for (const [key, value] of Object.entries(carFields)) carUpdate.set(key, value);
  const updateCar = () => request(`/api/admin/cars/${encodeURIComponent(car.id)}`, { method: 'PUT', body: carUpdate });
  carUpdate.set('transmission', 'Automatique');
  assert.equal((await (await updateCar()).json()).transmission, 'Automatique');
  carUpdate.delete('transmission');
  assert.equal((await (await updateCar()).json()).transmission, 'Automatique');
  carUpdate.set('transmission', 'CVT');
  const invalidTransmission = await updateCar();
  assert.equal(invalidTransmission.status, 400);
  assert.match((await invalidTransmission.json()).error, /Transmission invalide/);
  assert.equal((await (await fetch(`${base}/api/cars`)).json())[0].transmission, 'Automatique');
  carUpdate.set('transmission', '');
  assert.equal((await (await updateCar()).json()).transmission, '');
  carUpdate.delete('transmission');
  carUpdate.set('origin', 'Corée');
  const koreanUpdate = await updateCar();
  assert.equal(koreanUpdate.status, 200);
  assert.equal((await koreanUpdate.json()).origin, 'Corée');
  assert.equal((await (await fetch(`${base}/api/cars`)).json())[0].origin, 'Corée');
  carUpdate.set('carOrigin', 'American');
  carUpdate.set('origin', 'Dubaï');
  const originUpdate = await updateCar();
  assert.equal(originUpdate.status, 200);
  assert.equal((await originUpdate.json()).carOrigin, 'American');
  carUpdate.delete('carOrigin');
  const preservedOrigin = await (await updateCar()).json();
  assert.equal(preservedOrigin.carOrigin, 'American');
  assert.equal(preservedOrigin.origin, 'Dubaï');
  carUpdate.set('origin', 'GCC');
  const invalidLocation = await updateCar();
  assert.equal(invalidLocation.status, 400);
  assert.match((await invalidLocation.json()).error, /Localisation invalide/);
  carUpdate.set('origin', 'Dubaï');
  carUpdate.set('carOrigin', 'Américaine');
  const invalidOrigin = await updateCar();
  assert.equal(invalidOrigin.status, 400);
  assert.match((await invalidOrigin.json()).error, /Spécification régionale invalide/);
  assert.equal((await (await fetch(`${base}/api/cars`)).json())[0].carOrigin, 'American');
  carUpdate.set('carOrigin', '');
  assert.equal((await (await updateCar()).json()).carOrigin, '');
  carUpdate.delete('carOrigin');
  carUpdate.set('color', '  Bleu polaire satiné  ');
  const coloredUpdate = await updateCar();
  assert.equal(coloredUpdate.status, 200);
  assert.equal((await coloredUpdate.json()).color, 'Bleu polaire satiné');
  carUpdate.delete('color');
  assert.equal((await (await updateCar()).json()).color, 'Bleu polaire satiné');
  carUpdate.set('color', 'x'.repeat(41));
  const invalidColor = await updateCar();
  assert.equal(invalidColor.status, 400);
  assert.match((await invalidColor.json()).error, /Couleur invalide/);
  assert.equal((await (await fetch(`${base}/api/cars`)).json())[0].color, 'Bleu polaire satiné');
  carUpdate.set('color', '');
  assert.equal((await (await updateCar()).json()).color, '');
  carUpdate.delete('color');
  carUpdate.set('seats', '5');
  carUpdate.set('description', '  Berline très propre  ');
  carUpdate.set('equipment', '  GPS\nCaméra de recul  ');
  carUpdate.set('history', '  Entretien constructeur  ');
  const detailed = await (await updateCar()).json();
  assert.equal(detailed.seats, 5);
  assert.equal(detailed.description, 'Berline très propre');
  assert.equal(detailed.equipment, 'GPS\nCaméra de recul');
  assert.equal(detailed.history, 'Entretien constructeur');
  carUpdate.set('seats', '99');
  const invalidSeats = await updateCar();
  assert.equal(invalidSeats.status, 400);
  assert.match((await invalidSeats.json()).error, /Nombre de places invalide/);
  carUpdate.set('seats', '');
  assert.equal((await (await updateCar()).json()).seats, null);

  const legacyForm = new FormData();
  for (const [key, value] of Object.entries(carFields)) legacyForm.set(key, value);
  legacyForm.set('photos', new Blob([png], { type: 'image/png' }), 'test.png');
  const legacyCreate = await request('/api/admin/cars', { method: 'POST', body: legacyForm });
  assert.equal(legacyCreate.status, 201);
  const legacyCar = await legacyCreate.json();
  assert.equal(legacyCar.color, undefined);
  assert.equal(legacyCar.carOrigin, undefined);
  assert.equal(legacyCar.transmission, undefined);
  assert.equal(legacyCar.origin, 'France');
  assert.equal((await request(`/api/admin/cars/${encodeURIComponent(legacyCar.id)}`, { method: 'DELETE' })).status, 200);

  const social = await request('/api/admin/social', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tiktokUsername: '@test', posts: [], live: { active: false } })
  });
  assert.equal(social.status, 200);
  assert.equal((await social.json()).tiktokUsername, 'test');
  const connectedPost = { url: 'https://www.instagram.com/p/ABC123/', platform: 'instagram', type: 'post', embed: 'https://www.instagram.com/p/ABC123/embed' };
  await fs.writeFile(path.join(fixture, 'data', 'meta-feed.json'), JSON.stringify({ posts: [connectedPost], connected: true }));
  const publicSocial = await (await fetch(`${base}/api/social`)).json();
  assert.equal(publicSocial.metaConnected, true);
  assert.equal(publicSocial.posts[0].url, connectedPost.url);
  assert.deepEqual((await (await request('/api/admin/social')).json()).posts, []);
  assert.equal((await request('/api/admin/meta/disconnect', { method: 'POST' })).status, 200);
  assert.deepEqual((await (await fetch(`${base}/api/social`)).json()).posts, []);
  const liveSocial = body => request('/api/admin/social', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instagramUsername: '@test', posts: [], live: { active: true, platform: 'instagram', ...body } }) });
  assert.equal((await liveSocial({ player: 'http://insecure.example.com/' })).status, 400);
  const liveSaved = await liveSocial({ player: 'https://youtu.be/dQw4w9WgXcQ' });
  assert.equal(liveSaved.status, 200);
  assert.equal((await liveSaved.json()).live.player, 'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1');
  const appointment = await request('/api/admin/appointments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ carId: car.id, date: new Date(Date.now() + 86400000).toISOString(),
      name: 'Test customer', email: 'test@example.com', phone: '', note: '' })
  });
  assert.equal(appointment.status, 201);
  assert.equal((await request('/api/admin/reservations')).status, 200);
  const initialSettings = (await (await request('/api/admin/static-site')).json()).settings;
  const siteFields = {
    siteUrl: '', title: initialSettings.title, description: initialSettings.description,
    phone: initialSettings.contact.phone, phoneDisplay: initialSettings.contact.phoneDisplay,
    whatsapp: initialSettings.contact.whatsapp, email: initialSettings.contact.email
  };
  const siteForm = (image, extra = {}) => {
    const body = new FormData();
    for (const [key, value] of Object.entries({ ...siteFields, ...extra })) body.set(key, value);
    if (image) body.set('wallpaper', image, 'wallpaper.png');
    return body;
  };
  const updateSite = body => request('/api/admin/static-site', { method: 'PUT', body });
  assert.match(await (await fetch(base)).text(), /photo-1492144534655-ae79c964c9d7/);
  assert.equal((await updateSite(siteForm(new Blob(['bad type'], { type: 'image/svg+xml' })))).status, 400);
  assert.equal((await updateSite(siteForm(new Blob(['not a PNG'], { type: 'image/png' })))).status, 400);
  assert.equal((await updateSite(siteForm(new Blob([Buffer.alloc(8 * 1024 * 1024 + 1)], { type: 'image/png' })))).status, 400);
  assert.equal((await updateSite(siteForm(new Blob([png], { type: 'image/png' }), { resetWallpaper: 'true' }))).status, 400);
  const wallpaperUpdate = await updateSite(siteForm(new Blob([png], { type: 'image/png' })));
  assert.equal(wallpaperUpdate.status, 200, `${await wallpaperUpdate.clone().text()}\n${output}`);
  const wallpaper = (await wallpaperUpdate.json()).settings.wallpaperImage;
  assert.match(wallpaper, /^\/uploads\/[a-f0-9]{24}\.png$/);
  assert.deepEqual(Buffer.from(await (await fetch(base + wallpaper)).arrayBuffer()), png);
  assert.ok((await (await fetch(base)).text()).includes(`<div class="hero"><img src="${wallpaper}" alt="">`));
  const generatedHome = await fs.readFile(path.join(fixture, 'front-office', 'index.html'), 'utf8');
  assert.ok(generatedHome.includes(`<div class="hero"><img src="data:image/png;base64,${png.toString('base64')}" alt="">`));
  const generatedAdmin = await fs.readFile(path.join(fixture, 'front-office', 'allani', 'index.html'), 'utf8');
  assert.ok(generatedAdmin.includes(`data:image/png;base64,${png.toString('base64')}`));
  assert.ok(generatedAdmin.includes("options.method === 'PUT' ? 'Modifications enregistrées dans la démo uniquement.' : 'Simulation terminée. Aucun fichier publié ni modifié.'"));
  const jsonSettings = await request('/api/admin/static-site', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...siteFields, contact: initialSettings.contact })
  });
  assert.equal(jsonSettings.status, 200);
  assert.equal((await jsonSettings.json()).settings.wallpaperImage, wallpaper);
  const configuredUrl = 'https://primec-dev.up.railway.app';
  const qrSettings = await updateSite(siteForm(null, { siteUrl: configuredUrl }));
  assert.equal(qrSettings.status, 200);
  const configuredInfo = await (await fetch(`${base}/info/`)).text();
  assert.ok(configuredInfo.includes(`<link rel="canonical" href="${configuredUrl}/info/">`));
  assert.ok(configuredInfo.includes('<a class="cta" href="/">'));
  assert.ok((await fs.readFile(path.join(fixture, 'front-office', 'info', 'index.html'), 'utf8')).includes('<a class="cta" href="/">'));
  const configuredCard = await (await fetch(`${base}/qrcode`)).text();
  const configuredSvg = await (await fetch(`${base}/qrcode/qr-code.svg`)).text();
  assert.ok(configuredCard.includes(`QR code : ${configuredUrl}/info/`));
  assert.ok(configuredCard.includes(configuredSvg.trim()));
  assert.ok((await fs.readFile(path.join(fixture, 'front-office', 'qrcode', 'index.html'), 'utf8')).includes(`QR code : ${configuredUrl}/info/`));
  assert.equal(await fs.readFile(path.join(fixture, 'front-office', 'qrcode', 'qr-code.svg'), 'utf8'), configuredSvg);
  for (const [slug, name] of [['fares-allani', 'Fares Allani'], ['adel-rjaibi', 'Adel Rjaibi']]) {
    const liveBadge = await (await fetch(`${base}/qrcode/${slug}`)).text();
    assert.ok(liveBadge.includes(`<p class="badge-name">${name}</p>`));
    assert.ok(liveBadge.includes(`QR code : ${configuredUrl}/info/`));
    const staticBadge = await fs.readFile(path.join(fixture, 'front-office', 'qrcode', slug, 'index.html'), 'utf8');
    assert.ok(staticBadge.includes(`<p class="badge-name">${name}</p>`));
    assert.ok(staticBadge.includes(`QR code : ${configuredUrl}/info/`));
    assert.ok(staticBadge.includes('href="../qr-code.svg"'));
  }
  assert.equal((await updateSite(siteForm(null, { shippingFrance: '-1' }))).status, 400);
  assert.equal((await updateSite(siteForm(null, { insuranceRate: '101' }))).status, 400);
  const shippingUpdate = await updateSite(siteForm(null, { shippingFrance: '5100', shippingDubai: '9200', shippingSuv: '1800', insuranceRate: '1.5', supportFee: '1300' }));
  assert.equal(shippingUpdate.status, 200);
  const shipping = { france: 5100, dubai: 9200, suv: 1800, insuranceRate: 1.5, support: 1300 };
  assert.deepEqual((await shippingUpdate.json()).settings.shipping, shipping);
  assert.ok((await (await fetch(base)).text()).includes(`window.SITE_SHIPPING = ${JSON.stringify(shipping)};`));
  assert.ok((await fs.readFile(path.join(fixture, 'front-office', 'index.html'), 'utf8')).includes(`window.SITE_SHIPPING = ${JSON.stringify(shipping)};`));
  assert.equal((await updateSite(siteForm(null, { exportCustoms: '-5' }))).status, 400);
  const exportRates = { france: 6000, dubai: 9900, suv: 1600, insuranceRate: 2, support: 2000, customs: 700 };
  const exportUpdate = await updateSite(siteForm(null, { exportFrance: '6000', exportDubai: '9900', exportSuv: '1600', exportInsuranceRate: '2', exportSupport: '2000', exportCustoms: '700' }));
  assert.equal(exportUpdate.status, 200);
  const exportSettings = (await exportUpdate.json()).settings;
  assert.deepEqual(exportSettings.exportShipping, exportRates);
  assert.deepEqual(exportSettings.shipping, shipping);
  const liveHome = await (await fetch(base)).text();
  assert.ok(liveHome.includes(`window.SITE_EXPORT_SHIPPING = ${JSON.stringify(exportRates)};`));
  assert.ok(liveHome.includes("const EXPORT_API='/api/export-requests';"));
  assert.ok((await fs.readFile(path.join(fixture, 'front-office', 'index.html'), 'utf8')).includes("const EXPORT_API='';"));

  const exportRequest = body => fetch(`${base}/api/export-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const validExport = { brand: 'Toyota', model: 'Land Cruiser', year: 2021, km: 45000, vin: 'jtmhv05j604123456', listingUrl: 'https://example.com/annonce', departureCountry: 'France', departureCity: 'Marseille', value: 200000, vehicleType: 'suv', condition: 'occasion', customs: true, name: 'Client export', email: 'export@example.com', phone: '+216 20 000 000', note: 'Disponible en mai' };
  assert.equal((await exportRequest({ ...validExport, brand: '' })).status, 400);
  assert.equal((await exportRequest({ ...validExport, vin: 'IOQ123' })).status, 400);
  assert.equal((await exportRequest({ ...validExport, listingUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await exportRequest({ ...validExport, departureCountry: 'Autre' })).status, 400);
  assert.equal((await exportRequest({ ...validExport, year: new Date().getFullYear() + 2 })).status, 400);
  const created = await exportRequest(validExport);
  assert.equal(created.status, 201);
  // 200000 + (6000 + 1600 SUV) + 2 % insurance + 2000 support + 700 customs
  assert.deepEqual((await created.json()).estimate, { shipping: 7600, insurance: 4000, support: 2000, customs: 700, total: 214300 });
  const otherCountry = await exportRequest({ ...validExport, departureCountry: 'Autre', otherCountry: 'Allemagne', customs: false });
  assert.equal(otherCountry.status, 201);
  assert.equal((await otherCountry.json()).estimate.total, null);
  assert.equal((await fetch(`${base}/api/admin/export-requests`)).status, 401);
  const exportList = await (await request('/api/admin/export-requests')).json();
  assert.deepEqual(exportList.map(item => item.otherCountry), ['Allemagne', '']);
  assert.equal(exportList[1].vin, 'JTMHV05J604123456');
  assert.equal(exportList[1].status, 'new');
  const exportId = encodeURIComponent(exportList[1].id);
  const patchExport = status => request(`/api/admin/export-requests/${exportId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
  assert.equal((await patchExport('bogus')).status, 400);
  assert.equal((await (await patchExport('quoted')).json()).status, 'quoted');
  assert.equal((await request(`/api/admin/export-requests/${exportId}`, { method: 'DELETE' })).status, 200);
  assert.equal((await (await request('/api/admin/export-requests')).json()).length, 1);
  const restored = await updateSite(siteForm(null, { resetWallpaper: 'true' }));
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).settings.wallpaperImage, '');
  assert.match(await (await fetch(base)).text(), /photo-1492144534655-ae79c964c9d7/);
  assert.match(await fs.readFile(path.join(fixture, 'front-office', 'index.html'), 'utf8'), /photo-1492144534655-ae79c964c9d7/);
  const defaultAnalytics = await request('/api/admin/analytics');
  assert.equal(defaultAnalytics.status, 200);
  assert.equal((await defaultAnalytics.json()).measurementId, 'GTM-5JZR3S3Q');
  assert.equal((await (await request('/api/admin/analytics/report?days=30')).json()).configured, false);
  const saveAnalytics = measurementId => request('/api/admin/analytics', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ measurementId }) });
  assert.equal((await saveAnalytics('UA-12345')).status, 400);
  assert.equal((await (await saveAnalytics('gtm-5jzr3s3q')).json()).measurementId, 'GTM-5JZR3S3Q');
  const trackedSite = await fs.readFile(path.join(fixture, 'front-office', 'index.html'), 'utf8');
  assert.match(trackedSite, /"measurementId":"GTM-5JZR3S3Q"/);
  assert.match(trackedSite, /googletagmanager\.com\/gtm\.js/);
  for (const page of ['info/index.html', 'qr/index.html', 'qrcode/index.html', 'allani/index.html']) assert.match(await fs.readFile(path.join(fixture, 'front-office', page), 'utf8'), /"measurementId":"GTM-5JZR3S3Q"/, page);
  for (const route of ['/', '/info', '/qrcode', '/allani']) assert.match(await (await fetch(`${base}${route}`)).text(), /"measurementId":"GTM-5JZR3S3Q"/, route);
  const resetAnalytics = await saveAnalytics('');
  assert.equal(resetAnalytics.status, 200);
  assert.equal((await resetAnalytics.json()).measurementId, 'GTM-5JZR3S3Q');
  const publish = await request('/api/admin/static-site/publish', { method: 'POST' });
  assert.equal(publish.status, 200, `${await publish.text()}\n${output}`);
  const snapshot = await fs.readFile(path.join(fixture, 'front-office', 'allani', 'index.html'), 'utf8');
  assert.match(snapshot, /const adminReadOnly = false;/);
  assert.match(snapshot, /const demoAdminApi = createDemoAdminApi\(/);
  assert.match(snapshot, /"measurementId":"GTM-5JZR3S3Q"/);
  assert.match(snapshot, /ID enregistré dans la démo uniquement\. Aucun suivi activé\./);
  assert.doesNotMatch(snapshot, /api\('\/api\/admin\/me'\)\.then\(showApp\)/);
  assert.match(snapshot, /Test car/);
  const logout = await request('/api/admin/logout', { method: 'POST' });
  assert.equal(logout.status, 200);
  assert.equal((await request('/api/admin/me')).status, 401);

  const signIn = (secret, remember) => fetch(`${base}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: secret, remember })
  });
  const remembered = await signIn(password, true);
  assert.equal(remembered.status, 200);
  assert.match(remembered.headers.get('set-cookie'), /Max-Age=604800\b/);
  const rememberedCookie = remembered.headers.get('set-cookie').split(';')[0];

  const confirmReset = (token, newPassword) => fetch(`${base}/api/admin/password-reset/confirm`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password: newPassword })
  });
  assert.equal((await fetch(`${base}/api/admin/password-reset`, { method: 'POST' })).status, 200);
  assert.equal((await fetch(`${base}/api/admin/password-reset`, { method: 'POST' })).status, 429);
  assert.equal(sentEmails.length, 1);
  assert.deepEqual(sentEmails[0].to, ['admin@example.com']);
  assert.equal(sentEmails[0].authorization, 'Bearer re_test');
  const token = sentEmails[0].text.match(/\/allani#reset=([a-f0-9]{64})/)[1];
  assert.equal((await confirmReset('0'.repeat(64), 'another-new-password')).status, 400);
  assert.equal((await confirmReset(token, 'too-short')).status, 400);
  const newPassword = 'brand-new-admin-password';
  assert.equal((await confirmReset(token, newPassword)).status, 200);
  assert.equal((await confirmReset(token, 'yet-another-password')).status, 400);
  assert.equal((await fetch(`${base}/api/admin/me`, { headers: { Cookie: rememberedCookie } })).status, 401);
  assert.equal((await signIn(password)).status, 401);
  assert.equal((await signIn(newPassword)).status, 200);
  assert.doesNotMatch(await fs.readFile(path.join(fixture, 'data', 'admin-auth.json'), 'utf8'), new RegExp(newPassword));
});

test('Mamo Pay supports both deposit and full car payment options', async context => {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'prime-cars-mamo-'));
  let child;
  context.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill();
      await exited;
    }
    await fs.rm(fixture, { recursive: true, force: true });
  });
  for (const name of ['server.js', 'storage.js', 'ga4-data.js', 'social-links.js', 'meta-feed.js', 'index.html', 'admin.html', 'i18n.js']) {
    await fs.copyFile(path.join(root, name), path.join(fixture, name));
  }
  await fs.cp(path.join(root, 'data'), path.join(fixture, 'data'), { recursive: true });
  await fs.cp(path.join(root, 'front-office'), path.join(fixture, 'front-office'), { recursive: true });

  const mockScript = path.join(fixture, 'mock-mamo.cjs');
  await fs.writeFile(mockScript, `
    const links = new Map();
    let count = 0;
    const realFetch = global.fetch;
    global.fetch = async (url, options) => {
      if (url === 'https://sandbox.dev.business.mamopay.com/manage_api/v1/links') {
        count += 1;
        const body = JSON.parse(options.body);
        const id = 'link-' + count;
        links.set('tx-' + count, { id: 'tx-' + count, status: 'captured', payment_link_id: id, amount: body.amount, currency: body.amount_currency, title: body.title });
        return new Response(JSON.stringify({ id, payment_url: 'https://sandbox.dev.business.mamopay.com/pay/' + id + '?amount=' + body.amount }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (typeof url === 'string' && url.startsWith('https://sandbox.dev.business.mamopay.com/manage_api/v1/payments/')) {
        const txId = url.split('/').pop();
        const payment = links.get(txId);
        if (payment) return new Response(JSON.stringify(payment), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return realFetch(url, options);
    };
  `);

  const port = await unusedPort();
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['--require', mockScript, path.join(fixture, 'server.js')], {
    cwd: fixture,
    env: {
      PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, NODE_PATH: path.join(root, 'node_modules'),
      PORT: String(port), BASE_URL: base, ADMIN_PASSWORD: 'test-admin-password-1234',
      DEPOSIT_AMOUNT: '500', DEPOSIT_CURRENCY: 'AED', MAMO_API_KEY: 'test-mamo-key', MAMO_ENV: 'sandbox',
      DATABASE_URL: '', DATABASE_URL_POOLED: '', STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '',
      ADMIN_EMAIL: '', RESEND_API_KEY: ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}): ${output}`);
    try { if ((await fetch(`${base}/health`)).status === 200) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  // Mamo checkout is temporarily hidden, while existing payment links remain verifiable.
  const homeHtml = await (await fetch(`${base}/?screen=vehicule&id=mercedes`)).text();
  assert.match(homeHtml, /#reserve-box\{display:none\}/);
  assert.match(homeHtml, /#reserve-box\.stripe-ready\{display:block\}/);
  assert.match(homeHtml, /#reserve-box \.payment-options,#mamo-pay-btn,#full-summary,#mamo-pending-note\{display:none!important\}/);
  assert.match(homeHtml, /reserveForm\.querySelector\('\[data-provider="mamo"\]'\)\.remove\(\)/);
  assert.match(homeHtml, /if\(!config\.providers\.stripe\|\|currentCar\.status!=='available'\)return/);

  // Validation rejects invalid paymentType and full payment with non-Mamo provider
  const postReserve = body => fetch(`${base}/api/reserve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const baseCustomer = { name: 'Client Test', email: 'client@example.com', phone: '+971500000000' };
  assert.equal((await postReserve({ ...baseCustomer, carId: 'mercedes', provider: 'mamo', paymentType: 'partial' })).status, 400);
  assert.equal((await postReserve({ ...baseCustomer, carId: 'mercedes', provider: 'stripe', paymentType: 'full' })).status, 400);

  // Deposit payment with Mamo Pay charges DEPOSIT_AMOUNT and marks car reserved on confirm
  const depositRes = await postReserve({ ...baseCustomer, carId: 'mercedes', provider: 'mamo', paymentType: 'deposit' });
  assert.equal(depositRes.status, 200);
  assert.match((await depositRes.json()).url, /amount=500$/);
  const depositConfirm = await (await fetch(`${base}/api/reserve/confirm`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'mamo', transactionId: 'tx-1' })
  })).json();
  assert.deepEqual(depositConfirm, { paid: true, carId: 'mercedes', paymentType: 'deposit' });

  // Full payment with Mamo Pay charges full car price and marks car sold on confirm
  const carsBefore = JSON.parse(await fs.readFile(path.join(fixture, 'data', 'cars.json'), 'utf8'));
  const bmw = carsBefore.find(car => car.id === 'bmw');
  const fullRes = await postReserve({ ...baseCustomer, carId: 'bmw', provider: 'mamo', paymentType: 'full' });
  assert.equal(fullRes.status, 200);
  assert.match((await fullRes.json()).url, new RegExp(`amount=${bmw.price}$`));
  const fullConfirm = await (await fetch(`${base}/api/reserve/confirm`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'mamo', transactionId: 'tx-2' })
  })).json();
  assert.deepEqual(fullConfirm, { paid: true, carId: 'bmw', paymentType: 'full' });

  const carsAfter = JSON.parse(await fs.readFile(path.join(fixture, 'data', 'cars.json'), 'utf8'));
  assert.equal(carsAfter.find(car => car.id === 'mercedes').status, 'reserved');
  assert.equal(carsAfter.find(car => car.id === 'bmw').status, 'sold');
  const reservations = JSON.parse(await fs.readFile(path.join(fixture, 'data', 'reservations.json'), 'utf8'));
  assert.equal(reservations[0].paymentType, 'deposit');
  assert.equal(reservations[0].amount, 500);
  assert.equal(reservations[1].paymentType, 'full');
  assert.equal(reservations[1].amount, bmw.price);
});
