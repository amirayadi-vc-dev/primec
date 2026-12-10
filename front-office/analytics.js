// Cookie consent banner + Google Analytics 4 / Google Tag Manager, inlined into index.html by sync.js
// when an ID (G-… or GTM-…) is set in the back-office (config: window.SITE_ANALYTICS).
// gtag.js / gtm.js is only downloaded after the visitor accepts; the choice is kept in localStorage.
(() => {
  const ID = window.SITE_ANALYTICS?.measurementId;
  if (!ID) return;
  const STORAGE_KEY = 'primecars-analytics-consent';
  const TEXTS = {
    fr: { text: 'Nous utilisons Google Analytics pour mesurer l’audience du site, uniquement avec votre accord.', accept: 'Accepter', refuse: 'Refuser', manage: 'Cookies' },
    en: { text: 'We use Google Analytics to measure website traffic, only with your consent.', accept: 'Accept', refuse: 'Decline', manage: 'Cookies' },
    ar: { text: 'نستخدم Google Analytics لقياس عدد زوار الموقع، فقط بموافقتك.', accept: 'قبول', refuse: 'رفض', manage: 'ملفات تعريف الارتباط' }
  };
  const texts = () => TEXTS[document.documentElement.lang] || TEXTS.fr;
  const readChoice = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
  const saveChoice = value => { try { localStorage.setItem(STORAGE_KEY, value); } catch {} };

  let loaded = false;
  // Page details sent with every page view, matching the back-office « Pages les plus vues » table
  // (Accueil, Catalogue, Importation, vehicle name…). Visitors, sessions, duration, sources, devices
  // and countries are collected automatically by Google Analytics.
  const PAGE_TITLES = { accueil: 'Accueil', catalogue: 'Catalogue', vehicule: 'Fiche véhicule', livraison: 'Importation', info: 'Liens & réseaux sociaux', qrcode: 'QR code' };
  const ADMIN_TITLES = { dashboard: 'Tableau de bord', vehicles: 'Véhicules', 'add-car': 'Ajouter un véhicule', appointments: 'Rendez-vous', 'export-requests': 'Demandes d’export', social: 'Réseaux sociaux', 'static-site': 'Site vitrine', analytics: 'Google Analytics', reservations: 'Réservations' };
  const isAdmin = /\/allani(\/(index\.html)?)?$/.test(location.pathname);
  function pageDetails() {
    const params = new URLSearchParams(location.search);
    const section = ADMIN_TITLES[params.get('section')] ? params.get('section') : 'dashboard';
    const page = isAdmin ? 'admin'
      : /\/info(\/|\/index\.html)?$/.test(location.pathname) ? 'info'
      : /\/qr(code)?(\/|\/index\.html)?$/.test(location.pathname) ? 'qrcode'
      : PAGE_TITLES[params.get('screen')] ? params.get('screen') : 'accueil';
    const car = page === 'vehicule' ? window.siteCurrentCar : null;
    return {
      page_type: page,
      page_title: isAdmin ? `Back-office · ${ADMIN_TITLES[section]}` : car?.name || PAGE_TITLES[page],
      // No hash: the back-office password-reset link carries its token in #reset=….
      page_location: location.origin + location.pathname + location.search,
      page_path: location.pathname + location.search,
      admin_section: isAdmin ? section : '',
      vehicle_id: car?.id || (page === 'vehicule' ? params.get('id') || '' : ''),
      language: document.documentElement.lang || 'fr'
    };
  }
  // On a vehicle page, wait (max 3 s) for the vehicle to be loaded so the page view carries its name.
  function whenPageReady(callback) {
    const vehicle = new URLSearchParams(location.search).get('screen') === 'vehicule' && !/^\/(info|qr)/.test(location.pathname);
    if (!vehicle || window.siteCurrentCar) return callback();
    let done = false;
    const run = () => { if (!done) { done = true; callback(); } };
    window.addEventListener('site-car-ready', run, { once: true });
    setTimeout(run, 3000);
  }
  function loadAnalytics() {
    if (loaded) return;
    loaded = true;
    whenPageReady(sendPageView);
  }
  let lastPath = '';
  function sendPageView() {
    const page = pageDetails();
    lastPath = page.page_path;
    window.dataLayer = window.dataLayer || [];
    const script = document.createElement('script');
    script.async = true;
    if (ID.startsWith('GTM-')) {
      // Google Tag Manager container: GA4 tags are configured inside GTM and can read these dataLayer variables.
      window.dataLayer.push(page);
      window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(ID)}`;
    } else {
      window.gtag = function gtag() { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', ID, page);
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ID)}`;
    }
    document.head.append(script);
  }
  // Back-office sections change without a reload: send a virtual page view for each new section.
  function sendVirtualPageView() {
    if (!loaded) return;
    const page = pageDetails();
    if (page.page_path === lastPath) return;
    lastPath = page.page_path;
    if (ID.startsWith('GTM-')) window.dataLayer.push({ event: 'virtual_page_view', ...page });
    else window.gtag('event', 'page_view', page);
  }
  if (isAdmin) window.addEventListener('admin-page-change', sendVirtualPageView);
  function clearAnalyticsCookies() {
    for (const cookie of document.cookie.split(';')) {
      const name = cookie.split('=')[0].trim();
      if (!/^_ga/.test(name)) continue;
      const domain = location.hostname.split('.').slice(-2).join('.');
      for (const suffix of ['', `; domain=${location.hostname}`, `; domain=.${domain}`]) document.cookie = `${name}=; Max-Age=0; path=/${suffix}`;
    }
  }

  const style = document.createElement('style');
  style.textContent = `
    .consent-banner{position:fixed;z-index:1000;left:16px;right:16px;bottom:16px;max-width:560px;margin-inline:auto;display:flex;align-items:center;gap:16px;padding:16px 18px;background:#0b0b0d;color:#ececef;border:1px solid #2a2a2f;border-radius:6px;box-shadow:0 10px 30px #0006;font-size:13px;line-height:1.5}
    .consent-banner p{margin:0;flex:1}
    .consent-banner div{display:flex;gap:8px;flex-shrink:0}
    .consent-banner button{min-height:40px;padding:8px 14px;border-radius:4px;border:1px solid #3a3a40;background:transparent;color:#fff;font:inherit;font-weight:600;cursor:pointer}
    .consent-banner button[data-consent="granted"]{background:#d90b10;border-color:#d90b10}
    .consent-manage{border:0;background:none;padding:0;color:inherit;font:inherit;text-decoration:underline;cursor:pointer}
    @media(max-width:560px){.consent-banner{flex-direction:column;align-items:stretch}.consent-banner div>button{flex:1}}
    @media print{.consent-banner,.consent-manage{display:none}}`;

  let banner = null;
  function renderBanner() {
    if (!banner) return;
    const t = texts();
    banner.querySelector('p').textContent = t.text;
    banner.querySelector('[data-consent="granted"]').textContent = t.accept;
    banner.querySelector('[data-consent="denied"]').textContent = t.refuse;
  }
  function showBanner() {
    if (banner) return;
    banner = document.createElement('div');
    banner.className = 'consent-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Cookies');
    banner.dataset.noI18n = '';
    banner.innerHTML = '<p></p><div><button type="button" data-consent="denied"></button><button type="button" data-consent="granted"></button></div>';
    banner.addEventListener('click', event => {
      const choice = event.target.closest('[data-consent]')?.dataset.consent;
      if (!choice) return;
      saveChoice(choice);
      banner.remove();
      banner = null;
      if (choice === 'granted') loadAnalytics();
      else if (loaded) { clearAnalyticsCookies(); location.reload(); }
      else clearAnalyticsCookies();
    });
    renderBanner();
    document.body.append(banner);
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.head.append(style);
    const footer = document.querySelector('.admin-header-actions, footer, .admin-sidebar');
    if (footer) {
      const manage = document.createElement('button');
      manage.type = 'button';
      manage.className = 'consent-manage';
      manage.dataset.noI18n = '';
      manage.addEventListener('click', showBanner);
      const label = () => { manage.textContent = texts().manage; };
      label();
      footer.append(manage);
      new MutationObserver(() => { label(); renderBanner(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    }
    const choice = readChoice();
    if (choice === 'granted') loadAnalytics();
    else if (choice !== 'denied') showBanner();
  });
})();
