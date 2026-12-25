/*
 * Shared by every API route. Files in /api that start with "_" are not
 * routes on Vercel, so this is only ever imported.
 *
 * Sign-in: a request is let in with EITHER
 *   - the passcode in an `x-passcode` header (Shortcuts, the engine), or
 *   - the `brief_session` cookie the app gets from action "login".
 * The cookie is HttpOnly, so a script on the page can't read it, unlike the
 * old passcode kept in localStorage.
 */
import crypto from 'node:crypto';

export const DB = {
  tasks:     'e90568360c41485ca061af857a70d99b',
  habits:    '509ae70085b34dd59ed9f837ae81dfd5',
  log:       '65a7f29ecc53480eb8277fd935b755b0',
  briefs:    'fa3fdf50ea6948bc88acb69d4593fe37',
  certs:     '31d959751d9e446da35500e9b7e5c8a6',
  settings:  'ccce8886191f44b2b85f5a4ebe6b33a3',
  info:      '81dd4d3f7a9847a1bdddc6d0d5650f77',
  today:     'c82bdcc406554a0eb6e85c2b64e30817',
  ref:       '705df48ddb7a4b5d8b6a87f2c80ad86f',
  projects:  'c01697fbe5784814b1e5f59f75a0c951',
  attention: '357ea813ea2046959e0ab824ec564482',
  devices:   'fbb287c5aa9b4e2881245347c38dab3c'
};

export const TZ = 'America/Toronto';
export const bare = s => String(s || '').replace(/-/g, '');
export const txt = p => (p ? (p.title || p.rich_text || []).map(t => t.plain_text || '').join('') : '');
export const sel = p => ((p || {}).select || {}).name || '';
export const msel = p => ((p || {}).multi_select || []).map(o => o.name);
export const dat = p => ((p || {}).date || {}).start || '';

/* today's date in Toronto as YYYY-MM-DD, or n days from it */
export function torontoDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toLocaleDateString('en-CA', { timeZone: TZ });
}

/* one call to Notion; retries once on 429 / 5xx after a short wait */
export async function notion(path, method = 'GET', body, version) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch('https://api.notion.com/v1/' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + process.env.NOTION_TOKEN,
        'Notion-Version': version || '2022-06-28',
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      const wait = Math.min(Number(res.headers.get('retry-after') || 1), 3) * 1000;
      await new Promise(r => setTimeout(r, wait));
      continue;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('Notion ' + res.status + ': ' + (json.message || ''));
    return json;
  }
}

/* every row of a database query, following Notion's paging (max 1,000) */
export async function queryAll(dbId, body = {}) {
  const out = [];
  let cursor;
  for (let i = 0; i < 10; i++) {
    const r = await notion(`databases/${dbId}/query`, 'POST',
      Object.assign({}, body, { page_size: 100 }, cursor ? { start_cursor: cursor } : {}));
    out.push(...(r.results || []));
    if (!r.has_more) break;
    cursor = r.next_cursor;
  }
  return out;
}

/* is this page a row of one of these databases? guards every write by id */
export async function assertParent(pageId, allowed) {
  if (!/^[0-9a-f-]{32,36}$/i.test(String(pageId || ''))) throw new Error('bad id');
  const p = await notion('pages/' + pageId);
  const parent = bare((p.parent || {}).database_id);
  if (!allowed.map(k => bare(DB[k])).includes(parent)) throw new Error('that item is not part of The Brief');
  return p;
}

/* ---------- settings ---------- */

/* Settings change rarely; a warm function reuses them for a minute */
let SETTINGS_CACHE = null, SETTINGS_AT = 0;
export function forgetSettings() { SETTINGS_CACHE = null; }
export async function settingsMap() {
  if (SETTINGS_CACHE && Date.now() - SETTINGS_AT < 60 * 1000) return SETTINGS_CACHE;
  const fresh = await settingsMapUncached();
  SETTINGS_CACHE = fresh; SETTINGS_AT = Date.now();
  return fresh;
}
async function settingsMapUncached() {
  const rows = await queryAll(DB.settings);
  const out = {};
  rows.forEach(p => {
    out[txt(p.properties.Name)] = {
      id: p.id, value: txt(p.properties.Value), date: dat(p.properties['Date value']),
      number: (p.properties['Number value'] || {}).number
    };
  });
  return out;
}

