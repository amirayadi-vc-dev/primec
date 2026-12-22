const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'demo-admin.js'), 'utf8');
const createApi = vm.runInNewContext(`${source}\ncreateDemoAdminApi`, {
  structuredClone, URL, crypto, FormData
});
const initial = {
  cars: [{ id: 'existing', name: 'Existing car', brand: 'Brand', images: [], image: 'photo-test' }],
  social: { posts: [], live: { active: false } },
  staticSite: { title: 'Original', contact: { email: 'demo@example.com' } },
  analytics: { measurementId: '' }
};
const json = (method, body) => ({ method, body: JSON.stringify(body) });
const carForm = (name, photos = []) => {
  const body = new FormData();
  for (const [key, value] of Object.entries({
    name, brand: 'Custom brand', year: '2026', price: '12345',
    status: 'available', fuel: 'Essence', origin: 'France', kind: 'occasion'
  })) body.set(key, value);
  photos.forEach(photo => body.append('photos', photo, 'car.png'));
  return body;
};

test('admin analytics pages show reports without tracking configuration controls', () => {
  for (const file of [path.join(__dirname, '..', 'admin.html'), path.join(__dirname, 'allani', 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /id="ga-report"/);
    assert.match(html, /\/api\/admin\/analytics\/report\?days=30/);
    assert.doesNotMatch(html, /id="analytics-form"|id="ga-id"|id="save-analytics"/);
    assert.doesNotMatch(html, /if \(!dashGaId\)/);
  }
});

test('vehicles and photos can be created, edited and deleted without changing the snapshot', async t => {
  const api = createApi(initial);
  t.after(() => api.dispose());
  const photo = new Blob(['image bytes'], { type: 'image/png' });
  const car = await api('/api/admin/cars', { method: 'POST', body: carForm('<Custom car>', [photo]) });
  assert.equal(car.price, 12345);
  assert.match(car.image, /^blob:/);
  assert.equal((await fetch(car.image)).status, 200);
  const edited = await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: carForm('Edited car') });
  assert.equal(edited.image, car.image);
  assert.equal(edited.name, 'Edited car');
  const replaced = await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: carForm('New photo', [photo]) });
  await assert.rejects(fetch(car.image));
  assert.notEqual(replaced.image, car.image);
  await api(`/api/admin/cars/${car.id}`, { method: 'DELETE' });
  await assert.rejects(fetch(replaced.image));
  const noPhoto = await api('/api/admin/cars', { method: 'POST', body: carForm('No photo') });
  assert.match(noPhoto.image, /^data:image\/svg/);
  assert.equal(initial.cars.length, 1);
  const loaded = await api('/api/cars');
  loaded[0].name = 'Mutated outside';
  assert.equal((await api('/api/cars'))[0].name, 'Existing car');
  assert.equal((await createApi(initial)('/api/cars')).length, 1);
});

test('demo vehicles retain, update and clear optional custom colours', async t => {
  const api = createApi(initial);
  t.after(() => api.dispose());
  const form = carForm('Colour test');
  form.set('color', '  Noir métallisé  ');
  const car = await api('/api/admin/cars', { method: 'POST', body: form });
  assert.equal(car.color, 'Noir métallisé');

  const update = carForm('Colour test');
  update.set('color', '  Bleu polaire satiné  ');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: update })).color, 'Bleu polaire satiné');
  update.delete('color');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: update })).color, 'Bleu polaire satiné');
  update.set('color', 'x'.repeat(41));
  await assert.rejects(api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: update }), /Couleur invalide/);
  assert.equal((await api('/api/cars')).find(item => item.id === car.id).color, 'Bleu polaire satiné');
  update.set('color', '');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: update })).color, '');
});

test('demo vehicles keep their specification separate from location', async t => {
  const api = createApi(initial);
  t.after(() => api.dispose());
  const form = carForm('Origin test');
  form.set('carOrigin', 'GCC');
  const car = await api('/api/admin/cars', { method: 'POST', body: form });
  assert.equal(car.carOrigin, 'GCC');
  assert.equal(car.origin, 'France');
  form.set('origin', 'Dubaï');
  form.set('carOrigin', 'American');
  const updated = await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form });
  assert.equal(updated.carOrigin, 'American');
  assert.equal(updated.origin, 'Dubaï');
  form.delete('carOrigin');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form })).carOrigin, 'American');
  form.set('carOrigin', 'Américaine');
  await assert.rejects(api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form }), /Spécification régionale invalide/);
  form.set('carOrigin', '');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form })).carOrigin, '');
});

