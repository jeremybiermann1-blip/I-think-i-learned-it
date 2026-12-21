// E-Mail-Code-Endpunkt für Lost Places (Cloudflare Worker)
//
// Zweck: Statt den Code im Fenster anzuzeigen (Demo), verschickt dieser Worker
// ihn wirklich per E-Mail und prüft ihn beim Zurückschicken.
//
// Zwei Wege:
//   POST /request   { mail, mode, passHash, code }  → Code per Mail schicken
//   POST /verify    { mail, code }                  → Code prüfen
//
// Der Code selbst wird von der App erzeugt und mitgeschickt – er wird hier nur
// aufbewahrt (KV, 15 Minuten) und verglichen. So muss der Worker keinen
// Zufallsgenerator haben.
//
// Umgebungsvariablen (Cloudflare → Settings → Variables):
//   RESEND_API_KEY     re_...            (kostenlos bei resend.com)
//   MAIL_FROM          Lost Places <no-reply@deine-domain.de>
//   ALLOWED_ORIGIN     https://jeremybiermann1-blip.github.io
//   CODE_KV            KV-Namespace „codes“ (Binding, Art: KV namespace)
//
// In index.html eintragen:
//   <script>window.LP_MAIL_API = 'https://<worker>.workers.dev';</script>

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'Nur POST erlaubt.' }, 405, cors);

    const path = new URL(request.url).pathname.replace(/\/+$/, '');
    let body;
    try { body = await request.json(); } catch (e) {
      return json({ ok: false, error: 'Ungültige Anfrage.' }, 400, cors);
    }
    const mail = String(body.mail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(mail)) {
      return json({ ok: false, error: 'Bitte gib eine gültige E-Mail-Adresse ein.' }, 400, cors);
    }

    if (path === '/request' || path === '') {
      const code = String(body.code || '').replace(/\D+/g, '');
      if (code.length !== 6) return json({ ok: false, error: 'Code fehlt.' }, 400, cors);
      if (!env.CODE_KV) return json({ ok: false, error: 'Speicher für Codes fehlt (CODE_KV).' }, 500, cors);
      if (!env.RESEND_API_KEY) return json({ ok: false, error: 'Mailversand nicht eingerichtet (RESEND_API_KEY).' }, 500, cors);

      // Code 15 Minuten merken.
      await env.CODE_KV.put('code:' + mail, code, { expirationTtl: 900 });

      const mode = body.mode === 'login' ? 'login' : 'register';
      const text = mode === 'login'
        ? 'Dein Anmeldecode für Lost Places lautet: ' + code + '\n\nDer Code gilt 15 Minuten.'
        : 'Dein Bestätigungscode für Lost Places lautet: ' + code + '\n\nDer Code gilt 15 Minuten.';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + env.RESEND_API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: env.MAIL_FROM || 'Lost Places <no-reply@example.com>',
          to: [mail],
          subject: 'Dein Code für Lost Places: ' + code,
          text: text
        })
      });
      if (!res.ok) {
        let msg = 'Die Mail konnte nicht verschickt werden.';
        try { const j = await res.json(); if (j && j.message) msg = j.message; } catch (e) {}
        return json({ ok: false, error: msg }, 502, cors);
      }
      return json({ ok: true }, 200, cors);
    }

    if (path === '/verify') {
      if (!env.CODE_KV) return json({ ok: false, error: 'Speicher für Codes fehlt (CODE_KV).' }, 500, cors);
      const code = String(body.code || '').replace(/\D+/g, '');
      const stored = await env.CODE_KV.get('code:' + mail);
      if (!stored) return json({ ok: false, error: 'Der Code ist abgelaufen. Bitte einen neuen anfordern.' }, 400, cors);
      if (stored !== code) return json({ ok: false, error: 'Der Code stimmt nicht.' }, 400, cors);
      await env.CODE_KV.delete('code:' + mail);
      return json({ ok: true }, 200, cors);
    }

    return json({ ok: false, error: 'Unbekannter Pfad.' }, 404, cors);
  }
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json' }, cors)
  });
}
