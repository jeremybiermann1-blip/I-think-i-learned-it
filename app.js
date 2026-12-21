/* Lost Places – Karte mit zwei Quellen (Lost Place Club, UrbexHunt), eigenen Orten,
 * Kommentaren, Ortsnamen und Anmeldung.
 *
 * Karte: Leaflet 1.9.4 (MIT) · Luftbild: Esri World Imagery · Straßen: OpenStreetMap (ODbL)
 * Ortsdaten: OpenStreetMap-Mitwirkende (ODbL)
 * Lost Places: Lost Place Club (lostplace.club) und UrbexHunt (urbexhunt.com)
 */
(function () {
  'use strict';

  // ================================================================== Helfer
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // ================================================================== Speicher
  const PLACES_KEY = 'lostplaces.own.v1';   // eigene Orte (pro Konto: lostplaces.own.<name>)
  const USERS_KEY = 'lostplaces.users.v1';   // Demo-Konten auf diesem Gerät
  const SESSION_KEY = 'lostplaces.session.v1';

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  // ---------- Konto (Demo, nur localStorage) ----------
  function hashPass(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  const normName = (s) => s.trim().toLowerCase();

  let users = read(USERS_KEY, {});
  let session = read(SESSION_KEY, null);
  let currentUser = session && users[normName(session.name)] ? normName(session.name) : null;

  function placesKey() { return currentUser ? PLACES_KEY + '.' + currentUser : PLACES_KEY; }
  let own = read(placesKey(), []);
  const saveOwn = () => {
    if (!write(placesKey(), own)) alert('Speichern nicht möglich (Speicher voll oder privater Modus).');
  };

  // ---------- Anmeldung per E-Mail-Code ----------
  // Kein Name, kein Passwort: E-Mail eingeben, 6-stelligen Code bekommen,
  // Code eingeben – fertig. Der Code gilt 15 Minuten und nur einmal.
  const normMail = (s) => String(s || '').trim().toLowerCase();
  function mailOk(m) { return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(m); }
  const CODE_TTL = 15 * 60 * 1000;

  function newCode() {
    let n = '';
    if (window.crypto && crypto.getRandomValues) {
      const a = new Uint32Array(1); crypto.getRandomValues(a);
      n = String(100000 + (a[0] % 900000));
    } else {
      n = String(100000 + Math.floor(Math.random() * 900000));
    }
    return n;
  }

  // Code anfordern: legt den Code ab und „verschickt" ihn (Demo: zeigt ihn an).
  // mode 'register': E-Mail + Passwort (2x) prüfen, Konto nach Code anlegen.
  // mode 'login':    E-Mail + Passwort prüfen, Code bestätigt nur die Mail.
  function requestCode(mail, mode, pass, pass2) {
    const key = normMail(mail);
    if (!mailOk(key)) return { err: 'Bitte gib eine gültige E-Mail-Adresse ein.' };
    if (mode === 'register') {
      if (users[key]) return { err: 'Mit dieser E-Mail gibt es schon ein Konto. Melde dich an.' };
      if (!pass || pass.length < 6) return { err: 'Das Passwort braucht mindestens 6 Zeichen.' };
      if (pass !== pass2) return { err: 'Die Passwörter sind nicht gleich.' };
    } else {
      const u = users[key];
      if (!u) return { err: 'Kein Konto mit dieser E-Mail. Erstelle zuerst eins.' };
      if (u.pass !== hashPass(pass || '')) return { err: 'Das Passwort stimmt nicht.' };
    }
    const code = newCode();
    pendingLogin = {
      mail: key, mode: mode, code: code, until: Date.now() + CODE_TTL,
      passHash: mode === 'register' ? hashPass(pass) : null
    };
    return { err: '', mail: key, code: code };
  }

  // Code wirklich per Mail schicken (nur wenn MAIL_API gesetzt ist).
  function sendCodeMail(mail, mode, code) {
    if (!MAIL_API) return Promise.resolve({ ok: true, demo: true });
    return fetch(MAIL_API.replace(/\/+$/, '') + '/request', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mail: mail, mode: mode, code: code })
    }).then((r) => r.json().then((j) => ({ ok: r.ok && j && j.ok, error: (j && j.error) || '' })))
      .catch(() => ({ ok: false, error: 'Der Mailversand ist gerade nicht erreichbar.' }));
  }

  // Code prüfen und anmelden (Konto wird beim ersten Mal angelegt).
  function verifyCode(mail, code) {
    const key = normMail(mail);
    const c = String(code || '').replace(/\D+/g, '');
    if (!pendingLogin || pendingLogin.mail !== key) return 'Bitte zuerst einen Code anfordern.';
    if (Date.now() > pendingLogin.until) return 'Der Code ist abgelaufen. Bitte einen neuen anfordern.';
    if (c !== pendingLogin.code) return 'Der Code stimmt nicht.';
    if (!users[key]) {
      users[key] = {
        mail: key, pass: pendingLogin.passHash, at: new Date().toISOString(),
        display: key.split('@')[0]
      };
    } else {
      users[key].mail = key;
    }
    write(USERS_KEY, users);
    currentUser = key;
    write(SESSION_KEY, { name: key });
    pendingLogin = null;
    own = read(placesKey(), []);
    return '';
  }

  let pendingLogin = null;   // { mail, code, until } – gilt nur im Speicher
  let pendingMode = 'register';  // 'register' oder 'login'
  function logout() {
    currentUser = null;
    localStorage.removeItem(SESSION_KEY);
    own = [];
  }

  // ---------- Premium (Demo: „Bezahlen" heißt hier nur bestätigen – kein echter Anbieter) ----------
  // Preise laut Nutzer: erster Monat 2 €, danach 5 €/Monat, 30 €/Jahr, 120 € dauerhaft.
  const PREMIUM_PLANS = {
    first: { id: 'first', label: 'Erster Monat', price: 2, days: 31, note: '2 € für den ersten Monat' },
    month: { id: 'month', label: 'Monat', price: 5, days: 31, note: '5 € je Monat' },
    year: { id: 'year', label: 'Jahr', price: 30, days: 366, note: '30 € je Jahr' },
    forever: { id: 'forever', label: 'Für immer', price: 120, days: 0, note: '120 € einmalig, dauerhaft' }
  };
  function premiumOf(name) {
    const key = normName(name || currentUser || '');
    const u = key && users[key];
    if (!u || !u.premium) return null;
    const p = u.premium;
    if (p.plan === 'forever') return p;
    if (p.until && new Date(p.until).getTime() > Date.now()) return p;
    return null;
  }
  function isPremium() { return !!premiumOf(); }
  function buyPremium(planId) {
    if (!currentUser) return 'Bitte zuerst anmelden.';
    const plan = PREMIUM_PLANS[planId];
    if (!plan) return 'Diesen Tarif gibt es nicht.';
    const u = users[currentUser];
    const hadTrial = !!(u.premium && u.premium.trialUsed);
    // „Erster Monat 2 €“ gilt nur einmal pro Konto.
    if (planId === 'first' && hadTrial) return 'Der 2-€-Monat gilt nur beim ersten Mal. Nimm Monat, Jahr oder Für immer.';
    const now = new Date();
    const until = plan.days ? new Date(now.getTime() + plan.days * 86400000).toISOString() : null;
    u.premium = {
      plan: plan.id, since: now.toISOString(), until: until,
      trialUsed: hadTrial || planId === 'first', price: plan.price
    };
    write(USERS_KEY, users);
    return '';
  }
  function premiumUntilText() {
    const p = premiumOf();
    if (!p) return '';
    if (p.plan === 'forever') return 'Für immer freigeschaltet';
    try {
      return 'bis ' + new Date(p.until).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch (e) { return ''; }
  }

  // ---------- Karte bezahlen ----------
  // Der Server (z. B. Cloudflare Worker / Node) nimmt den Betrag entgegen und
  // belastet die Karte über Stripe. Hier steht nur die Adresse des Endpunkts.
  // Solange kein eigener Endpunkt eingetragen ist, läuft der Demo-Modus.
  const PAY_API = (window.LP_PAY_API || '').trim();
  // Mail-Endpunkt für den Anmeldecode. Leer = Demo (Code steht im Fenster).
  const MAIL_API = (window.LP_MAIL_API || '').trim();
  const PAY_DEV_KEY = 'lp_pay_dev';

  function digitsOnly(v) { return String(v || '').replace(/\D+/g, ''); }

  function luhn(num) {
    const s = digitsOnly(num);
    if (s.length < 12 || s.length > 19) return false;
    let sum = 0, alt = false;
    for (let i = s.length - 1; i >= 0; i--) {
      let n = +s[i];
      if (alt) { n *= 2; if (n > 9) n -= 9; }
      sum += n; alt = !alt;
    }
    return sum % 10 === 0;
  }

  function payCardFields() {
    return {
      card: $('#payCard'), exp: $('#payExp'), cvc: $('#payCvc'), zip: $('#payZip')
    };
  }

  // Fehlermeldung oder '' – was der Browser prüfen kann, prüfen wir vorher.
  function validateCard() {
    const f = payCardFields();
    const num = digitsOnly(f.card.value);
    if (!luhn(num)) return 'Bitte eine gültige Kartennummer eingeben.';
    const exp = digitsOnly(f.exp.value);
    if (exp.length !== 4) return 'Bitte Gültigkeitsdatum als MM/JJ eingeben.';
    const mm = +exp.slice(0, 2), yy = +exp.slice(2);
    if (mm < 1 || mm > 12) return 'Der Monat muss zwischen 01 und 12 liegen.';
    const now = new Date();
    const expEnd = new Date(2000 + yy, mm, 1);
    if (expEnd <= now) return 'Diese Karte ist abgelaufen.';
    if (digitsOnly(f.cvc.value).length < 3) return 'Bitte den CVC (3 Ziffern auf der Rückseite) eingeben.';
    if (digitsOnly(f.zip.value).length < 3) return 'Bitte die Postleitzahl eingeben.';
    return '';
  }

  // Bezahlung: echter Endpunkt, wenn konfiguriert – sonst Demo-Modus (nur lokal).
  function payWithCard(planId) {
    const plan = PREMIUM_PLANS[planId];
    if (!plan) return Promise.resolve('Diesen Tarif gibt es nicht.');
    const err = validateCard();
    if (err) return Promise.resolve(err);
    const f = payCardFields();
    const payload = {
      plan: plan.id,
      amount: plan.price * 100,
      currency: 'eur',
      name: (users[currentUser] && (users[currentUser].display || currentUser)) || '',
      card: digitsOnly(f.card.value),
      exp: digitsOnly(f.exp.value),
      cvc: digitsOnly(f.cvc.value),
      zip: digitsOnly(f.zip.value)
    };
    if (!PAY_API) {
      // Demo: nichts wird belastet, nur lokal vermerkt.
      const e = buyPremium(planId);
      return Promise.resolve(e || '');
    }
    return fetch(PAY_API, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then((r) => r.json().then((j) => ({ ok: r.ok, j: j })))
      .then((res) => {
        if (!res.ok || !res.j || !res.j.ok) {
          return (res.j && (res.j.error || res.j.message)) || 'Die Zahlung wurde abgelehnt.';
        }
        const e = buyPremium(planId);
        if (e) return e;
        return '';
      })
      .catch(() => 'Der Zahlungsdienst ist gerade nicht erreichbar. Bitte später noch einmal versuchen.');
  }

  // ---------- Fotos (IndexedDB: Bilder sind zu groß für localStorage) ----------
  const PHOTO_DB = 'lostplaces-photos';
  const PHOTO_STORE = 'photos';
  let photoDB = null;
  function openPhotoDB() {
    return new Promise((resolve) => {
      if (photoDB) { resolve(photoDB); return; }
      if (!window.indexedDB) { resolve(null); return; }
      try {
        const req = indexedDB.open(PHOTO_DB, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(PHOTO_STORE)) {
            const st = db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
            st.createIndex('place', 'place', { unique: false });
          }
        };
        req.onsuccess = () => { photoDB = req.result; resolve(photoDB); };
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  function photoTx(mode, fn) {
    return openPhotoDB().then((db) => {
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(PHOTO_STORE, mode);
          const store = tx.objectStore(PHOTO_STORE);
          const out = fn(store);
          tx.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
          tx.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    });
  }
  // Alle Fotos eines Ortes
  function photosFor(p, mine) {
    return photoTx('readonly', (store) => {
      const idx = store.index('place');
      return idx.getAll(placeKey(p, mine));
    }).then((rows) => (rows || []).sort((a, b) => String(a.at).localeCompare(String(b.at))));
  }
  function addPhoto(p, mine, dataUrl, name) {
    return photoTx('readwrite', (store) => {
      store.put({
        id: 'ph' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        place: placeKey(p, mine),
        user: currentUser || '',
        name: name || '',
        data: dataUrl,
        at: new Date().toISOString()
      });
    });
  }
  function removePhoto(id, p, mine) {
    return photosFor(p, mine).then((rows) => {
      const ph = rows.find((x) => x.id === id);
      if (!ph) return false;
      if (!currentUser || ph.user !== currentUser) return false;
      return photoTx('readwrite', (store) => { store.delete(id); }).then(() => true);
    });
  }
  // Bild auf max. 1200 px verkleinern und als JPEG speichern (klein genug, schnell genug)
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Das ist kein Bild.'));
        img.onload = () => {
          const max = 1200;
          let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (w > max || h > max) {
            const k = Math.min(max / w, max / h);
            w = Math.round(w * k); h = Math.round(h * k);
          }
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          try { resolve(cv.toDataURL('image/jpeg', 0.82)); }
          catch (e) { reject(new Error('Bild konnte nicht verarbeitet werden.')); }
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  // ---------- Kommentare ----------
  const COMMENTS_KEY = 'lostplaces.comments.v1';
  let comments = read(COMMENTS_KEY, []);
  if (!Array.isArray(comments)) comments = [];
  const saveComments = () => { write(COMMENTS_KEY, comments); };

  // Schlüssel eines Ortes: eigener Ort, Demo-Ort oder Ort aus einer Quelle
  function placeKey(p, mine) {
    if (p.key) return p.key;
    return mine ? 'own:' + p.id : 'demo:' + p.name;
  }
  function commentsFor(p, mine) {
    const k = placeKey(p, mine);
    return comments.filter((c) => c.place === k).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  }
  function addComment(p, mine, text) {
    comments.push({
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      place: placeKey(p, mine),
      user: currentUser || '',
      name: currentUser ? (users[currentUser].display || currentUser) : 'Gast',
      text: text,
      at: new Date().toISOString()
    });
    saveComments();
  }
  function removeComment(id) {
    const c = comments.find((x) => x.id === id);
    if (!c) return false;
    if (!currentUser || c.user !== currentUser) return false;
    comments = comments.filter((x) => x.id !== id);
    saveComments();
    return true;
  }
  const fmtDate = (iso) => {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) +
        ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  };

  // ================================================================== Kategorien
  // Kleine Zeichen je Kategorie (SVG-Pfade, damit sie überall gleich aussehen)
  const CAT_ICONS = {
    ruine: '<path d="M3 20V9l4-3 3 2 3-3 4 3v12h-4v-4H9v4z"/>',
    bunker: '<path d="M3 20v-6a4 4 0 0 1 4-4h1V7l3-2 3 2v3h1a4 4 0 0 1 4 4v6zM8 14h2v3H8z"/>',
    industrie: '<path d="M3 20V8l4 3V8l4 3V8l4 3V8l4 3v9zM7 16h3v2H7zm6 0h3v2h-3z"/>',
    verkehr: '<path d="M6 3h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2l1.5 2H16l-1.2-2H9.2L8 19H5.5L7 17a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2zm0 4v5h12V7zm2 6.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm8 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"/>',
    'gelände': '<path d="M2 20l6-9 4 5 3-4 5 8zM16 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/>',
    sonstiges: '<path d="M12 3l2.4 5.3 5.6.6-4.2 3.9 1.2 5.7L12 15.7 7 18.5l1.2-5.7L4 8.9l5.6-.6z"/>'
  };
  function catIcon(k, size) {
    const s = size || 14;
    return '<svg class="ci" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" aria-hidden="true" focusable="false">' +
      (CAT_ICONS[k] || CAT_ICONS.sonstiges) + '</svg>';
  }

  const CATS = {
    ruine:     { label: 'Ruine',     color: '#e07a3f' },
    bunker:    { label: 'Bunker',    color: '#8e7cc3' },
    industrie: { label: 'Industrie', color: '#5a9bd4' },
    verkehr:   { label: 'Verkehr',   color: '#c9a227' },
    'gelände': { label: 'Gelände',   color: '#6aa84f' },
    sonstiges: { label: 'Sonstiges', color: '#9aa0a6' }
  };
  const catOf = (k) => CATS[k] || CATS.sonstiges;

  // ================================================================== Demo-Orte (Beispiele aus OSM)
  const DEMO = [
    { name: 'Rütt-Arena', cat: 'ruine', lat: 52.48402, lon: 13.405343, note: 'Alte Tribüne des Sportplatzes, als Ruine in OSM eingetragen.' },
    { name: 'Wachturm an der Mauer', cat: 'bunker', lat: 52.508526, lon: 13.379683, note: 'Beobachtungsturm, laut OSM nicht zugänglich.' },
    { name: 'Zivilschutzanlage Blochplatz', cat: 'bunker', lat: 52.549777, lon: 13.386054, note: 'Luftschutzbunker aus dem Zweiten Weltkrieg.' },
    { name: 'Ehem. Grenzübergang Heinrich-Heine-Straße', cat: 'verkehr', lat: 52.506082, lon: 13.412627, note: 'Alter DDR-Grenzübergang.' },
    { name: 'Tunnel 57 – Eingang', cat: 'bunker', lat: 52.536171, lon: 13.394112, note: 'Fluchttunnel, laut OSM gesperrt.' },
    { name: 'Güterbahnhof Heinersdorf', cat: 'gelände', lat: 52.570807, lon: 13.44466, note: 'Aufgegebener Bahnhof.' },
    { name: 'Ausgrabungen am Molkenmarkt', cat: 'gelände', lat: 52.516856, lon: 13.41029, note: 'Archäologische Grabung, laut OSM kein Zutritt.' },
    { name: 'Grenzbunker bei Potsdam', cat: 'bunker', lat: 52.374532, lon: 13.430589, note: 'Historischer Bunker, Ruine.' },
    { name: 'Bunkerruine bei Potsdam', cat: 'ruine', lat: 52.499349, lon: 13.018107, note: 'Bunkerruine im Wald.' },
    { name: 'Einmannbunker', cat: 'bunker', lat: 52.343425, lon: 13.343419, note: 'Kleiner Splitterschutzbunker.' },
    { name: 'Brückenruine Güteraußenring', cat: 'verkehr', lat: 52.399078, lon: 13.472954, note: 'Alte Eisenbahnbrücke.' }
  ];

  // ================================================================== Orte (Städte, Gemeinden, Dörfer)
  const OSM_PLACES = (window.OSM_PLACES || []).slice();
  const FALLBACK = [
    { name: 'Berlin', lat: 52.515, lon: 13.40, kind: 'city', land: 'BE' },
    { name: 'Potsdam', lat: 52.396, lon: 13.06, kind: 'city', land: 'BB' },
    { name: 'Hamburg', lat: 53.551, lon: 9.993, kind: 'city', land: 'HH' },
    { name: 'München', lat: 48.137, lon: 11.575, kind: 'city', land: 'BY' }
  ];
  const PLACES = OSM_PLACES.length ? OSM_PLACES : FALLBACK;

  const KIND_RANK = { city: 0, town: 1, village: 2 };
  const KIND_LABEL = { city: 'Stadt', town: 'Gemeinde', village: 'Dorf' };
  const CAPTURE_KM = { city: 25, town: 8, village: 2 };

  // Bundesland aus Koordinaten (grobe Kästen) – für gleichnamige Orte
  const LAENDER = [
    ['HB', 53.45, 8.45, 53.65, 8.75], ['HB', 52.95, 8.4, 53.25, 9.0],
    ['HH', 53.4, 9.7, 53.75, 10.35], ['BE', 52.34, 13.09, 52.68, 13.76],
    ['SH', 53.3, 8.0, 55.1, 11.3], ['NI', 51.6, 6.5, 53.9, 11.6], ['MV', 53.1, 10.5, 54.7, 14.4],
    ['BB', 51.3, 11.2, 53.6, 14.8], ['ST', 50.9, 10.5, 53.0, 12.6], ['SN', 50.1, 11.8, 51.7, 15.1],
    ['TH', 50.2, 9.8, 51.7, 12.6], ['HE', 49.4, 7.7, 51.7, 10.3], ['NW', 50.3, 5.8, 52.6, 9.5],
    ['RP', 49.0, 6.0, 50.95, 8.6], ['SL', 49.1, 6.3, 49.7, 7.5], ['BW', 47.5, 7.4, 49.8, 10.5],
    ['BY', 47.2, 8.9, 50.6, 13.9]
  ];
  // Achtung: Die Kästen sind grob (BE ist ein Rechteck, das auch Potsdam und das Umland
  // überdeckt, HB reicht bis nach Cuxhaven). Das Bundesland aus den OSM-Daten (fetch_places.sh)
  // ist genauer – es wird nur gefüllt, wenn dort keins steht.
  function landOf(lat, lon) {
    for (let i = 0; i < LAENDER.length; i++) {
      const [code, s, w, n, e] = LAENDER[i];
      if (lat >= s && lat <= n && lon >= w && lon <= e) return code;
    }
    return '';
  }
  PLACES.forEach((p, i) => {
    p.idx = i;
    p.krank = KIND_RANK[p.kind] === undefined ? 3 : KIND_RANK[p.kind];
    if (!p.land) {
      const l = landOf(p.lat, p.lon);
      if (l) p.land = l;
    }
    p.display = p.name.replace(/\s+[-–]\s+.*$/, '');
    p.label = p.name + (p.land ? ' (' + p.land + ')' : '');
  });

  function distKm(lat1, lon1, lat2, lon2) {
    const R = 6371, toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function placesNamed(name) {
    const k = name.trim().toLowerCase();
    return PLACES.filter((p) => p.name.toLowerCase() === k);
  }

  // Ein Lost Place gehört zur Gemeinde/Stadt, die ihn umgibt.
  // Gitter-Index, damit die 21.000 Orte nicht jedes Mal 20.000-mal abgesucht werden.
  const GRID = new Map();
  const GRID_DEG = 0.25;   // ~ 28 km N-S
  PLACES.forEach((p) => {
    const gi = Math.floor(p.lat / GRID_DEG), gj = Math.floor(p.lon / GRID_DEG);
    const k = gi + ':' + gj;
    if (!GRID.has(k)) GRID.set(k, []);
    GRID.get(k).push(p);
  });
  function cityOf(p) {
    if (p.city) return p.city;
    let best = null, bestScore = Infinity, bestKind = 9;
    const gi = Math.floor(p.lat / GRID_DEG), gj = Math.floor(p.lon / GRID_DEG);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const cell = GRID.get((gi + di) + ':' + (gj + dj));
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const c = cell[i];
          const limit = CAPTURE_KM[c.kind] || 2;
          const d = distKm(p.lat, p.lon, c.lat, c.lon);
          if (d > limit) continue;
          const score = c.kind === 'village' ? (d < 1 ? d : d + 100) : d / limit;
          const rank = KIND_RANK[c.kind] === undefined ? 9 : KIND_RANK[c.kind];
          if (score < bestScore - 0.001 || (Math.abs(score - bestScore) <= 0.001 && rank < bestKind)) {
            bestScore = score; best = c; bestKind = rank;
          }
        }
      }
    }
    return best ? best.name : 'Ohne Ort';
  }

  PLACES.forEach((p) => { p.search = (p.name + ' ' + (p.land || '')).toLowerCase(); });

  // ---- Gleichnamige Orte: pro Name bleibt nur der wichtigste stehen ----
  // In OpenStreetMap heißt fast jedes Dorf „Hausen“, „Steinbach“ oder „Roth“ – und es
  // gibt Städte gleichen Namens. Auf der Karte und in der Liste soll jeder Name
  // aber nur einmal auftauchen (sonst steht z. B. „Münster“ zehnmal da).
  // Behalten wird der größte Ort des Namens (Stadt vor Gemeinde vor Dorf).
  // Die Einträge werden nicht gelöscht, nur als „hidden“ markiert: die Suche nach
  // „Münster (Westf)“ findet weiterhin den richtigen, der Name steht dann einmal da.
  (function hideDuplicateNames() {
    const rankOf = (k) => (k === 'city' ? 0 : k === 'town' ? 1 : k === 'village' ? 2 : 3);
    // „Burg - Bórk“ und „Burg“ sind derselbe Name: der Zusatz wird beim Vergleichen
    // genauso entfernt wie bei der Karte (display).
    const normName = (p) => String(p.display || p.name || '').toLowerCase().replace(/\s*\(.*\)\s*$/, '').trim();
    const groups = new Map();
    PLACES.forEach((p) => {
      const k = normName(p);
      if (!k) return;
      let g = groups.get(k);
      if (!g) { g = []; groups.set(k, g); }
      g.push(p);
    });
    groups.forEach((arr) => {
      if (arr.length < 2) return;
      arr.sort((a, b) => rankOf(a.kind) - rankOf(b.kind) || (b.pop || 0) - (a.pop || 0));
      for (let i = 1; i < arr.length; i++) arr[i].hidden = true;
    });
  })();

  function searchPlaces(q) {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const parts = needle.split(/\s+/);
    const hits = [];
    const seen = Object.create(null);
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      if (p.hidden) continue;
      let ok = true;
      for (let j = 0; j < parts.length; j++) if (p.search.indexOf(parts[j]) === -1) { ok = false; break; }
      if (!ok) continue;
      const key = p.name.toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;
      const n = p.name.toLowerCase();
      const start = n.indexOf(needle) === 0;
      const word = !start && new RegExp('(^|[\\s(\\-])' + needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(n);
      hits.push({
        p: p,
        score: (start ? 0 : word ? 40 : 100) + (KIND_RANK[p.kind] === undefined ? 9 : KIND_RANK[p.kind]) * 5 + n.length * 0.01
      });
    }
    hits.sort((a, b) => a.score - b.score);
    return hits.map((h) => h.p);
  }

  const NATIONWIDE = { name: 'Ganz Deutschland', lat: 51.163, lon: 10.447, zoom: 6 };

  // ================================================================== Lost Places aus den zwei Quellen
  // Lost Place Club (lostplace.club): [lat, lon, name, ortsname, kategorie-index]
  const LPC_KAT = [
    null,
    { cat: 'industrie', label: 'Industrie' },
    { cat: 'sonstiges', label: 'Hotel' },
    { cat: 'ruine', label: 'Schule' },
    { cat: 'ruine', label: 'Krankenhaus' },
    { cat: 'bunker', label: 'Militär' },
    { cat: 'bunker', label: 'Bunker' },
    { cat: 'ruine', label: 'Wohnhaus' },
    { cat: 'ruine', label: 'Kirche' },
    { cat: 'gelände', label: 'Freizeit' },
    { cat: 'verkehr', label: 'Verkehr' },
    { cat: 'industrie', label: 'Landwirtschaft' },
    { cat: 'verkehr', label: 'Bahnhof' },
    { cat: 'sonstiges', label: 'Sonstiges' }
  ];

  const SRC = { lpc: 'Lost Place Club', uh: 'UrbexHunt', demo: 'Beispiel' };

  // Einheitlicher Ort: { name, lat, lon, cat, src, key, city, note, rating, nratings, country }
  const PLACES_LPC = (window.LPC_PLACES || []).map((r) => {
    const k = LPC_KAT[r[4]] || { cat: 'sonstiges', label: 'Sonstiges' };
    return {
      name: r[2], lat: r[0], lon: r[1], cat: k.cat, catLabel: k.label,
      src: 'lpc', key: 'lpc:' + r[0].toFixed(5) + ',' + r[1].toFixed(5),
      city: r[3] || '', note: '', rating: 0, nratings: 0, country: 'Deutschland'
    };
  });

  const PLACES_UH = (window.URBEXHUNT || []).map((r) => ({
    name: r[0], lat: r[1], lon: r[2], cat: r[3], catLabel: (CATS[r[3]] || CATS.sonstiges).label,
    src: 'uh', key: 'uh:' + r[0] + '@' + r[1].toFixed(4) + ',' + r[2].toFixed(4),
    city: r[4] || '', note: r[6] || '', rating: r[7] || 0, nratings: r[8] || 0, country: r[5] || ''
  }));

  // Kombinierte Liste für die Anzeige
  const ALL_PLACES = PLACES_LPC.concat(PLACES_UH);

  // ================================================================== Karte
  const map = L.map('map', {
    center: [NATIONWIDE.lat, NATIONWIDE.lon],
    zoom: NATIONWIDE.zoom,
    zoomControl: false,
    attributionControl: true,
    maxZoom: 20,
    preferCanvas: true,
    // Beim Zoomen nicht bei jeder Zwischenstufe neu zeichnen – das ist der
    // Hauptgrund für das Ruckeln bei 28.000 Orten.
    zoomAnimation: false,
    fadeAnimation: false,
    markerZoomAnimation: false,
    updateWhenZooming: false,
    zoomSnap: 1,
    wheelDebounceTime: 40,
    wheelPxPerZoomLevel: 120
  });
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  const satLayer = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 20, maxNativeZoom: 19, attribution: 'Luftbild © Esri, Maxar, Earthstar Geographics' }
  );
  // Grundkarte: OpenStreetMap-Standardkachel. Sie beschriftet Städte selbst –
  // deshalb zeichnen wir unsere eigenen Namen NICHT zusätzlich (siehe unten).
  const streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap-Mitwirkende (ODbL)'
  });

  streetLayer.addTo(map);
  let baseKind = 'street';

  function setBase(kind) {
    baseKind = kind;
    if (kind === 'sat') { map.removeLayer(streetLayer); satLayer.addTo(map); }
    else { map.removeLayer(satLayer); streetLayer.addTo(map); }
    if (document.body && document.body.classList) document.body.classList.toggle('sat', kind === 'sat');
    $$('[data-base]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.base === kind ? 'true' : 'false'));
    renderCityLabels();
  }

  // Sanftes Springen: die Karte bleibt sichtbar, bis die neuen Kacheln da sind.
  // (Beim flyTo über große Strecken war der Kartenbereich kurz leer/weiß.)
  function jumpTo(lat, lon, zoom, duration) {
    const wrap = document.querySelector('.mapwrap');
    if (!wrap) { map.flyTo([lat, lon], zoom, { duration: duration || 0.7 }); return; }
    // Nur abdecken, wenn wirklich weit gesprungen wird (Stadt → ganz Deutschland).
    const from = map.getCenter();
    const far = Math.abs(from.lat - lat) > 1.5 || Math.abs(from.lng - lon) > 2.5;
    if (far) wrap.classList.add('loading');
    const done = () => { wrap.classList.remove('loading'); };
    map.once('moveend', done);
    map.once('zoomend', done);
    map.flyTo([lat, lon], zoom, { duration: duration || 0.7 });
    // Sicherheitsnetz: falls kein moveend kommt
    setTimeout(done, 2500);
    setTimeout(done, 6000);
  }

  // ================================================================== Zustand
  // Eigener Pane für die Ortsnamen: über den Kacheln, unter den Markern.
  // So kann kein Marker die Schrift überdecken (und umgekehrt).
  const cityLabels = L.layerGroup().addTo(map);
  // Marker liegen auf einem Canvas-Layer: 28.000 DOM-Pins wären beim Zoomen viel zu
  // langsam, Kreise auf dem Canvas zeichnet Leaflet in einem Zug.
  const pinCanvas = L.canvas({ padding: 0.5, tolerance: 6 }).addTo(map);
  const markerLayer = L.layerGroup().addTo(map);
  let showLpc = true;
  let showUh = true;
  let showMine = true;
  let filter = 'alle';
  let searchTerm = '';
  let activeCity = NATIONWIDE.name;
  let activeCityName = null;
  let userPos = null;   // letzter ermittelter Standort (für die Entfernung)

  // ================================================================== Ortsnamen auf der Karte
  const LABEL_RULES = [
    { maxZoom: 6,  kinds: ['city'],              max: 60,   big: ['city'] },
    { maxZoom: 9,  kinds: ['city'],              max: 120,  big: ['city'] },
    { maxZoom: 11, kinds: ['city'],              max: 300,  big: ['city'] },
    { maxZoom: 12, kinds: ['city', 'town'],      max: 600,  big: ['city', 'town'] },
    { maxZoom: 16, kinds: ['city', 'town', 'village'], max: 900, big: ['city', 'town'] },
    { maxZoom: 99, kinds: ['city', 'town', 'village'], max: 1200, big: ['city'] }
  ];
  function labelRule(z) {
    for (let i = 0; i < LABEL_RULES.length; i++) if (z <= LABEL_RULES[i].maxZoom) return LABEL_RULES[i];
    return LABEL_RULES[LABEL_RULES.length - 1];
  }

  // Eigene Ebene für die Ortsnamen: über den Kacheln und Markern, klick-durchlässig.
  // Die Styles werden zusätzlich inline gesetzt – Leaflets .leaflet-div-icon
  // (weißer Kasten mit Rand) machte aus jedem Namen einen zweiten, fetten Namen.
  (function setupLabelPane() {
    if (typeof map.createPane === 'function') {
      map.createPane('labelsPane');
      const lp = map.getPane && map.getPane('labelsPane');
      if (lp) {
        lp.style.zIndex = 450;
        lp.style.pointerEvents = 'none';
        lp.style.background = 'none';
      }
    }
  })();

  // Alle Namens-Elemente aus dem DOM räumen (Leaflet räumt erst im nächsten
  // Frame weg – Reste blieben als zweiter Name stehen).
  function clearLabelDom() {
    const boxes = document.querySelectorAll('.leaflet-container .city-label');
    for (let b = 0; b < boxes.length; b++) {
      const el = boxes[b];
      if (el.parentNode) el.parentNode.removeChild(el);
    }
    const stray = document.querySelectorAll('.leaflet-labels-pane > *');
    for (let b = 0; b < stray.length; b++) {
      const el = stray[b];
      if (el.parentNode) el.parentNode.removeChild(el);
    }
  }

  function renderCityLabels() {
    cityLabels.clearLayers();
    // In der OSM-Grundkarte stehen die Ortsnamen schon in der Kachel – eigene
    // Namen würden sie doppeln. Nur im Luftbild (ohne Beschriftung) zeichnen wir.
    if (baseKind !== 'sat') { clearLabelDom(); return; }
    clearLabelDom();
    const z = map.getZoom();
    const rule = labelRule(z);
    const bounds = map.getBounds().pad(0.25);
    const size = map.getSize();
    // Beim Reinzoomen weniger Namen: das hält die Karte flüssig.
    const maxLabels = z <= 8 ? 60 : z <= 10 ? 80 : z <= 12 ? 100 : z <= 14 ? 120 : 160;
    const pts = [];
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      if (p.hidden) continue;
      if (rule.kinds.indexOf(p.kind) === -1) continue;
      if (!bounds.contains([p.lat, p.lon])) continue;
      const pt = map.latLngToContainerPoint([p.lat, p.lon]);
      if (pt.x < -60 || pt.y < -30 || pt.x > size.x + 60 || pt.y > size.y + 30) continue;
      const nm = p.display || p.name;
      pts.push({ p: p, pt: pt, nm: nm, w: nm.length * (p.kind === 'city' ? 7.4 : 6.4) + 8, h: p.kind === 'city' ? 14 : 12 });
    }
    pts.sort((a, b) => {
      const r = a.p.krank - b.p.krank;
      if (r) return r;
      // Bei gleicher Größe: der Ort näher an der Mitte bekommt den Namen
      const da = Math.hypot(a.pt.x - size.x / 2, a.pt.y - size.y / 2);
      const db = Math.hypot(b.pt.x - size.x / 2, b.pt.y - size.y / 2);
      return da - db;
    });

    const taken = [];
    const shownNames = [];
    const overlaps = (r) => {
      for (let i = 0; i < taken.length; i++) {
        const t = taken[i];
        if (r.x < t.x + t.w && r.x + r.w > t.x && r.y < t.y + t.h && r.y + r.h > t.y) return true;
      }
      return false;
    };
    const fold = (s) => String(s).toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
    const nameConflict = (n) => {
      const ln = fold(n);
      for (let i = 0; i < shownNames.length; i++) {
        const o = shownNames[i];
        if (o === ln || o.indexOf(ln) !== -1 || ln.indexOf(o) !== -1) return true;
      }
      return false;
    };

    // Namen, die es in derselben Ansicht schon gibt, werden nicht ein zweites Mal
    // gezeichnet – auch nicht mit Zusatz wie „bei Berlin“ oder „am Main“.
    const baseName = (n) => fold(String(n))
      .replace(/\s*\(.*\)\s*$/, '')
      .replace(/\s+(?:am|an der|bei|b\.|ob|i\.|in der|v\.|a\.)\s+.*$/, '')
      .replace(/\s*[-–]\s*.*$/, '')
      .trim();
    const takenBase = Object.create(null);

    let placed = 0;
    for (let i = 0; i < pts.length && placed < Math.min(rule.max, maxLabels); i++) {
      const it = pts[i];
      const rect = { x: it.pt.x - it.w / 2, y: it.pt.y - it.h / 2, w: it.w, h: it.h };
      const base = baseName(it.nm);
      // Gleicher Name (auch in Schreibvarianten) schon da? Dann weg damit.
      if (overlaps(rect) || nameConflict(it.nm) || takenBase[base]) continue;
      taken.push(rect);
      shownNames.push(fold(it.nm));
      takenBase[base] = 1;
      placed++;
      const big = rule.big.indexOf(it.p.kind) !== -1;
      L.marker([it.p.lat, it.p.lon], {
        interactive: false,
        keyboard: false,
        pane: 'labelsPane',
        icon: L.divIcon({
          className: 'city-label' + (big ? '' : ' small'),
          html: esc(it.nm),
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        })
      }).addTo(cityLabels);
    }
  }
  // Beim Ziehen nicht neu rechnen: sonst ruckelt die Karte bei jedem Mausschritt.
  let dragging = false;
  let moveTimer = null;
  let labelTimer = null;
  function scheduleLabels() {
    clearTimeout(labelTimer);
    labelTimer = setTimeout(renderCityLabels, 90);
  }
  map.on('dragstart', () => { dragging = true; });
  map.on('dragend', () => { dragging = false; });
  map.on('zoomend', () => {
    clearTimeout(labelTimer);
    labelTimer = setTimeout(renderCityLabels, 60);
  });
  map.on('moveend', () => {
    if (dragging) return;
    clearTimeout(labelTimer);
    labelTimer = setTimeout(renderCityLabels, 200);
  });
  map.on('moveend', () => {
    if (dragging) return;
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!document.getElementById('app').hidden) render();
    }, 140);
  });

  // Nach jedem Zoom die Cluster neu berechnen (Größe und Zahl ändern sich mit der Stufe)
  let zoomTimer = null;
  let zoomRaf = null;
  map.on('zoomend', () => {
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => {
      if (document.getElementById('app').hidden) return;
      // in der nächsten Frame zeichnen, damit mehrere Zoom-Ereignisse zusammenfallen
      if (zoomRaf) cancelAnimationFrame(zoomRaf);
      zoomRaf = requestAnimationFrame(() => { zoomRaf = null; render(); });
    }, 120);
  });


  // ================================================================== Pins & Cluster
  // Cluster: Größe und Beschriftung hängen am Zoom.
  // Je weiter man hineinzoomt, desto kleiner der Kreis; ab nahe dran steht keine Zahl mehr drin.
  function clusterSize(z) {
    if (z <= 7) return 46;
    if (z <= 9) return 40;
    if (z <= 10) return 34;
    if (z <= 11) return 28;
    if (z <= 12) return 23;
    if (z <= 13) return 19;
    return 15;
  }
  function clusterLabel(n, z) {
    if (z >= 12) return '';                       // Zahl verschwindet beim Reinzoomen
    if (n > 999) return Math.round(n / 1000) + 'k';
    return String(n);
  }
  // Schöne, kompakte Zahl im Kreis: tabellarische Ziffern, enger Abstand,
  // bei zweistelligen Zahlen etwas kleiner, damit nichts über den Rand läuft.
  function clusterIcon(n, z) {
    const size = clusterSize(z);
    const label = clusterLabel(n, z);
    const fs = label.length >= 3 ? Math.round(size * 0.36) : label.length === 2 ? Math.round(size * 0.40) : Math.round(size * 0.44);
    return L.divIcon({
      className: 'lp-cluster' + (label ? '' : ' plain') + (size >= 40 ? ' big' : '') + (size <= 20 ? ' small' : ''),
      html: '<div class="c" style="width:' + size + 'px;height:' + size + 'px;font-size:' + Math.max(8, fs) + 'px">' +
        '<span class="n">' + label + '</span></div>',
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });
  }

  // Was gerade auf der Karte liegt (für Clustering und Liste)
  let currentItems = [];

  function itemMatches(x) {
    if (!x) return false;
    if (filter !== 'alle' && x.p.cat !== filter) return false;
    if (activeCityName && cityOf(x.p) !== activeCityName) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      const hay = (x.p.name + ' ' + (x.p.city || '') + ' ' + (x.p.note || '')).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  }

  function collectItems() {
    const items = [];
    if (showLpc) PLACES_LPC.forEach((p) => items.push({ p: p, mine: false, src: 'lpc' }));
    if (showUh) PLACES_UH.forEach((p) => items.push({ p: p, mine: false, src: 'uh' }));
    if (showMine) own.forEach((p) => items.push({ p: p, mine: true, src: 'mine' }));
    return items.filter(itemMatches);
  }

  // Filter-Signatur: ändert sich nur, wenn Filter/Suche/Stadt/Quellen wechseln –
  // dann muss die Liste neu gebaut werden, nicht bei jedem Zoom.
  let listSig = '';
  function filterSig() {
    return [showLpc, showUh, showMine, filter, searchTerm, activeCityName || '', own.length].join('|');
  }

  function render() {
    currentItems = collectItems();
    markerLayer.clearLayers();
    const visible = currentItems;
    const sig = filterSig();
    const listDirty = sig !== listSig;
    listSig = sig;

    // Clustering: je nach Zoom werden Pins zusammengefasst
    const z = map.getZoom();
    // Ab Zoom 15 wird nicht mehr gebündelt: dann stehen die einzelnen Punkte da.
    const useCluster = visible.length > 150 && z < 15;
    // Je weiter hinein, desto enger die Zellen: so werden die Cluster immer kleiner.
    const cellSize = z <= 8 ? 110 : z <= 10 ? 78 : z <= 11 ? 60 : z <= 12 ? 46 : z <= 13 ? 34 : 24;

    // Je näher man kommt, desto kleiner werden die Punkte.
    const pinScale = z <= 9 ? 1.25 : z <= 12 ? 1.1 : z <= 14 ? 1 : 0.85;
    const renderPins = (list) => {
      list.forEach((x) => {
        const big = x.mine || x.p.src === 'demo';
        const c = catOf(x.p.cat).color;
        const r = Math.max(3, Math.round((big ? 6.5 : 4.6) * pinScale));
        const m = L.circleMarker([x.p.lat, x.p.lon], {
          renderer: pinCanvas,
          radius: r,
          color: '#0a0c10',
          weight: 1.5,
          fillColor: c,
          fillOpacity: 0.95,
          interactive: true,
          bubblingMouseEvents: false
        });
        m._lpItem = x;
        m.on('click', () => {
          m.bindPopup(popupHtml(x.p, x.mine)).openPopup();
        });
        m.addTo(markerLayer);
      });
    };

    if (!useCluster) {
      const view2 = map.getBounds().pad(0.2);
      renderPins(visible.filter((x) => view2.contains([x.p.lat, x.p.lon])));
    } else {
      // Nur Orte im sichtbaren Ausschnitt bündeln – der Rest liegt ohnehin außerhalb.
      const view = map.getBounds().pad(0.15);
      const inView = visible.filter((x) => view.contains([x.p.lat, x.p.lon]));

      // Zellen bilden; wenn es zu viele Cluster würden, Zellen vergrößern
      // (DOM-Marker sind teuer – lieber etwas größere Kreise als tausende Elemente).
      let cell = cellSize;
      let cells = new Map();
      for (let tries = 0; tries < 4; tries++) {
        cells = new Map();
        inView.forEach((x) => {
          const pt = map.latLngToContainerPoint([x.p.lat, x.p.lon]);
          const k = Math.floor(pt.x / cell) + ':' + Math.floor(pt.y / cell);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(x);
        });
        if (cells.size <= 1200) break;
        cell = Math.round(cell * 1.5);
      }
      cells.forEach((arr) => {
        if (arr.length === 1) { renderPins(arr); return; }
        const lat = arr.reduce((s, x) => s + x.p.lat, 0) / arr.length;
        const lon = arr.reduce((s, x) => s + x.p.lon, 0) / arr.length;
        const m = L.marker([lat, lon], {
          icon: clusterIcon(arr.length, z),
          title: arr.length + (arr.length === 1 ? ' Ort' : ' Orte') + ' – klicken zum Hineinzoomen',
          keyboard: true
        });
        m.on('click', (ev) => {
          // Klick auf den Cluster: die Karte zoomt hinein, die Zahl verschwindet.
          if (ev && ev.originalEvent && L.DomEvent) L.DomEvent.stopPropagation(ev.originalEvent);
          const next = Math.min(17, z + (z <= 10 ? 2 : 1));
          map.flyTo([lat, lon], next, { duration: 0.35 });
          // Sicherheitsnetz: falls das moveend nicht kommt, trotzdem neu zeichnen
          setTimeout(() => { if (map.getZoom() >= next) render(); }, 500);
        });
        m.addTo(markerLayer);
      });
    }

    // Liste: nur neu bauen, wenn sich der Filter geändert hat (nicht beim Zoomen)
    if (listDirty) renderList(visible);
    $('#count').textContent = visible.length.toLocaleString('de-DE') + (visible.length === 1 ? ' Ort' : ' Orte');
    $('#cityLabel').textContent = activeCity;
    scheduleLabels();
  }

  function renderList(visible) {
    const list = $('#list');
    const LIMIT = 300;
    if (!visible.length) {
      const here = activeCity !== NATIONWIDE.name;
      list.innerHTML = '<li class="empty">' +
        (here ? 'Noch keine Orte in ' + esc(activeCity) + '.' : 'Keine Orte für diese Filter.') +
        (here ? ' <button type="button" class="link-btn" id="showAllBtn">Alle Orte anzeigen</button>' : '') +
      '</li>';
      const allBtn = $('#showAllBtn');
      if (allBtn) allBtn.addEventListener('click', () => goToCity('all'));
    } else {
      // Sortierung: nach Stadt, dann nach Name
      const rows = visible.slice().sort((a, b) => {
        const ca = cityOf(a.p), cb = cityOf(b.p);
        return ca.localeCompare(cb, 'de') || a.p.name.localeCompare(b.p.name, 'de');
      });
      const shown = rows.slice(0, LIMIT);
      const cmCount = {};
      comments.forEach((cm) => { cmCount[cm.place] = (cmCount[cm.place] || 0) + 1; });
      let lastCity = null;
      const cityTotal = {};
      rows.forEach((x) => { const c0 = cityOf(x.p); cityTotal[c0] = (cityTotal[c0] || 0) + 1; });
      list.innerHTML = shown.map((x) => {
        const c = catOf(x.p.cat);
        const where = cityOf(x.p);
        const k = placeKey(x.p, x.mine);
        const cc = cmCount[k] || 0;
        const head = where !== lastCity
          ? '<li class="group"><span class="group-name">' + esc(where) + '</span><span class="group-count">' + (cityTotal[where] || 0) + '</span></li>'
          : '';
        lastCity = where;
        return head + '<li><button type="button" class="row" data-lat="' + x.p.lat + '" data-lon="' + x.p.lon + '" data-key="' + esc(k) + '">' +
          '<span class="cat-ico" style="color:' + c.color + '">' + catIcon(x.p.cat, 15) + '</span>' +
          '<span class="row-txt"><b>' + esc(x.p.name) + '</b><small>' + esc(c.label) + (where && where !== 'Ohne Ort' ? ' · ' + esc(where) : '') + (x.mine ? ' · dein Ort' : '') + '</small></span>' +
          (cc ? '<span class="cm-badge" title="' + cc + ' Kommentar' + (cc === 1 ? '' : 'e') + '">💬 ' + cc + '</span>' : '') +
          '<span class="src-dot">' + (x.mine ? 'dein' : esc(x.src === 'lpc' ? 'LPC' : 'UH')) + '</span>' +
          '<span class="go">›</span>' +
        '</button></li>';
      }).join('') +
      (rows.length > LIMIT
        ? '<li class="empty">… und ' + (rows.length - LIMIT) + ' weitere. Zoome auf eine Stadt oder nutze die Suche.</li>'
        : '');
    }
  }

  // Klick in der Liste: zur Position springen und Popup öffnen
  $('#list').addEventListener('click', (e) => {
    const b = e.target.closest('button.row');
    if (!b) return;
    const lat = +b.dataset.lat, lon = +b.dataset.lon;
    const key = b.dataset.key;
    map.flyTo([lat, lon], Math.max(map.getZoom(), 16), { duration: 0.55 });
    map.once('moveend', () => {
      const item = currentItems.find((x) => placeKey(x.p, x.mine) === key);
      if (!item) return;
      const m = L.circleMarker([item.p.lat, item.p.lon], {
        renderer: pinCanvas, radius: 8, color: '#0a0c10', weight: 2,
        fillColor: catOf(item.p.cat).color, fillOpacity: 1
      });
      m.addTo(markerLayer);
      m.bindPopup(popupHtml(item.p, item.mine)).openPopup();
    });
  });

  // ================================================================== Popup
  // Info zum Ort: was man wissen muss (Gefahren) und wie er entstanden ist.
  // Wo die Quelle einen Text liefert, wird er gelesen; fehlt er, steht dort ein
  // ehrlicher Hinweis statt erfundener Angaben.
  const DANGER_RULES = [
    { re: /kamera|überwach|video|cctv|alarm/i, txt: 'Kameraüberwachung möglich' },
    { re: /wächter|wachmann|security|bewach|hund/i, txt: 'Wachdienst oder Hunde' },
    { re: /zaun|abgesperrt|abgeriegelt|verschlossen|tor/i, txt: 'Zaun oder verschlossenes Tor' },
    { re: /baufällig|einsturz|marode|einsturzgefahr|brüchig|morsch/i, txt: 'Baufällig – Einsturzgefahr' },
    { re: /asbest|schimmel|gift|chemie|öl|fäkal/i, txt: 'Schadstoffe möglich' },
    { re: /betret|verboten|illegal|polizei|anzeige|hausfrieden/i, txt: 'Betreten untersagt' },
    { re: /nachbar|anwohner|wohngebiet|dichte bebauung/i, txt: 'Gut einsehbar / Anwohner' },
    { re: /lebensgefahr|gefährlich|sturz|absturz|tiefe|schacht/i, txt: 'Gefährliche Stellen (Schächte, Abstürze)' }
  ];

  function dangerInfo(p) {
    const text = p.note || '';
    const hits = [];
    DANGER_RULES.forEach((r) => { if (r.re.test(text) && hits.indexOf(r.txt) === -1) hits.push(r.txt); });
    if (hits.length) return { items: hits, guessed: false };
    // Nichts im Text: allgemeine Angaben je Art des Ortes (als Hinweis, nicht als Fakt)
    const byCat = {
      ruine: 'Baufällige Bausubstanz, Stolperfallen',
      bunker: 'Dunkle Räume, schlechte Luft',
      industrie: 'Verfallene Böden, Schächte',
      verkehr: 'Gleise und Anlagen – Vorsicht',
      'gelände': 'Unwegsames Gelände',
      sonstiges: 'Verfallenes Bauwerk'
    };
    return { items: [byCat[p.cat] || 'Verfallenes Bauwerk'], guessed: true };
  }

  function storyInfo(p) {
    const note = (p.note || '').trim();
    const year = note.match(/\b(1[89]\d\d|20[0-2]\d)\b/);
    const built = note.match(/\b(?:erbaut|gebaut|errichtet|entstanden|eröffnet|gegründet)\b[^.]{0,60}/i);
    const why = note.match(/\b(?:geschlossen|aufgegeben|stillgelegt|verlassen|leerstehend|aufgelöst|verfallen)\b[^.]{0,80}/i);
    if (built || why) {
      return { text: [built ? built[0] : '', why ? why[0] : ''].filter(Boolean).join('. ').trim(), guessed: false };
    }
    if (note) return { text: note.slice(0, 220), guessed: false };
    return { text: 'Keine Angaben zur Entstehung oder Stilllegung in der Quelle.', guessed: true };
  }

  function infoBlocks(p) {
    const d = dangerInfo(p);
    const st = storyInfo(p);
    const li = (arr) => arr.map((t) => '<li>' + esc(t) + '</li>').join('');
    return (
      '<div class="pp-info">' +
        '<section class="pp-info-box pp-danger">' +
          '<h4>Aufpassen</h4>' +
          '<ul>' + li(d.items) + '</ul>' +
          (d.guessed ? '<small class="pp-guess">Allgemeiner Hinweis – keine Angabe der Quelle</small>' : '') +
        '</section>' +
        '<section class="pp-info-box pp-story">' +
          '<h4>Geschichte</h4>' +
          (st.guessed ? '<p class="pp-guess">' + esc(st.text) + '</p>' : '<p>' + esc(st.text) + '</p>') +
        '</section>' +
      '</div>'
    );
  }

  // Premium-Block im Popup: Entfernung, Parkplätze, Gelände, Teilen
  function premiumBlock(p, key) {
    const prem = isPremium();
    const shareBtn = prem
      ? '<button type="button" class="pp-prem-link" data-share="' + esc(key) + '">Ort teilen (Link kopieren)</button>'
      : '<a href="#" class="pp-prem-link" data-openprem="1">Ort teilen – mit Premium</a>';
    if (!prem) {
      return '<div class="pp-prem">' +
        '<div class="pp-prem-head">★ Premium</div>' +
        '<p class="pp-prem-txt">Genaue Entfernung, Parkplätze, Gelände im Luftbild und Orte teilen.</p>' +
        shareBtn +
      '</div>';
    }
    const dist = userPos
      ? 'ca. ' + distKm(userPos.lat, userPos.lon, p.lat, p.lon).toFixed(1) + ' km von deinem Standort'
      : 'Standort noch nicht ermittelt';
    const parkUrl = 'https://www.openstreetmap.org/#map=17/' + p.lat.toFixed(5) + '/' + p.lon.toFixed(5) + '&layers=Y';
    return '<div class="pp-prem">' +
      '<div class="pp-prem-head">★ Premium</div>' +
      '<div class="pp-prem-row"><b>Entfernung</b><span>' + esc(dist) + '</span></div>' +
      '<div class="pp-prem-row"><b>Parkplätze</b><a href="' + parkUrl + '" target="_blank" rel="noopener">Parkplätze auf der Karte ansehen</a></div>' +
      '<div class="pp-prem-row"><b>Gelände</b><span>Luftbild rundherum ansehen (Satellit)</span></div>' +
      shareBtn +
    '</div>';
  }

  function popupHtml(p, mine) {
    const c = catOf(p.cat);
    const mapsUrl = 'https://www.openstreetmap.org/?mlat=' + p.lat + '&mlon=' + p.lon + '#map=19/' + p.lat + '/' + p.lon;
    const gmapsUrl = 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lon;
    const key = placeKey(p, mine);
    const list = commentsFor(p, mine);
    const loggedIn = !!currentUser;
    const srcName = mine ? 'Dein Ort' : (SRC[p.src] || 'Quelle');
    const items = list.length
      ? list.map((cm) =>
          '<li class="cm' + (loggedIn && cm.user === currentUser ? ' mine' : '') + '">' +
            '<span class="cm-head">' +
              '<span class="cm-av">' + esc((cm.name || '?').charAt(0).toUpperCase()) + '</span>' +
              '<b class="cm-name" data-cmuser="' + esc(cm.user || '') + '">' + esc(cm.name) + '</b>' +
              '<span>' + esc(fmtDate(cm.at)) + '</span>' +
            '</span>' +
            '<p class="cm-text">' + esc(cm.text) + '</p>' +
            (loggedIn && cm.user === currentUser
              ? '<button type="button" class="link-danger cm-del" data-cdel="' + esc(cm.id) + '">löschen</button>'
              : '') +
          '</li>'
        ).join('')
      : '<li class="cm-empty">Noch keine Kommentare. Sei der Erste!</li>';

    const where = [p.city, (p.country && p.country !== 'Deutschland' && p.country !== p.city) ? p.country : '']
      .filter(Boolean).join(' · ');
    const photoBox =
      '<div class="ph-box">' +
        '<div class="ph-head">' +
          '<span class="cm-title">Fotos <span class="cm-count ph-count">0</span></span>' +
          (loggedIn
            ? '<label class="ph-add" title="Bild hinzufügen">＋ Bild' +
                '<input type="file" accept="image/*" data-phinput="' + esc(key) + '" hidden>' +
              '</label>'
            : '<a href="#" class="ph-add" data-openlogin="1">＋ Bild</a>') +
        '</div>' +
        '<div class="ph-grid" data-phgrid="' + esc(key) + '"><span class="ph-empty">Lade die Fotos …</span></div>' +
      '</div>';
    return (
      '<div class="pp" data-key="' + esc(key) + '">' +
        '<div class="pp-top">' +
          '<span class="pp-cat" style="--c:' + c.color + '">' + catIcon(p.cat, 12) + esc(p.catLabel || c.label) + '</span>' +
          '<span class="pp-src">' + esc(srcName) + '</span>' +
        '</div>' +
        '<strong class="pp-name">' + esc(p.name) + '</strong>' +
        (where ? '<div class="pp-where">' + esc(where) + '</div>' : '') +
        photoBox +
        infoBlocks(p) +
        (p.rating > 0
          ? '<div class="pp-meta"><span class="star">★ ' + p.rating.toFixed(1) + '</span><span>' + p.nratings + ' Bewertungen</span></div>'
          : '') +
        '<div class="pp-coords">' + Number(p.lat).toFixed(5) + ', ' + Number(p.lon).toFixed(5) + '</div>' +
        premiumBlock(p, key) +
        '<div class="pp-actions">' +
          '<a href="' + mapsUrl + '" target="_blank" rel="noopener">OSM</a>' +
          '<a href="' + gmapsUrl + '" target="_blank" rel="noopener">Google Maps</a>' +
          (mine ? '<button type="button" class="link-danger" data-del="' + esc(p.id) + '">Löschen</button>' : '') +
        '</div>' +
        '<div class="cm-box">' +
          '<div class="cm-title">Kommentare <span class="cm-count">' + list.length + '</span></div>' +
          '<ul class="cm-list" data-cm="' + esc(key) + '">' + items + '</ul>' +
          (loggedIn
            ? '<form class="cm-form" data-cform="' + esc(key) + '">' +
                '<textarea class="cm-input" rows="2" maxlength="400" placeholder="Schreib einen Kommentar …" aria-label="Kommentar"></textarea>' +
                '<button type="submit" class="btn small">Senden</button>' +
              '</form>'
            : '<p class="cm-login">Zum Kommentieren <a href="#" class="link-btn" data-openlogin="1">anmelden</a>.</p>') +
        '</div>' +
      '</div>'
    );
  }

  function findPlaceByKey(key) {
    if (!key) return null;
    if (key.indexOf('own:') === 0) {
      const p = own.find((x) => 'own:' + x.id === key);
      return p ? { p: p, mine: true } : null;
    }
    const p = ALL_PLACES.find((x) => placeKey(x, false) === key) || DEMO.find((x) => placeKey(x, false) === key);
    return p ? { p: p, mine: false } : null;
  }

  function refreshOpenPopup() {
    const open = map._popup;
    if (!open || typeof open.setContent !== 'function') return;
    const el = open.getElement && open.getElement();
    const keyEl = el && el.querySelector('.pp');
    const key = keyEl && keyEl.dataset.key;
    const found = findPlaceByKey(key);
    if (!found) return;
    open.setContent(popupHtml(found.p, found.mine));
    open.update();
    const el2 = open.getElement && open.getElement();
    fillGallery(el2 && el2.querySelector('.pp'), open);
  }

  // Galerie eines Ortes füllen (Bilder aus der IndexedDB)
  function fillGallery(ppEl, popup) {
    const grid = ppEl && ppEl.querySelector('[data-phgrid]');
    if (!grid) return;
    const key = grid.dataset.phgrid;
    const found = findPlaceByKey(key);
    if (!found) { grid.innerHTML = ''; return; }
    photosFor(found.p, found.mine).then((rows) => {
      if (!grid.isConnected) return;
      const count = ppEl.querySelector('.ph-count');
      if (count) count.textContent = String(rows.length);
      if (!rows.length) {
        grid.innerHTML = '<span class="ph-empty">Noch keine Fotos. ' + (currentUser ? 'Lade das erste hoch!' : 'Zum Hochladen anmelden.') + '</span>';
        return;
      }
      grid.innerHTML = rows.map((ph) =>
        '<figure class="ph-item">' +
          '<img src="' + ph.data + '" alt="Foto von ' + esc(found.p.name) + '" loading="lazy">' +
          '<figcaption>' + esc(ph.name || 'Foto') + '</figcaption>' +
          (currentUser && ph.user === currentUser
            ? '<button type="button" class="ph-del" data-phdel="' + esc(ph.id) + '" title="Foto löschen">×</button>'
            : '') +
        '</figure>'
      ).join('');
      grid.querySelectorAll('.ph-item img').forEach((im) => {
        im.addEventListener('click', () => {
          const lb = $('#lightbox');
          if (!lb) return;
          lb.querySelector('img').src = im.src;
          lb.querySelector('img').alt = im.alt;
          lb.hidden = false;
        });
      });
      grid.querySelectorAll('[data-phdel]').forEach((b) => {
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          if (!confirm('Foto löschen?')) return;
          removePhoto(b.dataset.phdel, found.p, found.mine).then((ok) => {
            if (ok && popup) { popup.setContent(popupHtml(found.p, found.mine)); popup.update(); }
          });
        });
      });
    });
  }

  map.on('popupopen', (e) => {
    const el = e.popup.getElement();
    if (!el) return;

    const ppEl = el.querySelector('.pp');
    fillGallery(ppEl, e.popup);

    const phInput = el.querySelector('[data-phinput]');
    if (phInput) phInput.addEventListener('change', () => {
      const file = phInput.files && phInput.files[0];
      if (!file) return;
      if (!/^image\//.test(file.type)) { alert('Bitte eine Bilddatei wählen.'); phInput.value = ''; return; }
      const key = phInput.dataset.phinput;
      const found = findPlaceByKey(key);
      if (!found) return;
      const grid = el.querySelector('[data-phgrid]');
      if (grid) grid.innerHTML = '<span class="ph-empty">Bild wird geladen …</span>';
      shrinkImage(file).then((dataUrl) => addPhoto(found.p, found.mine, dataUrl, file.name))
        .then(() => {
          phInput.value = '';
          e.popup.setContent(popupHtml(found.p, found.mine));
          e.popup.update();
        })
        .catch((err) => {
          alert(err && err.message ? err.message : 'Bild konnte nicht geladen werden.');
          fillGallery(ppEl, e.popup);
        });
    });

    const form = el.querySelector('form.cm-form');
    if (form) {
      const input = form.querySelector('textarea.cm-input');
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const text = (input.value || '').trim();
        if (!text) { input.focus(); return; }
        const found = findPlaceByKey(form.dataset.cform);
        if (!found) return;
        addComment(found.p, found.mine, text);
        e.popup.setContent(popupHtml(found.p, found.mine));
        e.popup.update();
      });
    }
    el.querySelectorAll('[data-cdel]').forEach((b) => {
      b.addEventListener('click', () => {
        if (!confirm('Kommentar löschen?')) return;
        if (!removeComment(b.dataset.cdel)) return;
        const keyEl = el.querySelector('.pp');
        const found = findPlaceByKey(keyEl && keyEl.dataset.key);
        if (!found) return;
        e.popup.setContent(popupHtml(found.p, found.mine));
        e.popup.update();
      });
    });
    el.querySelectorAll('[data-cmuser]').forEach((b) => {
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const who = b.dataset.cmuser;
        if (!who) return;
        if (!isPremium()) { openPremium(); return; }
        openProfile(who);
      });
    });
    const premLink = el.querySelector('[data-openprem]');
    if (premLink) premLink.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      openPremium();
    });
    const shareBtn = el.querySelector('[data-share]');
    if (shareBtn) shareBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const key = shareBtn.dataset.share;
      const found = findPlaceByKey(key);
      if (!found) return;
      const p = found.p;
      const url = location.origin + location.pathname + '#lp=' + encodeURIComponent(key);
      const txt = p.name + ' – Lost Place auf der Karte: ' + url;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => {
          shareBtn.textContent = 'Link kopiert ✓';
          setTimeout(() => { shareBtn.textContent = 'Ort teilen (Link kopieren)'; }, 1800);
        }).catch(() => { prompt('Link kopieren:', txt); });
      } else { prompt('Link kopieren:', txt); }
    });

    const loginBtn = el.querySelector('[data-openlogin]');
    if (loginBtn) loginBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      map.closePopup();
      openAuth('login');
    });

    const btn = el.querySelector('[data-del]');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const p = own.find((x) => x.id === btn.dataset.del);
      if (!p) return;
      if (!confirm('„' + p.name + '“ wirklich löschen?')) return;
      own = own.filter((x) => x.id !== p.id);
      saveOwn();
      map.closePopup();
      render();
    });
  });

  (function lightbox() {
    const lb = $('#lightbox');
    if (!lb) return;
    const close = () => { lb.hidden = true; lb.querySelector('img').src = ''; };
    lb.addEventListener('click', (ev) => { if (ev.target === lb || ev.target.classList.contains('lb-close')) close(); });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !lb.hidden) close(); });
  })();

  // ================================================================== Neuen Ort setzen
  const form = $('#add');
  const hint = $('#addHint');
  const formError = $('#formError');
  let placing = false;

  function showMap() {
    if (window.matchMedia('(max-width: 860px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function startPlacing() {
    placing = true;
    form.hidden = false;
    map.getContainer().classList.add('picking');
    hint.textContent = 'Jetzt auf die Karte tippen – der Ort wird dort gesetzt.';
    formError.textContent = '';
    $('#f-name').focus();
  }
  function stopPlacing() {
    placing = false;
    map.getContainer().classList.remove('picking');
    hint.textContent = '';
  }

  $('#btnAdd').addEventListener('click', () => {
    if (placing) { stopPlacing(); form.hidden = true; }
    else { startPlacing(); showMap(); }
  });
  $('#btnCancel').addEventListener('click', () => { stopPlacing(); form.hidden = true; form.reset(); });

  map.on('click', (e) => {
    if (!placing) return;
    $('#f-lat').value = e.latlng.lat.toFixed(6);
    $('#f-lon').value = e.latlng.lng.toFixed(6);
    hint.textContent = 'Gesetzt bei ' + e.latlng.lat.toFixed(5) + ', ' + e.latlng.lng.toFixed(5) + '. Nochmal tippen verschiebt den Ort.';
  });

  const sel = $('#f-cat');
  Object.keys(CATS).forEach((k) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = CATS[k].label;
    sel.appendChild(o);
  });

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = $('#f-name').value.trim();
    const note = $('#f-note').value.trim();
    const lat = parseFloat($('#f-lat').value);
    const lon = parseFloat($('#f-lon').value);

    formError.textContent = '';
    if (!name) { formError.textContent = 'Bitte gib dem Ort einen Namen.'; return; }
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      formError.textContent = 'Bitte tippe zuerst auf die Karte, um die Position zu setzen.'; return;
    }

    own.push({
      id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: name, cat: sel.value, note: note, lat: lat, lon: lon, at: new Date().toISOString()
    });
    saveOwn();
    render();
    stopPlacing();
    form.hidden = true;
    form.reset();
    map.flyTo([lat, lon], 17, { duration: 0.5 });
    map.once('moveend', () => {
      const item = currentItems.find((x) => x.mine && x.p.lat === lat && x.p.lon === lon);
      if (!item) return;
      const m = L.circleMarker([lat, lon], {
        renderer: pinCanvas, radius: 8, color: '#0a0c10', weight: 2,
        fillColor: catOf(item.p.cat).color, fillOpacity: 1
      });
      m.addTo(markerLayer);
      m.bindPopup(popupHtml(item.p, true)).openPopup();
    });
  });

  // Legende mit den Kategorie-Zeichen füllen
  (function fillLegend() {
    const order = ['ruine', 'bunker', 'industrie', 'verkehr', 'gelände', 'sonstiges'];
    $$('.legend .lg-row').forEach((row, i) => {
      const k = order[i];
      const box = row.querySelector('.lg-ico');
      if (!k || !box) return;
      box.innerHTML = catIcon(k, 11);
      box.style.color = CATS[k].color;
      box.style.background = 'transparent';
    });
  })();

  // ================================================================== Filter & Suche
  // Kategorie-Chips
  const chipBox = $('#catChips');
  const chipAll = document.createElement('button');
  chipAll.type = 'button';
  chipAll.className = 'cat-chip';
  chipAll.dataset.cat = 'alle';
  chipAll.innerHTML = '<svg class="ci" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 6h16v3H4zm0 5h16v3H4zm0 5h10v3H4z"/></svg>Alle';
  chipBox.appendChild(chipAll);
  Object.keys(CATS).forEach((k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat-chip';
    b.dataset.cat = k;
    b.style.setProperty('--c', CATS[k].color);
    b.innerHTML = catIcon(k, 13) + CATS[k].label;
    chipBox.appendChild(b);
  });
  function paintChips() {
    $$('.cat-chip', chipBox).forEach((b) => b.setAttribute('aria-pressed', b.dataset.cat === filter ? 'true' : 'false'));
  }
  chipBox.addEventListener('click', (e) => {
    const b = e.target.closest('.cat-chip');
    if (!b) return;
    filter = b.dataset.cat;
    paintChips();
    render();
  });
  paintChips();

  // ---------- Suchleiste mit Vorschlägen ----------
  // Tippt man „N“ ein, erscheinen gleich die Orte, die mit N anfangen.
  const suggestEl = $('#suggest');
  const searchInput = $('#search');
  let searchTimer = null;
  let sugList = [];
  let sugIdx = -1;

  function suggestRows(q) {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const out = [];
    const seen = Object.create(null);
    const add = (p, kind) => {
      const key = p.name.toLowerCase() + '|' + (p.land || '');
      if (seen[key]) return;
      seen[key] = 1;
      out.push({ p: p, kind: kind });
    };
    // 1) Orte (Städte, Gemeinden, Dörfer) – Namen, die mit der Eingabe anfangen, zuerst
    const places = searchPlaces(needle);
    for (let i = 0; i < places.length && out.length < 12; i++) add(places[i], KIND_LABEL[places[i].kind] || 'Ort');
    // 2) Lost Places, die so heißen
    const lp = [];
    for (let i = 0; i < ALL_PLACES.length && lp.length < 8; i++) {
      const p = ALL_PLACES[i];
      if (p.name.toLowerCase().indexOf(needle) === 0) lp.push(p);
    }
    for (let i = 0; i < lp.length && out.length < 16; i++) {
      const p = lp[i];
      out.push({ p: p, kind: 'Lost Place', lp: true });
    }
    return out;
  }

  function paintSuggest() {
    if (!sugList.length) {
      suggestEl.hidden = true;
      searchInput.setAttribute('aria-expanded', 'false');
      return;
    }
    suggestEl.innerHTML = sugList.map((it, i) => {
      const p = it.p;
      if (it.lp) {
        const c = catOf(p.cat);
        return '<li><button type="button" role="option" class="' + (i === sugIdx ? 'act' : '') + '" data-i="' + i + '">' +
          '<span class="s-ico" style="color:' + c.color + ';background:color-mix(in srgb, ' + c.color + ' 16%, transparent)">' + catIcon(p.cat, 13) + '</span>' +
          '<span class="s-txt"><b>' + esc(p.name) + '</b><small>' + esc([p.city, p.country].filter(Boolean).join(' · ')) + '</small></span>' +
          '<span class="s-kind">Lost Place</span>' +
        '</button></li>';
      }
      return '<li><button type="button" role="option" class="' + (i === sugIdx ? 'act' : '') + '" data-i="' + i + '">' +
        '<span class="s-ico">' + esc((p.name || '?').charAt(0).toUpperCase()) + '</span>' +
        '<span class="s-txt"><b>' + esc(p.label || p.name) + '</b><small>' + esc(it.kind) + '</small></span>' +
      '</button></li>';
    }).join('');
    suggestEl.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
  }

  function closeSuggest() {
    sugList = []; sugIdx = -1;
    suggestEl.hidden = true;
    searchInput.setAttribute('aria-expanded', 'false');
  }

  // Enter drückt: Vorschlag wählen – oder, wenn (noch) keiner in der Liste steht,
  // die Eingabe direkt als Ort behandeln und dorthin springen.
  function pickFromInput() {
    if (sugIdx >= 0 && sugList[sugIdx]) { pickSuggest(sugIdx); return; }
    if (sugList.length) { pickSuggest(0); return; }
    const q = searchInput.value.trim();
    if (!q) return;
    const rows = suggestRows(q);
    if (rows.length) { sugList = rows; sugIdx = 0; paintSuggest(); pickSuggest(0); return; }
    // Nichts in der Vorschlagsliste: trotzdem versuchen, den Text als Ort zu finden
    const places = searchPlaces(q);
    if (places.length) { goToCity(places[0].idx); return; }
    const needle = q.toLowerCase();
    for (let i = 0; i < ALL_PLACES.length; i++) {
      const p = ALL_PLACES[i];
      if (p.name.toLowerCase().indexOf(needle) === 0) {
        closeSuggest();
        searchInput.value = p.name;
        searchTerm = '';
        map.flyTo([p.lat, p.lon], 17, { duration: 0.6 });
        map.once('moveend', () => {
          const item = currentItems.find((x) => x.p === p);
          if (item) openItemPopup(item);
        });
        return;
      }
    }
  }

  function pickSuggest(i) {
    const it = sugList[i];
    if (!it) return;
    const p = it.p;
    if (it.lp) {
      // Lost Place: Karte dorthin, Popup auf
      closeSuggest();
      searchInput.value = p.name;
      searchTerm = '';
      map.flyTo([p.lat, p.lon], 17, { duration: 0.6 });
      map.once('moveend', () => {
        const item = currentItems.find((x) => x.p === p);
        if (item) openItemPopup(item);
      });
      return;
    }
    // Ort: Karte auf die Stadt, Liste auf die Stadt gefiltert
    closeSuggest();
    searchInput.value = p.name;
    searchTerm = '';
    goToCity(p.idx);
  }

  function openItemPopup(x) {
    const m = L.circleMarker([x.p.lat, x.p.lon], {
      renderer: pinCanvas, radius: 9, color: '#0a0c10', weight: 2,
      fillColor: catOf(x.p.cat).color, fillOpacity: 1
    });
    m.addTo(markerLayer);
    m.bindPopup(popupHtml(x.p, x.mine)).openPopup();
  }

  searchInput.addEventListener('input', () => {
    const v = searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      sugList = suggestRows(v);
      sugIdx = -1;
      paintSuggest();
      searchTerm = v.trim();
      render();
    }, 120);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && sugList.length) {
      e.preventDefault();
      sugIdx = (sugIdx + 1) % sugList.length;
      paintSuggest();
    } else if (e.key === 'ArrowUp' && sugList.length) {
      e.preventDefault();
      sugIdx = (sugIdx - 1 + sugList.length) % sugList.length;
      paintSuggest();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pickFromInput();
    } else if (e.key === 'Escape') {
      closeSuggest();
    }
  });

  suggestEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b) pickSuggest(+b.dataset.i);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) closeSuggest();
  });

  $('#chk-lpc').addEventListener('change', (e) => { showLpc = e.target.checked; render(); });
  $('#chk-uh').addEventListener('change', (e) => { showUh = e.target.checked; render(); });
  $('#chk-mine').addEventListener('change', (e) => { showMine = e.target.checked; render(); });

  $('#btnResetFilter').addEventListener('click', () => {
    filter = 'alle'; searchTerm = ''; activeCity = NATIONWIDE.name; activeCityName = null;
    $('#search').value = '';
    showLpc = showUh = showMine = true;
    $('#chk-lpc').checked = $('#chk-uh').checked = $('#chk-mine').checked = true;
    paintChips();
    render();
    jumpTo(NATIONWIDE.lat, NATIONWIDE.lon, NATIONWIDE.zoom, 0.7);
  });

  // Standort
  $('#btnLocate').addEventListener('click', () => {
    if (!navigator.geolocation) { alert('Standort wird von diesem Browser nicht unterstützt.'); return; }
    navigator.geolocation.getCurrentPosition((pos) => {
      const lat = pos.coords.latitude, lon = pos.coords.longitude;
      userPos = { lat: lat, lon: lon };
      map.flyTo([lat, lon], 14, { duration: 0.7 });
      L.circleMarker([lat, lon], { radius: 7, color: '#58c48a', fillColor: '#58c48a', fillOpacity: .35, weight: 2 }).addTo(map);
    }, () => alert('Standort konnte nicht ermittelt werden.'));
  });

  // ================================================================== Orts-Auswahl
  const citiesEl = $('#cities');
  const citiesBackdrop = $('#citiesBackdrop');
  let cityFilter = '';

  function cityCounts() {
    const counts = {};
    const items = [];
    if (showLpc) PLACES_LPC.forEach((p) => items.push(p));
    if (showUh) PLACES_UH.forEach((p) => items.push(p));
    if (showMine) own.forEach((p) => items.push(p));
    items.forEach((p) => { const c = cityOf(p); counts[c] = (counts[c] || 0) + 1; });
    return counts;
  }

  function renderCityList() {
    const counts = cityCounts();
    const q = cityFilter.trim();
    const rows = q ? searchPlaces(q) : PLACES.filter((p) => p.kind === 'city').slice(0, 120);
    const list = $('#cityList');
    if (!rows.length) {
      list.innerHTML = '<li class="city-none">Kein Ort gefunden. Tippe einen Namen wie „Potsdam“ oder „Teltow“.</li>';
      return;
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    list.innerHTML =
      (q ? '' :
        '<li><button type="button" class="city-btn" data-idx="all">' +
          '<span><b>' + esc(NATIONWIDE.name) + '</b><small>alle Orte anzeigen</small></span>' +
          '<span class="city-count">' + total.toLocaleString('de-DE') + ' Orte</span>' +
        '</button></li>') +
      rows.map((c) => {
        const n = counts[c.name] || 0;
        return '<li><button type="button" class="city-btn" data-idx="' + c.idx + '">' +
          '<span><b>' + esc(c.label) + '</b><small>' + esc(KIND_LABEL[c.kind] || 'Ort') + '</small></span>' +
          '<span class="city-count">' + n.toLocaleString('de-DE') + (n === 1 ? ' Ort' : ' Orte') + '</span>' +
        '</button></li>';
      }).join('');
  }

  function goToCity(idx) {
    if (idx === 'all') {
      activeCity = NATIONWIDE.name; activeCityName = null;
      render();
      jumpTo(NATIONWIDE.lat, NATIONWIDE.lon, NATIONWIDE.zoom, 0.7);
      closeCities();
      return;
    }
    const p = PLACES[+idx];
    if (!p) { closeCities(); return; }
    activeCity = p.name;
    activeCityName = p.name;
    render();
    const zoom = p.kind === 'city' ? 12 : p.kind === 'town' ? 13 : 14;
    jumpTo(p.lat, p.lon, zoom, 0.7);
    closeCities();
  }

  function openCities() {
    cityFilter = '';
    $('#citySearch').value = '';
    renderCityList();
    citiesEl.hidden = false;
    citiesBackdrop.hidden = false;
    $('#citySearch').focus();
  }
  function closeCities() { citiesEl.hidden = true; citiesBackdrop.hidden = true; }

  $('#btnCity').addEventListener('click', openCities);
  $('#citiesClose').addEventListener('click', closeCities);
  $('#citiesBackdrop').addEventListener('click', closeCities);
  $('#citySearch').addEventListener('input', (e) => { cityFilter = e.target.value; renderCityList(); });
  $('#cityList').addEventListener('click', (e) => {
    const b = e.target.closest('button.city-btn');
    if (b) goToCity(b.dataset.idx);
  });

  // ================================================================== Steuerung
  $$('[data-base]').forEach((b) => b.addEventListener('click', () => setBase(b.dataset.base)));
  setBase('street');

  $('#btnExport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(own, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'meine-lostplaces.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  // ================================================================== Premium-Overlay
  const premiumEl = $('#premium');
  let premiumPlan = 'first';

  function paintPlans() {
    const box = $('#plans');
    if (!box) return;
    const hadTrial = !!(currentUser && users[currentUser] && users[currentUser].premium && users[currentUser].premium.trialUsed);
    box.innerHTML = ['first', 'month', 'year', 'forever'].map((id) => {
      const p = PREMIUM_PLANS[id];
      const tag = id === 'first' ? (hadTrial ? '<span class="tag">schon genutzt</span>' : '<span class="tag">Angebot</span>')
        : id === 'forever' ? '<span class="tag">einmalig</span>' : '';
      return '<button type="button" class="plan" data-plan="' + id + '" aria-pressed="' + (id === premiumPlan ? 'true' : 'false') + '">' +
        tag +
        '<b>' + esc(p.label) + '</b>' +
        '<span class="price">' + p.price + ' €</span>' +
        '<small>' + esc(p.note) + '</small>' +
      '</button>';
    }).join('');
    box.querySelectorAll('.plan').forEach((b) => {
      b.addEventListener('click', () => {
        premiumPlan = b.dataset.plan;
        $('#premiumErr').textContent = '';
        paintPlans();
      });
    });
  }

  function openPremium() {
    if (!currentUser) { openAuth('register'); return; }
    premiumEl.hidden = false;
    $('#premiumErr').textContent = '';
    const cur = premiumOf();
    if (cur) premiumPlan = cur.plan;
    paintPlans();
  }
  function closePremium() { premiumEl.hidden = true; }
  const premBtn = $('#btnPremium');
  if (premBtn) premBtn.addEventListener('click', openPremium);
  const premClose = $('#premiumClose');
  if (premClose) premClose.addEventListener('click', closePremium);
  const premBack = $('#premiumBackdrop');
  if (premBack) premBack.addEventListener('click', closePremium);
  const premBuy = $('#premiumBuy');
  if (premBuy) premBuy.addEventListener('click', () => {
    const errBox = $('#premiumErr');
    const payBox = $('#payBox');
    const already = payBox && !payBox.hidden;
    if (!already) {
      // Erst die Kartenfelder zeigen, dann erst bezahlen.
      payBox.hidden = false;
      premBuy.textContent = 'Jetzt bezahlen (' + PREMIUM_PLANS[premiumPlan].price + ' €)';
      $('#payNote').textContent = PAY_API
        ? 'Sicher bezahlen – die Karte wird auf dem Server geprüft.'
        : 'Demo-Modus: Es wird kein Geld belastet, nur der Zugang auf diesem Gerät vermerkt.';
      errBox.textContent = '';
      const c = $('#payCard');
      if (c) c.focus();
      return;
    }
    errBox.textContent = 'Bitte warten …';
    premBuy.disabled = true;
    payWithCard(premiumPlan).then((e) => {
      premBuy.disabled = false;
      if (e) { errBox.textContent = e; return; }
      errBox.textContent = '';
      payBox.hidden = true;
      premBuy.textContent = 'Jetzt mit Karte bezahlen';
      closePremium();
      refreshUserUI();
      refreshOpenPopup();
      render();
    });
  });

  // Kartennummer hübsch gruppieren, Ablaufdatum mit Schrägstrich
  (function cardInputs() {
    const f = payCardFields();
    if (!f.card) return;
    f.card.addEventListener('input', () => {
      const d = digitsOnly(f.card.value).slice(0, 19);
      f.card.value = d.replace(/(.{4})/g, '$1 ').trim();
    });
    f.exp.addEventListener('input', () => {
      const d = digitsOnly(f.exp.value).slice(0, 4);
      f.exp.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
    });
    f.cvc.addEventListener('input', () => { f.cvc.value = digitsOnly(f.cvc.value).slice(0, 4); });
    f.zip.addEventListener('input', () => { f.zip.value = digitsOnly(f.zip.value).slice(0, 10); });
  })();

  // ================================================================== Profil-Overlay
  const profileEl = $('#profile');
  function openProfile(name) {
    const key = normName(name || '');
    const u = users[key];
    if (!u) return;
    const display = u.display || key;
    $('#profileAvatar').textContent = display.charAt(0).toUpperCase();
    $('#profileName').textContent = display;
    const prem = premiumOf(key);
    $('#profileMeta').textContent = prem ? '★ Premium' : 'Mitglied';
    let since = '';
    try { since = new Date(u.at).toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }); } catch (e) {}
    const places = read(PLACES_KEY + '.' + key, []);
    const cm = comments.filter((c) => c.user === key).length;
    const age = u.born ? ageFrom(u.born) : '';
    $('#profileFacts').innerHTML =
      '<dt>Dabei seit</dt><dd>' + esc(since) + '</dd>' +
      '<dt>Alter</dt><dd>' + (age ? esc(age) : '<span class="link-btn" data-age-add="1">Alter angeben</span>') + '</dd>' +
      '<dt>Eigene Orte</dt><dd>' + places.length + '</dd>' +
      '<dt>Kommentare</dt><dd>' + cm + '</dd>';
    profileEl.hidden = false;
  }
  function closeProfile() { profileEl.hidden = true; }
  const profClose = $('#profileClose');
  if (profClose) profClose.addEventListener('click', closeProfile);
  const profBack = $('#profileBackdrop');
  if (profBack) profBack.addEventListener('click', closeProfile);
  const profFacts = $('#profileFacts');
  if (profFacts) profFacts.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-age-add]');
    if (!t || !currentUser) return;
    const y = prompt('In welchem Jahr bist du geboren? (z. B. 1996)');
    if (!y) return;
    const n = parseInt(y, 10);
    if (!(n > 1900 && n <= new Date().getFullYear())) { alert('Bitte ein gültiges Geburtsjahr eingeben.'); return; }
    users[currentUser].born = String(n);
    write(USERS_KEY, users);
    openProfile(currentUser);
  });

  function ageFrom(born) {
    const b = new Date(born);
    if (isNaN(b.getTime())) return '';
    const now = new Date();
    let a = now.getFullYear() - b.getFullYear();
    const m = now.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < b.getDate())) a--;
    return a >= 0 && a < 130 ? String(a) + ' Jahre' : '';
  }

  // ================================================================== Menü <-> Karte
  const home = $('#home');
  const app = $('#app');

  function refreshUserUI() {
    const loggedIn = !!currentUser;
    const displayName = loggedIn ? (users[currentUser].display || currentUser) : '';
    $('#whoGuest').hidden = loggedIn;
    $('#whoUser').hidden = !loggedIn;
    $('#homeUser').textContent = displayName;
    $('#avatar').textContent = displayName ? displayName.charAt(0).toUpperCase() : '?';
    const sl = $('#sideLogin');
    if (sl) sl.hidden = loggedIn;
    $('#sideAvatar').textContent = displayName ? displayName.charAt(0).toUpperCase() : '?';
    $('#sideUser').textContent = loggedIn ? displayName : 'Nicht angemeldet';
    const prem = loggedIn ? premiumOf() : null;
    $('#sideUserSub').textContent = loggedIn
      ? (prem ? 'Premium · ' + premiumUntilText() : 'Deine Orte werden in deinem Konto gespeichert.')
      : 'Eigene Orte bleiben auf diesem Gerät.';
    const badge = $('#premiumBadge');
    if (badge) badge.hidden = !prem;
    const pb = $('#btnPremium');
    if (pb) {
      pb.hidden = false;
      pb.textContent = prem ? '★ Premium aktiv' : '★ Premium holen';
    }
  }

  function openMap() {
    home.hidden = true;
    app.hidden = false;
    document.body.classList.add('app-open');
    refreshUserUI();
    own = read(placesKey(), []);
    render();
    setTimeout(() => map.invalidateSize(), 60);
  }
  function openHome() {
    app.hidden = true;
    home.hidden = false;
    document.body.classList.remove('app-open');
    window.scrollTo({ top: 0 });
  }

  $('#btnOpenMap').addEventListener('click', openMap);
  $('#btnBack').addEventListener('click', (e) => { e.preventDefault(); openHome(); });

  // Eigenes Profil öffnen
  const sideUserEl = $('#sideUser');
  if (sideUserEl) sideUserEl.addEventListener('click', () => { if (currentUser) openProfile(currentUser); });
  const homeUserName = $('#homeUser');
  if (homeUserName) homeUserName.addEventListener('click', () => { if (currentUser) openProfile(currentUser); });

  // ================================================================== Anmelde-Overlay
  const auth = $('#auth');
  let lastFocus = null;

  function setTab(which) {
    const isLogin = which === 'login';
    $('#tabLogin').setAttribute('aria-selected', isLogin ? 'true' : 'false');
    $('#tabRegister').setAttribute('aria-selected', isLogin ? 'false' : 'true');
    $('#formLogin').hidden = !isLogin;
    $('#formRegister').hidden = isLogin;
    const fc = $('#formCode');
    if (fc) fc.hidden = true;
    $('#authTitle').textContent = isLogin ? 'Anmelden' : 'Konto erstellen';
    $('#loginErr').textContent = '';
    $('#regErr').textContent = '';
    const demo = $('#codeDemo');
    if (demo) { demo.hidden = true; demo.textContent = ''; }
    const f = isLogin ? $('#loginName') : $('#regEmail');
    if (f) f.focus();
  }
  function openAuth(tab) {
    lastFocus = document.activeElement;
    auth.hidden = false;
    setTab(tab || 'login');
  }
  function closeAuth() {
    auth.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  $('#lnkLogin').addEventListener('click', (e) => { e.preventDefault(); openAuth('login'); });
  $('#lnkRegister').addEventListener('click', (e) => { e.preventDefault(); openAuth('register'); });
  const lnkRegister2 = $('#lnkRegister2');
  if (lnkRegister2) lnkRegister2.addEventListener('click', (e) => { e.preventDefault(); openAuth('register'); });
  $('#authClose').addEventListener('click', closeAuth);
  $('#authBackdrop').addEventListener('click', closeAuth);
  $('#tabLogin').addEventListener('click', () => setTab('login'));
  $('#tabRegister').addEventListener('click', () => setTab('register'));
  $('#toRegister').addEventListener('click', () => setTab('register'));
  $('#toLogin').addEventListener('click', () => setTab('login'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !auth.hidden) closeAuth();
    else if (e.key === 'Escape' && !citiesEl.hidden) closeCities();
  });

  // Code-Schritt zeigen
  function showCodeStep(mail, code) {
    $('#formLogin').hidden = true;
    $('#formRegister').hidden = true;
    $('#formCode').hidden = false;
    $('#authTitle').textContent = 'Code eingeben';
    $('#codeMail').textContent = mail;
    $('#regCode').value = '';
    $('#codeErr').textContent = '';
    const demo = $('#codeDemo');
    if (demo) {
      if (code) { demo.hidden = false; demo.innerHTML = 'Demo-Code: <b>' + code + '</b>'; }
      else { demo.hidden = true; demo.textContent = ''; }
    }
    const ci = $('#regCode');
    if (ci) ci.focus();
  }

  function askCode(mail, mode, pass, pass2) {
    pendingMode = mode;
    const res = requestCode(mail, mode, pass, pass2);
    if (res.err) {
      (mode === 'login' ? $('#loginErr') : $('#regErr')).textContent = res.err;
      return;
    }
    $('#loginErr').textContent = '';
    $('#regErr').textContent = '';
    // Ohne Mail-Endpunkt: Code gleich anzeigen (Demo). Mit Endpunkt: schicken.
    showCodeStep(res.mail, MAIL_API ? null : res.code);
    sendCodeMail(res.mail, mode, res.code).then((r) => {
      if (!r.ok) {
        $('#codeErr').textContent = r.error || 'Die Mail konnte nicht verschickt werden.';
        // Fallback: Code doch anzeigen, damit man nicht stecken bleibt.
        const demo = $('#codeDemo');
        if (demo) { demo.hidden = false; demo.innerHTML = 'Ersatzweise: <b>' + res.code + '</b>'; }
      }
    });
  }

  $('#formLogin').addEventListener('submit', (e) => {
    e.preventDefault();
    askCode($('#loginName').value, 'login', $('#loginPass').value);
  });

  $('#formRegister').addEventListener('submit', (e) => {
    e.preventDefault();
    askCode($('#regEmail').value, 'register', $('#regPass').value, $('#regPass2').value);
  });

  $('#formCode').addEventListener('submit', (e) => {
    e.preventDefault();
    const err = verifyCode(pendingLogin && pendingLogin.mail, $('#regCode').value);
    if (err) { $('#codeErr').textContent = err; return; }
    $('#formCode').hidden = true;
    $('#formLogin').hidden = true;
    $('#formRegister').hidden = true;
    $('#formCode').reset();
    const demo = $('#codeDemo');
    if (demo) { demo.hidden = true; demo.textContent = ''; }
    closeAuth();
    refreshUserUI();
    if (!app.hidden) { own = read(placesKey(), []); render(); refreshOpenPopup(); }
  });

  $('#codeBack').addEventListener('click', () => {
    $('#formCode').hidden = true;
    $('#authTitle').textContent = pendingMode === 'login' ? 'Anmelden' : 'Konto erstellen';
    if (pendingMode === 'login') $('#formLogin').hidden = false;
    else $('#formRegister').hidden = false;
  });

  $('#btnLogout').addEventListener('click', () => {
    logout();
    refreshUserUI();
    if (!app.hidden) { own = []; render(); refreshOpenPopup(); }
  });

  // ================================================================== Start
  // Zahlen auf der Startseite
  (function stats() {
    const total = PLACES_LPC.length + PLACES_UH.length;
    const sp = $('#statPlaces');
    if (sp) sp.textContent = total.toLocaleString('de-DE');
    const sc = $('#statCities');
    if (sc) sc.textContent = PLACES.filter((p) => p.kind === 'city' || p.kind === 'town').length.toLocaleString('de-DE');
    const ss = $('#statSources');
    if (ss) ss.textContent = '2';
  })();

  refreshUserUI();
  render();
  renderCityLabels();
  window.addEventListener('resize', () => { if (!app.hidden) map.invalidateSize(); });
  setTimeout(() => map.invalidateSize(), 200);
})();