test('demo vehicles save and clear manual or automatic transmission', async t => {
  const api = createApi(initial);
  t.after(() => api.dispose());
  const form = carForm('Transmission test');
  form.set('transmission', 'Manuelle');
  const car = await api('/api/admin/cars', { method: 'POST', body: form });
  assert.equal(car.transmission, 'Manuelle');
  form.set('transmission', 'Automatique');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form })).transmission, 'Automatique');
  form.delete('transmission');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form })).transmission, 'Automatique');
  form.set('transmission', 'CVT');
  await assert.rejects(api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form }), /Transmission invalide/);
  assert.equal((await api('/api/cars')).find(item => item.id === car.id).transmission, 'Automatique');
  form.set('transmission', '');
  assert.equal((await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: form })).transmission, '');
});

test('storefront displays the configured transmission without assuming a legacy value', () => {
  for (const file of [path.join(__dirname, '..', 'index.html'), path.join(__dirname, 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    const assignment = html.match(/document\.querySelector\('#specifications \.features > div:nth-child\(4\) strong'\)\.textContent = currentCar\.transmission \|\| 'À confirmer';/);
    assert.ok(assignment);
    for (const [car, expected] of [[{ transmission: 'Manuelle' }, 'Manuelle'], [{ transmission: 'Automatique' }, 'Automatique'], [{}, 'À confirmer']]) {
      const element = { textContent: '' };
      vm.runInNewContext(assignment[0], { currentCar: car, document: { querySelector: () => element } });
      assert.equal(element.textContent, expected);
    }
  }
});

test('storefront shows the vehicle origin separately from its location, including legacy listings', () => {
  for (const file of [path.join(__dirname, '..', 'index.html'), path.join(__dirname, 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /<small>Localisation<\/small><strong id="detail-origin">/);
    assert.match(html, /<small>Regional specs :<\/small><strong id="detail-car-origin"/);
    const location = html.match(/setText\('detail-origin',currentCar\.origin\)/);
    const origin = html.match(/setText\('detail-car-origin',[^;]+\)/);
    assert.ok(location && origin);
    const details = car => {
      const values = {};
      vm.runInNewContext(`${location[0]};${origin[0]};`, {
        currentCar: car, setText: (id, value) => { values[id] = value; }
      });
      return values;
    };
    assert.deepEqual(details({ origin: 'France', carOrigin: 'GCC' }), { 'detail-origin': 'France', 'detail-car-origin': 'GCC' });
    assert.deepEqual(details({ origin: 'Dubaï' }), { 'detail-origin': 'Dubaï', 'detail-car-origin': 'À confirmer' });
  }
});

test('Korean locations appear in the catalogue and get shipping by quotation', () => {
  for (const file of [path.join(__dirname, '..', 'index.html'), path.join(__dirname, 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /name="origin" value="Corée" checked/);
    assert.match(html, /data-country="Corée"/);
    assert.match(html, /\['France','Dubaï','Corée'\]\.includes\(quoteCar\.origin\)/);
    const purchase = html.match(/setText\('purchase-origin',[^;]+\)/);
    const shipping = html.match(/setText\('detail-shipping',[^;]+\)/);
    const estimate = html.match(/function updateEstimate\(\)\{[^\n]+\}/);
    assert.ok(purchase && shipping && estimate);
    const values = {};
    const elements = {
      'vehicle-value': { value: '100000' },
      'vehicle-type': { selectedIndex: 0 },
      'export-customs': { checked: false },
      'export-other-country': { value: '' },
      'summary-total': { nextElementSibling: { style: {} } }
    };
    const context = {
      currentCar: { origin: 'Corée' }, origin: 'Corée', exportMode: false,
      SHIPPING: { france: 4500, dubai: 8500, suv: 1500, insuranceRate: 1, support: 1200 },
      EXPORT_SHIPPING: {}, document: { getElementById: id => elements[id] },
      money: value => String(value), setText: (id, value) => { values[id] = value; }
    };
    vm.runInNewContext(`${purchase[0]};${shipping[0]};${estimate[0]};updateEstimate();`, context);
    assert.equal(values['purchase-origin'], 'Véhicule situé en Corée');
    assert.equal(values['detail-shipping'], 'Sur devis');
    assert.equal(values['summary-country'], 'Corée');
    assert.equal(values['summary-shipping'], 'Sur devis');
    assert.equal(values['summary-total'], 'Sur devis');
    assert.equal(elements['summary-total'].nextElementSibling.style.display, 'none');

    context.currentCar.origin = 'France';
    vm.runInNewContext(`${purchase[0]};${shipping[0]};`, context);
    assert.equal(values['purchase-origin'], 'Véhicule situé en France');
    assert.equal(values['detail-shipping'], 'À partir de 4500 AED');
    context.currentCar.origin = 'Dubaï';
    vm.runInNewContext(`${purchase[0]};${shipping[0]};`, context);
    assert.equal(values['purchase-origin'], 'Véhicule situé à Dubaï');
    assert.equal(values['detail-shipping'], 'À partir de 8500 AED');
    context.origin = 'France';
    vm.runInNewContext('updateEstimate()', context);
    assert.equal(values['summary-shipping'], '4500 AED');
    context.origin = 'Dubaï';
    vm.runInNewContext('updateEstimate()', context);
    assert.equal(values['summary-shipping'], '8500 AED');

    const selectOrigin = html.match(/function selectOrigin\(value\)\{[^\n]+\}/);
    const setMode = html.match(/function setMode\(mode\)\{[^\n]+\}/);
    assert.ok(selectOrigin && setMode);
    elements['other-country-field'] = {};
    elements['export-done'] = {};
    elements.project = { classList: { toggle() {} }, querySelectorAll: () => [] };
    context.document.querySelectorAll = () => [];
    context.origin = 'Corée';
    context.catalogueOrigin = 'France';
    vm.runInNewContext(`${selectOrigin[0]};${setMode[0]};setMode('catalogue')`, context);
    assert.equal(context.origin, 'Corée');
    vm.runInNewContext("setMode('export')", context);
    assert.equal(context.origin, 'France');
    vm.runInNewContext("setMode('catalogue')", context);
    assert.equal(context.origin, 'Corée');
    assert.equal(values['summary-shipping'], 'Sur devis');
    assert.equal(values['summary-total'], 'Sur devis');

    const filter = html.match(/function filterCars\(\)\{[^\n]+\}/);
    assert.ok(filter);
    const shown = {};
    const controls = {
      'brand-filter': { value: 'all' }, 'budget-filter': { value: '500000' },
      'catalog-query': { value: '' }, sort: { value: '' },
      'catalog-cards': {}, 'result-count': {}, 'budget-label': {},
      empty: { classList: { toggle: (name, value) => { shown[name] = value; } } }
    };
    const selections = { kind: ['occasion'], origin: ['France', 'Dubaï', 'Corée'], fuel: ['Diesel'] };
    const catalogue = {
      cars: [{ id: 'fr', brand: 'A', name: 'A', kind: 'occasion', origin: 'France', fuel: 'Diesel', price: 100 },
        { id: 'kr', brand: 'B', name: 'B', kind: 'occasion', origin: 'Corée', fuel: 'Diesel', price: 200 }],
      document: {
        getElementById: id => controls[id],
        querySelectorAll: selector => selections[selector.match(/name="([^"]+)"/)[1]].map(value => ({ value }))
      },
      normalizeSearch: value => String(value).toLowerCase(), card: car => car.id,
      money: String, icons: () => {}
    };
    vm.runInNewContext(`${filter[0]};filterCars()`, catalogue);
    assert.equal(controls['catalog-cards'].innerHTML, 'frkr');
    selections.origin = ['Corée'];
    vm.runInNewContext('filterCars()', catalogue);
    assert.equal(controls['catalog-cards'].innerHTML, 'kr');
    assert.equal(shown.hidden, true);
  }
});

test('colour suggestions and vehicle labels translate without assigning swatches to custom shades', () => {
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.nodeType = 1;
      this.childNodes = [];
      this.attributes = new Map();
      this.dataset = {};
      this.style = {};
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    hasAttribute(name) { return this.attributes.has(name); }
    getAttribute(name) { return this.attributes.get(name); }
    append(...nodes) { nodes.forEach(node => { node.parentElement = this; this.childNodes.push(node); }); }
    replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
    set textContent(value) { this.childNodes = [{ nodeType: 3, nodeValue: value, parentElement: this }]; }
    get textContent() { return this.childNodes.map(node => node.nodeType === 3 ? node.nodeValue : node.textContent).join(''); }
    querySelectorAll() {
      const descendants = [];
      const visit = node => node.childNodes?.forEach(child => {
        if (child.nodeType === 1) { descendants.push(child); visit(child); }
      });
      visit(this);
      return descendants;
    }
    closest() {
      for (let node = this; node; node = node.parentElement) {
        if (['SCRIPT', 'STYLE'].includes(node.tagName) || node.hasAttribute('data-no-i18n')) return node;
      }
      return null;
    }
    dispatchEvent() {}
  }
  const root = new Element('html');
  const list = new Element('div');
  const known = new Element('span');
  const custom = new Element('span');
  const missing = new Element('span');
  for (const element of [known, custom, missing]) element.setAttribute('data-vehicle-color', '');
  known.textContent = 'Metallic black';
  custom.textContent = 'Bleu polaire satiné';
  missing.textContent = 'À confirmer';
  root.append(list, known, custom, missing);
  const listeners = {};
  const document = {
    documentElement: root, head: new Element('head'),
    getElementById: id => id === 'color-suggestions' ? list : null,
    createElement: tag => new Element(tag),
    querySelectorAll: () => [],
    addEventListener: (type, callback) => { listeners[type] = callback; },
    createTreeWalker: element => {
      const texts = [];
      const visit = node => node.childNodes?.forEach(child => child.nodeType === 3 ? texts.push(child) : visit(child));
      visit(element);
      return { nextNode: () => texts.shift() || null };
    }
  };
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8'), {
    window, document, URLSearchParams, Event,
    location: { search: '', hash: '' }, history: {},
    localStorage: { getItem: () => null, setItem() {} },
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 }, NodeFilter: { SHOW_TEXT: 4 },
    MutationObserver: class { observe() {} }
  });
  listeners.DOMContentLoaded();
  const switchLanguage = lang => listeners.click({ target: { closest: () => ({ dataset: { lang } }) } });
  const option = name => list.childNodes.find(item => item.dataset.value === name);

  assert.equal(known.textContent, 'Noir métallisé');
  assert.ok(option('Blanc').childNodes[0].style.background);
  assert.equal(option('Blanc').childNodes[0].getAttribute('aria-hidden'), 'true');
  assert.equal(option('Blanc').childNodes[1].textContent, 'Blanc');
  assert.equal(window.vehicleColorSwatch('White'), window.vehicleColorSwatch('أبيض'));
  assert.equal(window.vehicleColorSwatch('Gray'), window.vehicleColorSwatch('Gris'));
  assert.match(option('Gris').dataset.search, /Gray/);
  assert.equal(window.vehicleColorSwatch('Multicolor'), window.vehicleColorSwatch('Multicolore'));
  assert.equal(window.vehicleColorSwatch('Bleu polaire satiné'), '');
  assert.equal(window.vehicleColorSwatch('#ffffff'), '');

  switchLanguage('en');
  assert.equal(known.textContent, 'Metallic black');
  assert.equal(option('White').childNodes[1].textContent, 'White');
  assert.equal(custom.textContent, 'Bleu polaire satiné');
  assert.equal(missing.textContent, 'To be confirmed');
  switchLanguage('ar');
  assert.equal(root.dir, 'rtl');
  const injectedCss = document.head.childNodes.map(node => node.textContent).join('\n');
  assert.match(injectedCss, /html\[dir="rtl"\] \.crumb \.lucide-chevron-right\{transform:scaleX\(-1\)\}/);
  assert.doesNotMatch(injectedCss, /html\[dir="rtl"\] \.lucide-chevron-right\b/);
  assert.equal(known.textContent, 'أسود معدني');
  assert.equal(option('أبيض').childNodes[1].textContent, 'أبيض');
  assert.equal(custom.textContent, 'Bleu polaire satiné');
  switchLanguage('fr');
  assert.equal(known.textContent, 'Noir métallisé');
});

