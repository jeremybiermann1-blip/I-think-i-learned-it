/* Lost Places – Menü, Karte mit Satellit + eigene Orte, Anmeldung
 * Karte: Leaflet 1.9.4 (MIT) · Luftbild: Esri World Imagery · Straßen: OpenStreetMap (ODbL)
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
  // ⚠ Kein echtes Passwort-Hashing: nur zum Ausprobieren. Auf einem Server:
  //   POST /api/register {name, password}, POST /api/login {name, password} -> Session-Cookie/JWT.
  function hashPass(str) {
    // FNV-1a, 32 Bit – nur zur Demo, nicht sicher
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

  function login(name, pass) {
    const key = normName(name);
    const u = users[key];
    if (!u) return 'Kein Konto mit diesem Namen auf diesem Gerät.';
    if (u.pass !== hashPass(pass)) return 'Passwort stimmt nicht.';
    currentUser = key;
    write(SESSION_KEY, { name: key });
    own = read(placesKey(), []);
    return '';
  }
  function register(name, pass, pass2) {
    const key = normName(name);
    if (key.length < 2) return 'Bitte gib einen Namen mit mindestens 2 Zeichen ein.';
    if (users[key]) return 'Dieser Name ist schon vergeben.';
    if (pass.length < 6) return 'Das Passwort braucht mindestens 6 Zeichen.';
    if (pass !== pass2) return 'Die Passwörter sind nicht gleich.';
    users[key] = { pass: hashPass(pass), at: new Date().toISOString() };
    write(USERS_KEY, users);
    currentUser = key;
    write(SESSION_KEY, { name: key });
    own = read(placesKey(), []);
    return '';
  }
  function logout() {
    currentUser = null;
    localStorage.removeItem(SESSION_KEY);
    own = [];
  }

  // ---------- Kommentare (localStorage; auf einem Server: Tabelle comments) ----------
  // Ein Kommentar hängt an einem Ort: { id, place, user, name, text, at }
  //   place = Schlüssel des Ortes (eigener Ort: seine id, Demo-Ort: 'd' + Name)
  const COMMENTS_KEY = 'lostplaces.comments.v1';
  let comments = read(COMMENTS_KEY, []);
  if (!Array.isArray(comments)) comments = [];
  const saveComments = () => { write(COMMENTS_KEY, comments); };

  // Einheitlicher Schlüssel für jeden Ort (eigener Ort oder Demo-Ort)
  function placeKey(p, mine) {
    return mine ? 'own:' + p.id : 'demo:' + p.name;
  }
  function commentsFor(p, mine) {
    const k = placeKey(p, mine);
    return comments.filter((c) => c.place === k).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  }
  function addComment(p, mine, text) {
    const k = placeKey(p, mine);
    comments.push({
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      place: k,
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
    // nur der Verfasser (oder angemeldet) darf löschen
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

  // ================================================================== Daten
  const CATS = {
    ruine:    { label: 'Ruine',     color: '#e07a3f' },
    bunker:   { label: 'Bunker',    color: '#8e7cc3' },
    industrie:{ label: 'Industrie', color: '#5a9bd4' },
    verkehr:  { label: 'Verkehr',   color: '#c9a227' },
    gelände:  { label: 'Gelände',   color: '#6aa84f' },
    sonstiges:{ label: 'Sonstiges', color: '#9aa0a6' }
  };
  const catOf = (k) => CATS[k] || CATS.sonstiges;

  // Echte Orte aus OpenStreetMap (Overpass-Abfrage, Dez. 2026) – nur Beispiele zum Ausprobieren.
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
  // Daten: places-data.js (aus OpenStreetMap, ~20.000 Einträge). Jeder Eintrag:
  //   { name, lat, lon, kind: 'city'|'town'|'village', land?: 'BY', city?: 'Gemeinde' }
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
  // Wie weit ein Ort „fängt“: eine Stadt 25 km, eine Gemeinde 8 km, ein Dorf 2 km.
  const CAPTURE_KM = { city: 25, town: 8, village: 2 };

  // Bundesland aus Koordinaten (grobe Kästen) – für gleichnamige Orte, z. B. „Neustadt (SH)“ und „Neustadt (HE)“
  const LAENDER = [
    ['HB', 53.45, 8.45, 53.65, 8.75], ['HB', 52.95, 8.4, 53.25, 9.0],   // Bremen + Bremerhaven
    ['HH', 53.4, 9.7, 53.75, 10.35], ['BE', 52.3, 13.0, 52.7, 13.8],
    ['SH', 53.3, 8.0, 55.1, 11.3], ['NI', 51.6, 6.5, 53.9, 11.6], ['MV', 53.1, 10.5, 54.7, 14.4],
    ['BB', 51.3, 11.2, 53.6, 14.8], ['ST', 50.9, 10.5, 53.0, 12.6], ['SN', 50.1, 11.8, 51.7, 15.1],
    ['TH', 50.2, 9.8, 51.7, 12.6], ['HE', 49.4, 7.7, 51.7, 10.3], ['NW', 50.3, 5.8, 52.6, 9.5],
    ['RP', 49.0, 6.0, 50.95, 8.6], ['SL', 49.1, 6.3, 49.7, 7.5], ['BW', 47.5, 7.4, 49.8, 10.5],
    ['BY', 47.2, 8.9, 50.6, 13.9]
  ];
  function landOf(lat, lon) {
    for (let i = 0; i < LAENDER.length; i++) {
      const [code, s, w, n, e] = LAENDER[i];
      if (lat >= s && lat <= n && lon >= w && lon <= e) return code;
    }
    return '';
  }
  // Bundesland aus den Koordinaten – zuverlässiger als einzelne OSM-Felder (z. B. Bremerhaven)
  PLACES.forEach((p, i) => { p.idx = i; const l = landOf(p.lat, p.lon); if (l) p.land = l; });
  // Anzeigename: ohne Doppelbezeichnung („Cottbus - Chóśebuz“ -> „Cottbus“), Zusatz nur bei
  // gleichen Namen („Neustadt (SH)“)
  PLACES.forEach((p) => {
    p.display = p.name.replace(/\s+[-–]\s+.*$/, '');
    p.label = p.name + (p.land ? ' (' + p.land + ')' : '');
  });

  function distKm(lat1, lon1, lat2, lon2) {
    const R = 6371, toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  // Alle Orte gleichen Namens (Groß/Klein egal)
  function placesNamed(name) {
    const k = name.trim().toLowerCase();
    return PLACES.filter((p) => p.name.toLowerCase() === k);
  }

  // Ein Lost Place gehört zur Gemeinde/Stadt, die ihn umgibt:
  //   Stadt/Gemeinde fangen ihren ganzen Umkreis, ein Dorf nur, was mitten im Dorf liegt (<1 km).
  function cityOf(p) {
    if (p.city) return p.city;
    let best = null, bestScore = Infinity, bestKind = 9;
    for (let i = 0; i < PLACES.length; i++) {
      const c = PLACES[i];
      const limit = CAPTURE_KM[c.kind] || 2;
      const d = distKm(p.lat, p.lon, c.lat, c.lon);
      if (d > limit) continue;
      const score = c.kind === 'village' ? (d < 1 ? d : d + 100) : d / limit;
      const rank = KIND_RANK[c.kind] === undefined ? 9 : KIND_RANK[c.kind];
      if (score < bestScore - 0.001 || (Math.abs(score - bestScore) <= 0.001 && rank < bestKind)) {
        bestScore = score; best = c; bestKind = rank;
      }
    }
    return best ? best.name : 'Ohne Ort';
  }

  // Suchindex: Name + Land klein geschrieben (damit „neustadt sh“ auch „Neustadt (SH)“ findet)
  PLACES.forEach((p) => { p.search = (p.name + ' ' + (p.land || '')).toLowerCase(); });

  // Suche für die Orts-Auswahl: liefert alle Treffer, nach Relevanz sortiert.
  // Gleiche Namen im selben Bundesland werden nur einmal gezeigt (z. B. „Steinbach (BW)“) –
  // die weiteren liegen meist nur ein paar Kilometer entfernt.
  function searchPlaces(q) {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const parts = needle.split(/\s+/);
    const hits = [];
    const seen = Object.create(null);
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      let ok = true;
      for (let j = 0; j < parts.length; j++) if (p.search.indexOf(parts[j]) === -1) { ok = false; break; }
      if (!ok) continue;
      const key = p.name.toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;
      const n = p.name.toLowerCase();
      // volle Treffer (Name beginnt mit der Eingabe) zuerst, Wortanfänge danach, Treffer mitten im Wort zuletzt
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

  // Übersicht „ganze Karte“ (Mitte Deutschlands)
  const NATIONWIDE = { name: 'Ganz Deutschland', lat: 51.163, lon: 10.447, zoom: 6 };

  // ================================================================== Karte
  const map = L.map('map', {
    center: [NATIONWIDE.lat, NATIONWIDE.lon],
    zoom: NATIONWIDE.zoom,
    zoomControl: false,
    attributionControl: true,
    maxZoom: 20
  });
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  // Satellit: Esri World Imagery – liefert bis Zoom 19/20 echte Detailbilder
  const satLayer = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 20, maxNativeZoom: 19, attribution: 'Luftbild © Esri, Maxar, Earthstar Geographics' }
  );
  // Straßen: OpenStreetMap
  const streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap-Mitwirkende (ODbL)'
  });

  streetLayer.addTo(map);
  let baseKind = 'street';

  function setBase(kind) {
    baseKind = kind;
    if (kind === 'sat') { map.removeLayer(streetLayer); satLayer.addTo(map); }
    else { map.removeLayer(satLayer); streetLayer.addTo(map); }
    $$('[data-base]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.base === kind ? 'true' : 'false'));
  }

  // ================================================================== Marker
  const layer = L.layerGroup().addTo(map);
  const cityLabels = L.layerGroup().addTo(map);
  let showDemo = true;
  let showMine = true;
  let filter = 'alle';
  let activeCity = NATIONWIDE.name;

  // Ortsnamen auf der Karte – dieselben Namen wie bei OpenStreetMap, nach Zoomstufe gestaffelt:
  //   z 6-7: nur Städte · z 8-9: Städte + Gemeinden · z 10-11: zusätzlich Dörfer
  // Bis Zoom 11 stehen nur die Großstädte (kind 'city') auf der Karte, ab Zoom 12 kommen
  // die Kleinstädte/Gemeinden (kind 'town') dazu, ab Zoom 14 die Dörfer (kind 'village').
  // Beschriftung der Karte:
  //   bis Zoom 11  -> nur Großstädte (kind 'city')
  //   ab Zoom 12   -> zusätzlich Kleinstädte/Gemeinden (kind 'town')
  //   ab Zoom 15   -> zusätzlich Dörfer (kind 'village')
  // (Die Namen der Basiskarte – OpenStreetMap – stehen unabhängig davon darunter.)
  const LABEL_RULES = [
    { maxZoom: 6,  kinds: ['city'],              max: 60,   big: ['city'] },
    { maxZoom: 9,  kinds: ['city'],              max: 120,  big: ['city'] },
    { maxZoom: 11, kinds: ['city'],              max: 300,  big: ['city'] },
    { maxZoom: 14, kinds: ['city', 'town'],      max: 600,  big: ['city', 'town'] },
    { maxZoom: 16, kinds: ['city', 'town', 'village'], max: 900, big: ['city', 'town'] },
    { maxZoom: 99, kinds: ['city', 'town', 'village'], max: 1200, big: ['city'] }
  ];
  function labelRule(z) {
    for (let i = 0; i < LABEL_RULES.length; i++) if (z <= LABEL_RULES[i].maxZoom) return LABEL_RULES[i];
    return LABEL_RULES[LABEL_RULES.length - 1];
  }

  function renderCityLabels() {
    cityLabels.clearLayers();
    const z = map.getZoom();
    const rule = labelRule(z);
    const bounds = map.getBounds().pad(0.25);
    const size = map.getSize();
    const pts = [];
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      if (rule.kinds.indexOf(p.kind) === -1) continue;
      if (!bounds.contains([p.lat, p.lon])) continue;
      const pt = map.latLngToContainerPoint([p.lat, p.lon]);
      if (pt.x < -60 || pt.y < -30 || pt.x > size.x + 60 || pt.y > size.y + 30) continue;
      pts.push({ p: p, pt: pt, nm: p.display || p.name, w: (p.display || p.name).length * (p.kind === 'city' ? 7.4 : 6.4) + 8, h: p.kind === 'city' ? 14 : 12 });
    }
    // größere Orte zuerst -> sie bekommen den Platz, Dörfer weichen aus
    pts.sort((a, b) => KIND_RANK[a.p.kind] - KIND_RANK[b.p.kind] || a.nm.length - b.nm.length);

    const taken = [];
    const shownNames = [];
    const overlaps = (r) => {
      for (let i = 0; i < taken.length; i++) {
        const t = taken[i];
        if (r.x < t.x + t.w && r.x + r.w > t.x && r.y < t.y + t.h && r.y + r.h > t.y) return true;
      }
      return false;
    };
    // „Berlin“ und „Bernau bei Berlin“ sollen nicht beide auf der Karte stehen,
    // ebenso wenig zweimal derselbe Name
    const nameConflict = (n) => {
      const ln = n.toLowerCase();
      for (let i = 0; i < shownNames.length; i++) {
        const o = shownNames[i];
        if (o === ln || o.indexOf(ln) !== -1 || ln.indexOf(o) !== -1) return true;
      }
      return false;
    };

    let placed = 0;
    for (let i = 0; i < pts.length && placed < rule.max; i++) {
      const it = pts[i];
      const rect = { x: it.pt.x - it.w / 2, y: it.pt.y - it.h / 2, w: it.w, h: it.h };
      if (overlaps(rect) || nameConflict(it.nm)) continue;
      taken.push(rect);
      shownNames.push(it.nm.toLowerCase());
      placed++;
      const big = rule.big.indexOf(it.p.kind) !== -1;
      L.marker([it.p.lat, it.p.lon], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'city-label' + (big ? '' : ' small'),
          html: esc(it.nm),
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        })
      }).addTo(cityLabels);
    }
  }
  map.on('zoomend moveend', renderCityLabels);

  function pin(color) {
    return L.divIcon({
      className: 'pin',
      html: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z" fill="' + color + '" stroke="#111" stroke-width="1.4"/><circle cx="12" cy="9" r="2.6" fill="#111" opacity=".55"/></svg>',
      iconSize: [26, 26],
      iconAnchor: [13, 25],
      popupAnchor: [0, -22]
    });
  }

  function popupHtml(p, mine) {
    const c = catOf(p.cat);
    const mapsUrl = 'https://www.openstreetmap.org/?mlat=' + p.lat + '&mlon=' + p.lon + '#map=19/' + p.lat + '/' + p.lon;
    const key = placeKey(p, mine);
    const list = commentsFor(p, mine);
    const loggedIn = !!currentUser;
    const items = list.length
      ? list.map((cm) =>
          '<li class="cm' + (loggedIn && cm.user === currentUser ? ' mine' : '') + '">' +
            '<span class="cm-head"><b>' + esc(cm.name) + '</b><span>' + esc(fmtDate(cm.at)) + '</span></span>' +
            '<p class="cm-text">' + esc(cm.text) + '</p>' +
            (loggedIn && cm.user === currentUser
              ? '<button type="button" class="link-danger cm-del" data-cdel="' + esc(cm.id) + '">löschen</button>'
              : '') +
          '</li>'
        ).join('')
      : '<li class="cm-empty">Noch keine Kommentare.</li>';

    return (
      '<div class="pp" data-key="' + esc(key) + '">' +
        '<div class="pp-tag" style="--c:' + c.color + '">' + esc(c.label) + (mine ? ' · eigener Ort' : '') + '</div>' +
        '<strong class="pp-name">' + esc(p.name) + '</strong>' +
        (p.note ? '<p class="pp-note">' + esc(p.note) + '</p>' : '') +
        '<div class="pp-coords">' + Number(p.lat).toFixed(5) + ', ' + Number(p.lon).toFixed(5) + '</div>' +
        '<div class="pp-actions">' +
          '<a href="' + mapsUrl + '" target="_blank" rel="noopener">In OSM öffnen</a>' +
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

  function render() {
    layer.clearLayers();
    const items = [];
    if (showDemo) DEMO.forEach((p) => items.push({ p: p, mine: false }));
    if (showMine) own.forEach((p) => items.push({ p: p, mine: true }));

    // Nach Stadt filtern (nur die aktive Stadt, außer „Ganz Deutschland“)
    const inCity = (x) => activeCity === NATIONWIDE.name || cityOf(x.p) === activeCity;
    const visible = items.filter((x) => inCity(x) && (filter === 'alle' || x.p.cat === filter));

    visible.forEach((x) => {
      const m = L.marker([x.p.lat, x.p.lon], { icon: pin(catOf(x.p.cat).color), title: x.p.name });
      m.bindPopup(popupHtml(x.p, x.mine));
      m.addTo(layer);
    });

    const list = $('#list');
    if (!visible.length) {
      const here = activeCity !== NATIONWIDE.name;
      list.innerHTML = '<li class="empty">' +
        (here ? 'Noch keine Orte in ' + esc(activeCity) + '.' : 'Noch keine Orte. Tippe auf „Ort hinzufügen“ und dann auf die Karte.') +
        (here ? ' <button type="button" class="link-btn" id="showAllBtn">Alle Orte anzeigen</button>' : '') +
      '</li>';
      const allBtn = $('#showAllBtn');
      if (allBtn) allBtn.addEventListener('click', () => goToCity('all'));
    } else {
      // Liste nach Stadt gruppieren
      const groups = new Map();
      visible.forEach((x) => {
        const k = cityOf(x.p);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(x);
      });
      const sorted = Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0], 'de'));
      list.innerHTML = sorted.map(([city, arr]) => {
        // gleiche Stadtnamen (z. B. Neustadt in SH und HE) mit Bundesland-Kürzel zeigen
        const same = placesNamed(city);
        const tag = same.length > 1 ? ' (' + (arr[0].p.land || landOf(arr[0].p.lat, arr[0].p.lon)) + ')' : '';
        return '<li class="group"><span class="group-name">' + esc(city + tag) + '</span><span class="group-count">' + arr.length + '</span></li>' +
        arr.map((x) =>
          '<li><button type="button" class="row" data-lat="' + x.p.lat + '" data-lon="' + x.p.lon + '">' +
            '<span class="dot" style="background:' + catOf(x.p.cat).color + '"></span>' +
            '<span class="row-txt"><b>' + esc(x.p.name) + '</b><small>' + esc(catOf(x.p.cat).label) + (x.mine ? ' · dein Ort' : '') + '</small></span>' +
          '</button></li>'
        ).join('');
      }).join('');
    }
    $('#count').textContent = visible.length + ' Orte';
    $('#cityLabel').textContent = activeCity;
  }

  $('#list').addEventListener('click', (e) => {
    const b = e.target.closest('button.row');
    if (!b) return;
    const lat = +b.dataset.lat, lon = +b.dataset.lon;
    map.flyTo([lat, lon], 17, { duration: 0.6 });
    layer.eachLayer((m) => {
      if (m.getLatLng().lat === lat && m.getLatLng().lng === lon) setTimeout(() => m.openPopup(), 650);
    });
  });

  map.on('popupopen', (e) => {
    const el = e.popup.getElement();
    if (!el) return;

    // --- Kommentare: senden, löschen, „anmelden“ ---
    const form = el.querySelector('form.cm-form');
    if (form) {
      const input = form.querySelector('textarea.cm-input');
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const text = (input.value || '').trim();
        if (!text) { input.focus(); return; }
        const key = form.dataset.cform;
        const ownPlace = own.find((x) => placeKey(x, true) === key);
        const demoPlace = DEMO.find((x) => placeKey(x, false) === key);
        const place = ownPlace || demoPlace;
        if (!place) return;
        addComment(place, !!ownPlace, text);
        e.popup.setContent(popupHtml(place, !!ownPlace));
        e.popup.update();
      });
    }
    el.querySelectorAll('[data-cdel]').forEach((b) => {
      b.addEventListener('click', () => {
        if (!confirm('Kommentar löschen?')) return;
        if (!removeComment(b.dataset.cdel)) return;
        const keyEl = el.querySelector('.pp');
        const key = keyEl && keyEl.dataset.key;
        if (!key) return;
        const ownPlace = own.find((x) => placeKey(x, true) === key);
        const demoPlace = DEMO.find((x) => placeKey(x, false) === key);
        const place = ownPlace || demoPlace;
        if (!place) return;
        e.popup.setContent(popupHtml(place, !!ownPlace));
        e.popup.update();
      });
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

  // ================================================================== Neuen Ort setzen
  const form = $('#add');
  const hint = $('#addHint');
  const formError = $('#formError');
  let placing = false;

  function showMap() {
    if (window.matchMedia('(max-width: 760px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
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
    map.flyTo([lat, lon], 17, { duration: 0.6 });
    layer.eachLayer((m) => {
      if (m.getLatLng().lat === lat && m.getLatLng().lng === lon) setTimeout(() => m.openPopup(), 650);
    });
  });

  // ================================================================== Orts-Auswahl
  const citiesEl = $('#cities');
  let cityFilter = '';

  function cityCounts() {
    const counts = {};
    const items = [];
    if (showDemo) DEMO.forEach((p) => items.push(p));
    if (showMine) own.forEach((p) => items.push(p));
    items.forEach((p) => { const c = cityOf(p); counts[c] = (counts[c] || 0) + 1; });
    return counts;
  }

  // Liste im Overlay: bei leerer Suche die Städte, sonst alle Treffer – gleiche Namen mit (Land)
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
          '<span class="city-count">' + total + (total === 1 ? ' Ort' : ' Orte') + '</span>' +
        '</button></li>') +
      rows.map((c) => {
        const n = counts[c.name] || 0;
        return '<li><button type="button" class="city-btn" data-idx="' + c.idx + '">' +
          '<span><b>' + esc(c.label) + '</b><small>' + esc(KIND_LABEL[c.kind] || 'Ort') + '</small></span>' +
          '<span class="city-count">' + n + (n === 1 ? ' Ort' : ' Orte') + '</span>' +
        '</button></li>';
      }).join('');
  }

  function goToCity(idx) {
    if (idx === 'all') {
      activeCity = NATIONWIDE.name;
      render();
      map.flyTo([NATIONWIDE.lat, NATIONWIDE.lon], NATIONWIDE.zoom, { duration: 0.7 });
      closeCities();
      return;
    }
    // Die angeklickte Zeile zählt – auch wenn der Name mehrfach vorkommt
    const p = PLACES[+idx];
    if (!p) { closeCities(); return; }
    activeCity = p.name;
    render();
    const zoom = p.kind === 'city' ? 12 : p.kind === 'town' ? 13 : 14;
    map.flyTo([p.lat, p.lon], zoom, { duration: 0.7 });
    closeCities();
  }

  function openCities() {
    cityFilter = '';
    $('#citySearch').value = '';
    renderCityList();
    citiesEl.hidden = false;
    $('#citySearch').focus();
  }
  function closeCities() { citiesEl.hidden = true; }

  $('#btnCity').addEventListener('click', openCities);
  // Anmelden direkt aus der Karte (Seitenleiste)
  const sideLogin = $('#sideLogin');
  if (sideLogin) sideLogin.addEventListener('click', () => openAuth('login'));
  $('#citiesClose').addEventListener('click', closeCities);
  $('#citySearch').addEventListener('input', (e) => { cityFilter = e.target.value; renderCityList(); });
  $('#cityList').addEventListener('click', (e) => {
    const b = e.target.closest('button.city-btn');
    if (b) goToCity(b.dataset.idx);
  });

  // ================================================================== Steuerung
  $$('[data-base]').forEach((b) => b.addEventListener('click', () => setBase(b.dataset.base)));
  setBase('street');
  $('#f-all').addEventListener('change', (e) => { filter = e.target.value; render(); });
  $('#chk-demo').addEventListener('change', (e) => { showDemo = e.target.checked; render(); });
  $('#chk-mine').addEventListener('change', (e) => { showMine = e.target.checked; render(); });

  $('#btnExport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(own, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'meine-lostplaces.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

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
    $('#sideUser').textContent = loggedIn
      ? 'Angemeldet als ' + displayName + ' · deine Orte werden in deinem Konto gespeichert.'
      : 'Nicht angemeldet · eigene Orte werden nur auf diesem Gerät gespeichert.';
  }

  function openMap() {
    home.hidden = true;
    app.hidden = false;
    refreshUserUI();
    own = read(placesKey(), []);
    render();
    setTimeout(() => map.invalidateSize(), 60);
  }
  function openHome() {
    app.hidden = true;
    home.hidden = false;
    window.scrollTo({ top: 0 });
  }

  $('#btnOpenMap').addEventListener('click', openMap);
  $('#btnBack').addEventListener('click', openHome);

  // ================================================================== Anmelde-Overlay
  const auth = $('#auth');
  let lastFocus = null;

  function setTab(which) {
    const isLogin = which === 'login';
    $('#tabLogin').setAttribute('aria-selected', isLogin ? 'true' : 'false');
    $('#tabRegister').setAttribute('aria-selected', isLogin ? 'false' : 'true');
    $('#formLogin').hidden = !isLogin;
    $('#formRegister').hidden = isLogin;
    $('#authTitle').textContent = isLogin ? 'Anmelden' : 'Konto erstellen';
    $('#loginErr').textContent = '';
    $('#regErr').textContent = '';
    (isLogin ? $('#loginName') : $('#regName')).focus();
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

  // Popup nach Anmeldung/Abmeldung neu aufbauen, damit das Kommentarfeld sofort erscheint
  function refreshOpenPopup() {
    const open = map._popup;
    if (!open || typeof open.setContent !== 'function') return;
    const el = open.getElement && open.getElement();
    const keyEl = el && el.querySelector('.pp');
    const key = keyEl && keyEl.dataset.key;
    if (!key) return;
    const ownPlace = own.find((x) => placeKey(x, true) === key);
    const demoPlace = DEMO.find((x) => placeKey(x, false) === key);
    const place = ownPlace || demoPlace;
    if (!place) return;
    open.setContent(popupHtml(place, !!ownPlace));
    open.update();
  }

  $('#formLogin').addEventListener('submit', (e) => {
    e.preventDefault();
    const err = login($('#loginName').value, $('#loginPass').value);
    if (err) { $('#loginErr').textContent = err; return; }
    $('#formLogin').reset();
    closeAuth();
    refreshUserUI();
    if (!app.hidden) { own = read(placesKey(), []); render(); refreshOpenPopup(); }
  });

  $('#formRegister').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#regName').value;
    const err = register(name, $('#regPass').value, $('#regPass2').value);
    if (err) { $('#regErr').textContent = err; return; }
    users[currentUser].display = name.trim();
    write(USERS_KEY, users);
    $('#formRegister').reset();
    closeAuth();
    refreshUserUI();
    if (!app.hidden) { own = read(placesKey(), []); render(); refreshOpenPopup(); }
  });

  $('#btnLogout').addEventListener('click', () => {
    logout();
    refreshUserUI();
    if (!app.hidden) { own = []; render(); refreshOpenPopup(); }
  });

  // ================================================================== Start
  refreshUserUI();
  render();
  renderCityLabels();
  window.addEventListener('resize', () => { if (!app.hidden) map.invalidateSize(); });
  setTimeout(() => map.invalidateSize(), 200);
})();