export async function upsertSetting(name, { value, number } = {}) {
  SETTINGS_CACHE = null;
  const r = await notion(`databases/${DB.settings}/query`, 'POST', {
    filter: { property: 'Name', title: { equals: name } }, page_size: 1
  });
  const props = {};
  if (value !== undefined) props.Value = { rich_text: [{ text: { content: String(value).slice(0, 1900) } }] };
  if (number !== undefined) props['Number value'] = { number: Number(number) };
  if (r.results.length) return notion('pages/' + r.results[0].id, 'PATCH', { properties: props });
  props.Name = { title: [{ text: { content: name } }] };
  return notion('pages', 'POST', { parent: { database_id: DB.settings }, properties: props });
}

/* ---------- sign-in ---------- */

function passcode() { return String(process.env.APP_PASSCODE || '').trim(); }

export function sessionToken() {
  return crypto.createHmac('sha256', passcode()).update('brief-session-v1').digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function cookieOf(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : '';
}

/* failed attempts per address, kept in memory: a brake, not a vault */
const FAILS = new Map();
function ipOf(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
}
export function tooManyFails(req) {
  const now = Date.now(), ip = ipOf(req);
  const recent = (FAILS.get(ip) || []).filter(t => now - t < 15 * 60 * 1000);
  FAILS.set(ip, recent);
  return recent.length >= 8;
}
function noteFail(req) {
  const ip = ipOf(req);
  FAILS.set(ip, (FAILS.get(ip) || []).concat([Date.now()]));
}

/* a separate brake for the Sensitive password, so wrong guesses there can't lock you out of the app */
const BUCKETS = new Map();
export function guessGate(req, bucket, limit) {
  const key = bucket + ':' + ipOf(req), now = Date.now();
  const recent = (BUCKETS.get(key) || []).filter(t => now - t < 15 * 60 * 1000);
  BUCKETS.set(key, recent);
  return {
    blocked: recent.length >= limit,
    miss: () => BUCKETS.set(key, recent.concat([now]))
  };
}
export { safeEqual };

export function passcodeMatches(supplied) {
  return passcode().length >= 4 && safeEqual(String(supplied || '').trim(), passcode());
}

/* the engine proves itself with the secret it already shares with this server */
export function engineSecretMatches(req) {
  const want = String(process.env.ENGINE_SECRET || '').trim();
  const got = String((req.headers || {})['x-engine-secret'] || '').trim();
  return want.length >= 12 && safeEqual(got, want);
}

/*
 * Returns null when the request may go on, or [status, message] when not.
 * With no APP_PASSCODE set on the server, nothing is let in.
 */
export function checkAuth(req, { allowQueryKey = false } = {}) {
  if (!process.env.NOTION_TOKEN) return [500, 'NOTION_TOKEN is not set on the server'];
  if (passcode().length < 4) return [500, 'APP_PASSCODE is not set on the server'];
  if (tooManyFails(req)) return [429, 'too many wrong passcodes — wait 15 minutes'];
  const header = req.headers['x-passcode'];
  const key = allowQueryKey ? (req.query || {}).k : '';
  if (header || key) {
    if (passcodeMatches(header || key)) return null;
    noteFail(req);
    return [401, 'wrong passcode'];
  }
  if (safeEqual(cookieOf(req, 'brief_session'), sessionToken())) return null;
  return [401, 'sign in needed'];
}

export function sessionCookie(clear) {
  const base = 'brief_session=' + (clear ? '' : sessionToken()) + '; Path=/; HttpOnly; Secure; SameSite=Strict';
  return base + (clear ? '; Max-Age=0' : '; Max-Age=' + 60 * 60 * 24 * 60);
}

/* per-action brake for anything that costs money */
const SPEND = new Map();
export function spendLimited(key, perDay) {
  const day = torontoDate();
  const k = key + ':' + day;
  const n = (SPEND.get(k) || 0) + 1;
  SPEND.set(k, n);
  return n > perDay;
}
