// Bezahl-Endpunkt für Lost Places Premium (Cloudflare Worker, Stripe)
//
// Ablauf: Die App schickt {plan, amount, currency, card, exp, cvc, zip}.
// Der Worker legt über Stripe einen PaymentIntent an und schickt die
// Kartendaten (Zahlungsmethode) dorthin. Belastet wird das Konto, das beim
// Stripe-Account hinterlegt ist (Auszahlung dorthin, wo Stripe zahlt).
//
// Umgebungsvariablen (Cloudflare → Settings → Variables):
//   STRIPE_SECRET_KEY   sk_live_... (oder sk_test_... zum Testen)
//   ALLOWED_ORIGIN      https://jeremybiermann1-blip.github.io
//
// Nach dem Deploy die Worker-URL in index.html setzen:
//   <script>window.LP_PAY_API = 'https://<worker>.workers.dev/pay';</script>

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') {
      return json({ ok: false, error: 'Nur POST erlaubt.' }, 405, cors);
    }
    let body;
    try { body = await request.json(); } catch (e) {
      return json({ ok: false, error: 'Ungültige Anfrage.' }, 400, cors);
    }
    const plans = {
      first: { price: 2, days: 31 },
      month: { price: 5, days: 31 },
      year: { price: 30, days: 366 },
      forever: { price: 120, days: 0 }
    };
    const plan = plans[body.plan];
    if (!plan) return json({ ok: false, error: 'Unbekannter Tarif.' }, 400, cors);
    // Betrag nicht vom Client übernehmen, sondern aus dem Tarif rechnen.
    const amount = plan.price * 100;
    if (!env.STRIPE_SECRET_KEY) {
      return json({ ok: false, error: 'Zahlungsdienst nicht eingerichtet (STRIPE_SECRET_KEY fehlt).' }, 500, cors);
    }
    const form = new URLSearchParams();
    form.set('amount', String(amount));
    form.set('currency', 'eur');
    form.set('payment_method_types[]', 'card');
    form.set('description', 'Lost Places Premium – ' + body.plan);
    form.set('metadata[plan]', body.plan);
    form.set('metadata[user]', String(body.name || ''));

    const piRes = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.STRIPE_SECRET_KEY,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form
    });
    const pi = await piRes.json();
    if (!piRes.ok) {
      return json({ ok: false, error: (pi.error && pi.error.message) || 'Zahlung konnte nicht angelegt werden.' }, 502, cors);
    }
    // Kartendaten an Stripe schicken (PaymentIntent bestätigen).
    const pm = new URLSearchParams();
    pm.set('type', 'card');
    pm.set('card[number]', String(body.card || ''));
    pm.set('card[exp_month]', String(String(body.exp || '').slice(0, 2)));
    pm.set('card[exp_year]', String(String(body.exp || '').slice(2)));
    pm.set('card[cvc]', String(body.cvc || ''));
    pm.set('billing_details[address][postal_code]', String(body.zip || ''));
    const confirmRes = await fetch(
      'https://api.stripe.com/v1/payment_intents/' + pi.id + '/confirm', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + env.STRIPE_SECRET_KEY,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: pm
      });
    const conf = await confirmRes.json();
    if (!confirmRes.ok) {
      return json({ ok: false, error: (conf.error && conf.error.message) || 'Die Karte wurde abgelehnt.' }, 402, cors);
    }
    return json({
      ok: conf.status === 'succeeded',
      status: conf.status,
      id: conf.id,
      until: plan.days ? new Date(Date.now() + plan.days * 86400000).toISOString() : null
    }, 200, cors);
  }
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json' }, cors)
  });
}