test('appointments support creation, status changes, deletion and refresh reset', async () => {
  const api = createApi(initial);
  const appointment = await api('/api/admin/appointments', json('POST', {
    carId: 'existing', name: 'Demo client', email: 'demo@example.com',
    date: '2027-01-15T10:00:00.000Z', note: 'Free text'
  }));
  assert.equal(appointment.carName, 'Existing car');
  assert.equal(appointment.status, 'planned');
  await api(`/api/admin/appointments/${appointment.id}`, json('PATCH', { status: 'confirmed' }));
  assert.equal((await api('/api/admin/appointments'))[0].status, 'confirmed');
  assert.equal((await createApi(initial)('/api/admin/appointments')).length, 0);
  await api(`/api/admin/appointments/${appointment.id}`, { method: 'DELETE' });
  assert.equal((await api('/api/admin/appointments')).length, 0);
  await assert.rejects(api('/api/admin/appointments/missing', { method: 'DELETE' }), /introuvable/);
});

test('live and demo navigation group pages and preserve the vehicle shortcut and mobile drawer', () => {
  const live = require('./sync').renderLiveAdmin();
  const demo = fs.readFileSync(path.join(__dirname, 'allani', 'index.html'), 'utf8');
  for (const html of [live, demo]) {
    const nav = html.match(/<nav class="admin-nav"[^>]*>([\s\S]*?)<\/nav>/);
    assert.ok(nav, 'Admin navigation must exist');
    assert.match(nav[1], /Vue d’ensemble[\s\S]*Activité[\s\S]*Présence en ligne/);
    assert.match(nav[1], /<div class="admin-nav-group">\s*<a data-admin-page="vehicles"[^>]*>[\s\S]*?Véhicules<\/a>\s*<a class="admin-nav-child" data-admin-page="add-car"[^>]*>[\s\S]*?Ajouter un véhicule<\/a>\s*<\/div>/);
    assert.match(html, /\.admin-nav \.admin-nav-child\{margin-inline-start:30px/);
    assert.match(html, /#app\.admin-shell\.menu-open:before/);
    assert.match(html, /closeMobileSidebar\(\);\s*sidebarToggle\.focus\(\)/);
    assert.match(html, /<div class="actions panel-heading-extra" style="margin:0">[^]*?<button type="button" id="new-vehicle" class="editor-only">\+ Ajouter un véhicule<\/button><\/div>/);
  }
});

test('live and demo photo counters show the 25-photo selection limit', () => {
  const live = require('./sync').renderLiveAdmin();
  const demo = fs.readFileSync(path.join(__dirname, 'allani', 'index.html'), 'utf8');
  for (const html of [live, demo]) {
    const counter = html.match(/<span class="photo-count"><b id="photo-count">(\d+)<\/b>\s*\/\s*(\d+)<\/span>/);
    assert.ok(counter, 'Photo counter must exist');
    assert.equal(`${counter[1]} / ${counter[2]}`, '0 / 25');
    assert.match(html, /id="photo-dropzone"[^>]*><b>[^<]+<\/b><span>JPG, PNG ou WebP · 8 Mo par photo · 25 photos maximum<\/span>/);

    const render = html.match(/function renderPhotoPreviews\(\) \{[\s\S]*?\n    \}/);
    const add = html.match(/function addPhotoFiles\(files\) \{[\s\S]*?\n    \}/);
    assert.ok(render && add);
    const elements = {
      'photo-count': { textContent: counter[1] },
      'reset-photos': { classList: { toggle() {} } },
      previews: { innerHTML: '' },
      'f-photos': { value: '' },
      'photo-error': { textContent: '' }
    };
    const addPhotos = vm.runInNewContext(`
      let selectedPhotos = [], currentPhotoUrls = [];
      const adminReadOnly = false;
      ${render[0]}
      ${add[0]}
      addPhotoFiles;
    `, {
      $: id => elements[id],
      esc: value => String(value),
      updateCarPreview() {},
      URL: { createObjectURL: file => `blob:${file.name}` }
    });
    const files = Array.from({ length: 25 }, (_, index) => ({ name: `${index}.png`, type: 'image/png', size: 1 }));
    const displayedCount = () => `${elements['photo-count'].textContent} / ${counter[2]}`;
    addPhotos([...files, { name: 'extra.png', type: 'image/png', size: 1 }]);
    assert.equal(displayedCount(), '0 / 25');
    assert.equal(elements['photo-error'].textContent, 'Vous pouvez ajouter 25 photos maximum.');
    addPhotos(files.slice(0, 20));
    assert.equal(displayedCount(), '20 / 25');
    addPhotos(files.slice(20));
    assert.equal(displayedCount(), '25 / 25');
    assert.equal(elements['photo-error'].textContent, '');
    addPhotos([{ name: 'extra.png', type: 'image/png', size: 1 }]);
    assert.equal(displayedCount(), '25 / 25');
    assert.equal(elements['photo-error'].textContent, 'Vous pouvez ajouter 25 photos maximum.');
  }
});

test('the storefront gallery includes all 25 listing photos', () => {
  for (const file of [path.join(__dirname, '..', 'index.html'), path.join(__dirname, 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    const gallery = html.match(/if\(currentCar\.images\?\.length\)\{document\.querySelector\('\.thumbs'\)\.innerHTML=[^\n]+\}/);
    assert.ok(gallery, 'Photo gallery must exist');
    const thumbs = { innerHTML: '' };
    const images = Array.from({ length: 25 }, (_, index) => `/uploads/photo-${index + 1}.png`);
    const context = {
      currentCar: { name: 'Test car', images },
      document: { querySelector: () => thumbs },
      esc: value => String(value)
    };
    vm.runInNewContext(gallery[0], context);
    assert.equal((thumbs.innerHTML.match(/<button\b/g) || []).length, 25);
    for (const image of images) assert.ok(thumbs.innerHTML.includes(`data-img="${image}"`));
    thumbs.innerHTML = 'Default gallery';
    context.currentCar.images = [];
    vm.runInNewContext(gallery[0], context);
    assert.equal(thumbs.innerHTML, 'Default gallery');
  }
});

test('the demo previews, replaces and resets the wallpaper without changing the snapshot', async t => {
  const api = createApi(initial);
  t.after(() => api.dispose());
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64');
  const body = new FormData();
  for (const [key, value] of Object.entries({
    title: 'Demo title', description: 'Demo description', siteUrl: '',
    phone: '+1234567890', phoneDisplay: '+1234567890', whatsapp: '+1234567890', email: 'demo@example.com'
  })) body.set(key, value);
  body.set('wallpaper', new Blob([png], { type: 'image/png' }), 'wallpaper.png');
  const updated = await api('/api/admin/static-site', { method: 'PUT', body });
  const wallpaper = updated.settings.wallpaperImage;
  assert.match(wallpaper, /^blob:/);
  assert.deepEqual(Buffer.from(await (await fetch(wallpaper)).arrayBuffer()), png);
  assert.equal(initial.staticSite.wallpaperImage, undefined);
  const saved = await api('/api/admin/static-site', json('PUT', { title: 'Changed title' }));
  assert.equal(saved.settings.wallpaperImage, wallpaper);
  const reset = new FormData();
  reset.set('resetWallpaper', 'true');
  const restored = await api('/api/admin/static-site', { method: 'PUT', body: reset });
  assert.equal(restored.settings.wallpaperImage, '');
  await assert.rejects(fetch(wallpaper));
  const invalid = new FormData();
  invalid.set('wallpaper', new Blob(['not a PNG'], { type: 'image/png' }), 'invalid.png');
  await assert.rejects(api('/api/admin/static-site', { method: 'PUT', body: invalid }), /Format d’image invalide/);
});

test('social posts, site settings and analytics remain editable only in memory', async () => {
  const api = createApi(initial);
  const url = 'https://www.instagram.com/p/demo/';
  await api('/api/admin/social', json('PUT', { instagramUsername: 'demo', posts: [url], live: { active: false } }));
  assert.equal((await api('/api/social')).posts[0].url, url);
  await api('/api/admin/static-site', json('PUT', { title: 'Demo title', contact: { email: 'new@example.com' } }));
  const published = await api('/api/admin/static-site/publish', { method: 'POST' });
  assert.equal(published.settings.title, 'Demo title');
  assert.equal(published.generatedAt, null);
  await api('/api/admin/analytics', json('PUT', { measurementId: 'anything' }));
  assert.equal((await api('/api/admin/analytics')).measurementId, 'anything');
  assert.equal((await createApi(initial)('/api/admin/analytics')).measurementId, '');
  await assert.rejects(api('/api/unsupported'), /non prise en charge/);
});

test('analytics displays only available GA4 data in live and static admins', async () => {
  for (const file of [path.join(__dirname, '..', 'admin.html'), path.join(__dirname, 'allani', 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    const source = html.match(/let analyticsRequest = 0;\s*async function renderAnalytics\(\) \{[\s\S]*?\n    \}/);
    assert.ok(source);
    assert.doesNotMatch(html, /id="ga-period"|function demoReport\(/);
    const hidden = new Set(['hidden']);
    const elements = {
      'ga-report': { classList: { add: value => hidden.add(value), remove: value => hidden.delete(value) } },
      'ga-note': { textContent: '' }
    };
    const drawn = [];
    const errors = [];
    let response;
    const render = vm.runInNewContext(`${source[0]}\nrenderAnalytics`, {
      $: id => elements[id],
      api: async url => {
        assert.equal(url, '/api/admin/analytics/report?days=30');
        if (response instanceof Error) throw response;
        return response;
      },
      drawAnalytics: report => drawn.push(report),
      console: { error: (...args) => errors.push(args) }
    });
    for (const unavailable of [{ configured: false }, { configured: true, totals: { users: 0, sessions: 0, pageViews: 0 } }, new Error('GA4 unavailable')]) {
      response = unavailable;
      await render();
      assert.equal(elements['ga-note'].textContent, 'Impossible d’accéder aux données Google Analytics.');
      assert.ok(hidden.has('hidden'));
      assert.equal(drawn.length, 0);
    }
    assert.equal(errors.length, 1);
    response = { configured: true, totals: { users: 1, sessions: 1, pageViews: 2 }, updatedAt: '2026-12-21T12:00:00Z', propertyId: '123' };
    await render();
    assert.equal(drawn[0], response);
    assert.ok(!hidden.has('hidden'));
    assert.match(elements['ga-note'].textContent, /Données réelles de la propriété 123/);
  }
});

test('admin vehicle list filters by search terms, criteria and sorts results', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  const normalize = html.match(/const normalizeSearch = .*;/);
  const filter = html.match(/function filterCars\(list, filters\) \{[\s\S]*?\n    \}/);
  assert.ok(normalize && filter);
  const filterCars = vm.runInNewContext(`${normalize[0]}\n${filter[0]}\nfilterCars`);
  const cars = [
    { id: 'a', name: 'Mercedes-Benz Classe C', brand: 'Mercedes-Benz', trim: 'AMG Line', year: 2022, fuel: 'Diesel', origin: 'France', kind: 'occasion', status: 'available', price: 90000 },
    { id: 'b', name: 'BMW X5', brand: 'BMW', trim: 'M Sport', year: 2025, fuel: 'Hybride', origin: 'Dubaï', carOrigin: 'GCC', kind: 'neuf', status: 'reserved', price: 250000 },
    { id: 'c', name: 'Audi A3', brand: 'Audi', trim: 'S line', year: 2020, fuel: 'Électrique', origin: 'Dubaï', kind: 'occasion', status: 'sold', price: 60000 },
    { id: 'd', name: 'Hyundai Ioniq', brand: 'Hyundai', trim: '', year: 2021, fuel: 'Électrique', origin: 'Corée', kind: 'occasion', status: 'available', price: 100000 }
  ];
  const ids = filters => Array.from(filterCars(cars, { q: '', ...filters }), car => car.id);
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids({ q: 'mercedes amg' }), ['a']);
  assert.deepEqual(ids({ q: 'electrique' }), ['c', 'd']);
  assert.deepEqual(ids({ q: 'emirats' }), ['b', 'c']);
  assert.deepEqual(ids({ q: 'gcc', origin: 'Dubaï' }), ['b']);
  assert.deepEqual(ids({ origin: 'Dubaï', kind: 'occasion' }), ['c']);
  assert.deepEqual(ids({ origin: 'Corée' }), ['d']);
  assert.deepEqual(ids({ status: 'reserved' }), ['b']);
  assert.deepEqual(ids({ brand: 'BMW', fuel: 'Diesel' }), []);
  assert.deepEqual(ids({ sort: 'price-desc' }), ['b', 'd', 'a', 'c']);
  assert.deepEqual(ids({ sort: 'year-desc' }), ['b', 'a', 'd', 'c']);
  assert.deepEqual(ids({ sort: 'name' }), ['c', 'b', 'd', 'a']);
  assert.deepEqual(Array.from(cars, car => car.id), ['a', 'b', 'c', 'd']);
});

test('site settings report save, regeneration and errors appropriately in live and demo admins', async () => {
  const live = require('./sync').renderLiveAdmin();
  const demo = fs.readFileSync(path.join(__dirname, 'allani', 'index.html'), 'utf8');
  for (const [html, saved, regenerated] of [
    [live, 'Enregistrement effectué.', 'Site vitrine régénéré. Republiez le dossier front-office pour le mettre en ligne.'],
    [demo, 'Modifications enregistrées dans la démo uniquement.', 'Simulation terminée. Aucun fichier publié ni modifié.']
  ]) {
    const source = html.match(/async function staticSiteRequest\(url, options\) \{[\s\S]*?\n    \}/);
    assert.ok(source);
    const messages = [];
    let fail = false;
    const request = vm.runInNewContext(`(${source[0]})`, {
      $: () => ({}),
      message: (id, text, ok) => messages.push({ id, text, ok }),
      renderStaticSite: () => {},
      api: async () => { if (fail) throw new Error('Erreur de test'); return {}; }
    });
    await request('/api/admin/static-site', { method: 'PUT' });
    assert.deepEqual(messages.pop(), { id: 'static-site-msg', text: saved, ok: true });
    await request('/api/admin/static-site/publish', { method: 'POST' });
    assert.deepEqual(messages.pop(), { id: 'static-site-msg', text: regenerated, ok: true });
    fail = true;
    await request('/api/admin/static-site', { method: 'PUT' });
    assert.deepEqual(messages.pop(), { id: 'static-site-msg', text: 'Erreur de test', ok: undefined });
  }
  const translations = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'admin-i18n.js'), 'utf8'), { DICT: translations, PATTERNS: [] });
  assert.deepEqual(Array.from(translations['Enregistrement effectué.']), ['Saved successfully.', 'تم الحفظ بنجاح.']);
  assert.deepEqual(Array.from(translations['Modifications enregistrées dans la démo uniquement.']), ['Changes saved in the demo only.', 'تم حفظ التعديلات في العرض التجريبي فقط.']);
});

test('generated demo embeds the adapter, enables controls and keeps live rendering unchanged', () => {
  const html = fs.readFileSync(path.join(__dirname, 'allani', 'index.html'), 'utf8');
  assert.match(html, /const demoAdminApi = createDemoAdminApi\(/);
  assert.match(html, /const adminReadOnly = false/);
  assert.match(html, /<label for="f-carOrigin">Regional specs :<\/label><select id="f-carOrigin" name="carOrigin">/);
  for (const regionalSpec of ['GCC', 'Chinese', 'American', 'Canadian', 'European', 'Japanese', 'Korean', 'Other']) {
    assert.match(html, new RegExp(`<option>${regionalSpec}</option>`));
  }
  assert.match(html, /id="f-origin" name="origin"/);
  assert.doesNotMatch(html, /static-notice|Read-only view|Vue statique/);
  assert.doesNotMatch(html, /field\.disabled = true; \}\);\s+showApp/);
  assert.doesNotMatch(html, /await fetch\(url, \{ credentials/);
  assert.match(html, /id="demo-login-notice"[^>]*>Démo uniquement/);
  assert.match(html, /id="password" type="password" autocomplete="off" aria-describedby="demo-login-notice" required/);
  assert.match(html, /id="st-wallpaper" type="file" accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(html, /class="light hidden" id="logout"/);
  assert.match(html, /\$\('login'\)\.addEventListener\('submit', event => \{\s*event\.preventDefault\(\);\s*\$\('password'\)\.value = ''; showApp\(\);/);
  assert.match(html, /\$\('logout'\)\.addEventListener\('click', \(\) => \{ showLogin\(\); \}\)/);
  assert.match(html, /showAdminPage\(new URLSearchParams\(location\.search\)\.get\('section'\)\);\s*showLogin\(\);/);
  assert.doesNotMatch(html, /api\('\/api\/admin\/(?:login|logout)'/);
  assert.match(html, /\$\('car-toast-text'\)\.textContent = updated \? 'Vos modifications sont enregistrées\.' : 'Véhicule ajouté à la démo\.'/);
  for (const [, script] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    new vm.Script(script);
  }
  const live = require('./sync').renderLiveAdmin();
  assert.doesNotMatch(live, /createDemoAdminApi/);
  assert.doesNotMatch(live, /demo-login-notice/);
  assert.match(live, /api\('\/api\/admin\/me'\)\.then\(showApp\)\.catch\(showLogin\)/);
  assert.match(live, /api\('\/api\/admin\/login',/);
  assert.match(live, /api\('\/api\/admin\/logout',/);
});

test('demo vehicles store, validate and clear seats, description, equipment and history', async t => {
  const api = createApi(initial);
  t.after(() => api.dispose());
  const form = carForm('Details test');
  form.set('seats', '7');
  form.set('description', '  SUV familial spacieux  ');
  form.set('equipment', '  Toit panoramique\nCaméra 360°  ');
  form.set('history', '  Première main, carnet complet  ');
  const car = await api('/api/admin/cars', { method: 'POST', body: form });
  assert.equal(car.seats, 7);
  assert.equal(car.description, 'SUV familial spacieux');
  assert.equal(car.equipment, 'Toit panoramique\nCaméra 360°');
  assert.equal(car.history, 'Première main, carnet complet');

  const update = carForm('Details test');
  update.set('seats', '0');
  await assert.rejects(api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: update }), /Nombre de places invalide/);
  update.set('seats', '');
  update.set('description', '');
  update.set('equipment', '');
  update.set('history', '');
  const cleared = await api(`/api/admin/cars/${car.id}`, { method: 'PUT', body: update });
  assert.equal(cleared.seats, null);
  assert.equal(cleared.description, '');
  assert.equal(cleared.equipment, '');
  assert.equal(cleared.history, '');

  for (const file of [path.join(__dirname, '..', 'admin.html'), path.join(__dirname, 'allani', 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /id="f-seats" name="seats"/);
    assert.match(html, /id="f-description" name="description"/);
    assert.match(html, /id="f-equipment" name="equipment"/);
    assert.match(html, /id="f-history" name="history"/);
    assert.doesNotMatch(html, /\bTND\b/);
  }
  for (const file of [path.join(__dirname, '..', 'index.html'), path.join(__dirname, 'index.html')]) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /id="detail-seats"/);
    assert.match(html, /id="detail-equipment"/);
    assert.match(html, /id="detail-history"/);
    assert.doesNotMatch(html, /\bTND\b/);
  }
});

test('analytics sends a page view with details for each back-office section, without the URL hash', () => {
  const listeners = {};
  const on = (name, fn) => { (listeners[name] ||= []).push(fn); };
  const fire = name => (listeners[name] || []).forEach(fn => fn());
  const element = () => ({ dataset: {}, style: {}, append() {}, addEventListener() {}, setAttribute() {}, querySelector: () => element() });
  const location = { origin: 'https://example.test', pathname: '/allani', search: '?section=dashboard', hash: '#reset=secret', href: 'https://example.test/allani?section=dashboard#reset=secret', hostname: 'example.test' };
  const window = { SITE_ANALYTICS: { measurementId: 'GTM-5JZR3S3Q' }, addEventListener: on };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'analytics.js'), 'utf8'), {
    window, location, URLSearchParams, Date, setTimeout,
    localStorage: { getItem: () => 'granted', setItem() {} },
    MutationObserver: class { observe() {} },
    document: { documentElement: { lang: 'en' }, cookie: '', head: element(), body: element(), createElement: element, querySelector: () => null, addEventListener: on }
  });
  fire('DOMContentLoaded');
  const views = () => window.dataLayer.filter(entry => entry.page_type);
  assert.equal(views().length, 1);
  assert.equal(views()[0].page_type, 'admin');
  assert.equal(views()[0].page_title, 'Back-office · Tableau de bord');
  assert.equal(views()[0].page_location, 'https://example.test/allani?section=dashboard');
  assert.equal(views()[0].language, 'en');
  fire('admin-page-change');
  assert.equal(views().length, 1);
  location.search = '?section=analytics';
  fire('admin-page-change');
  assert.equal(views().length, 2);
  assert.equal(views()[1].event, 'virtual_page_view');
  assert.equal(views()[1].admin_section, 'analytics');
  assert.equal(views()[1].page_title, 'Back-office · Google Analytics');
});
