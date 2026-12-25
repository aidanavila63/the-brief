/*
 * Push notifications. Works with web-push 3 or 4: version 4 has named
 * exports only, so the default-import used before would break on upgrade
 * (Crumbs hit exactly this in its Round 85).
 */
import * as webpushModule from 'web-push';
import { DB, txt, notion, queryAll, checkAuth, engineSecretMatches, settingsMap, TZ } from './_lib.js';

const webpush = webpushModule.default && webpushModule.default.sendNotification
  ? webpushModule.default : webpushModule;
const SUBJECT = 'mailto:aidanavila63@gmail.com';

function safeParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

/*
 * Quiet hours from Settings. Any failure fails open — a broken check should
 * never be why a real notification is swallowed. Briefs and hiring alerts
 * ignore quiet hours: the morning trigger can fire up to ~15 minutes early,
 * which used to land inside 22:00–07:00 and drop the 7 am push.
 */
async function quietHoursActive() {
  try {
    const s = await settingsMap();
    const start = (s.quiet_hours_start || {}).value, end = (s.quiet_hours_end || {}).value;
    if (!start || !end) return false;
    const now = new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
    const mins = parseInt(now.slice(0, 2), 10) * 60 + parseInt(now.slice(3, 5), 10);
    const [sh, sm] = start.split(':').map(Number), [eh, em] = end.split(':').map(Number);
    if ([sh, sm, eh, em].some(n => Number.isNaN(n))) return false;
    const a = sh * 60 + sm, b = eh * 60 + em;
    if (a === b) return false;
    return a < b ? (mins >= a && mins < b) : (mins >= a || mins < b);
  } catch (e) { return false; }
}

async function rows(kind) {
  const all = await queryAll(DB.devices, { filter: { property: 'Kind', select: { equals: kind } } });
  return all.map(p => ({ id: p.id, data: safeParse(txt(p.properties.Data)) })).filter(r => r.data);
}

async function addRow(kind, name, data) {
  return notion('pages', 'POST', {
    parent: { database_id: DB.devices },
    properties: {
      Name: { title: [{ text: { content: String(name).slice(0, 90) } }] },
      Kind: { select: { name: kind } },
      Data: { rich_text: [{ text: { content: JSON.stringify(data).slice(0, 1900) } }] }
    }
  });
}

/*
 * The signing keys. VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY in Vercel's
 * environment win if set; otherwise the pair kept in the Devices table is
 * used (made once, so it survives redeploys). Moving them into env vars is
 * a one-time copy of the existing pair — new keys would cut off every phone
 * already subscribed.
 */
async function vapid() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  const found = await rows('vapid');
  if (found.length && found[0].data.publicKey) return found[0].data;
  const keys = webpush.generateVAPIDKeys();
  await addRow('vapid', 'signing keys', keys);
  return keys;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const action = (req.query || {}).action;
  // The engine sends with its own secret (r10 on), so changing the passcode
  // can't silence notifications again. ?k= still works for an older engine.
  const denied = action === 'send' && engineSecretMatches(req) ? null : checkAuth(req, { allowQueryKey: true });
  if (denied) return res.status(denied[0]).json({ error: denied[1] });

  try {
    if (action === 'key') {
      const keys = await vapid();
      return res.status(200).json({ publicKey: keys.publicKey });
    }

    if (action === 'subscribe') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
      const sub = (req.body || {}).subscription;
      if (!sub || !sub.endpoint || !/^https:\/\//.test(sub.endpoint)) return res.status(400).json({ error: 'no subscription' });
      const existing = await rows('device');
      const already = existing.find(r => r.data.endpoint === sub.endpoint);
      if (!already) await addRow('device', 'phone ' + new Date().toISOString().slice(0, 10), sub);
      return res.status(200).json({ ok: true, devices: existing.length + (already ? 0 : 1) });
    }

    if (action === 'send') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
      const body = req.body || {};
      const urgent = body.kind === 'brief' || body.kind === 'hiring' || body.kind === 'test';
      if (!urgent && await quietHoursActive()) {
        return res.status(200).json({ sent: 0, dropped: 0, skipped: 'quiet hours' });
      }
      const keys = await vapid();
      webpush.setVapidDetails(SUBJECT, keys.publicKey, keys.privateKey);
      const devices = await rows('device');
      const url = String(body.url || '/');
      const payload = JSON.stringify({
        title: String(body.title || 'The Brief').slice(0, 120),
        body: String(body.body || '').slice(0, 400),
        url: url.startsWith('/') ? url : '/',
        tag: String(body.tag || '').slice(0, 64),
        badge: Number(body.badge) || 0
      });
      let sent = 0, dropped = 0;
      const errors = [];
      for (const d of devices) {
        try {
          await webpush.sendNotification(d.data, payload, { TTL: 6 * 60 * 60 });
          sent++;
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) {
            await notion('pages/' + d.id, 'PATCH', { archived: true });
            dropped++;
          } else {
            errors.push(e.statusCode || String(e.message || e).slice(0, 80));
            console.error('push failed', e.statusCode, e.body);
          }
        }
      }
      return res.status(200).json({ sent, dropped, devices: devices.length, errors });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String(e.message || e) });
  }
}
