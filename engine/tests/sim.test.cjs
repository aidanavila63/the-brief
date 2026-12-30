// node engine/tests/sim.test.cjs
// Runs the whole engine — morning and evening briefs, sorting, capture,
// the weekly review, email buttons, the backlog cleaner — against a fake
// Gmail, Calendar, Drive and Notion built from the 59 real inbox fixtures.
// Every Notion write is checked against the real column names, because
// Notion rejects a whole request when one property doesn't exist.
// The owner's address is read from the engine's own CFG, not written here.
const fs = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');
const FIX = require('./inbox-fixtures.cjs');

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) pass++; else { fail++; console.log('FAIL', n); } };

/* ---------- real Notion columns (fetched 8 Dec 2026) ---------- */
const SCHEMA = {
  e90568360c41485ca061af857a70d99b: ['Done at', 'Due', 'Link', 'MsgCount', 'Name', 'Parent task', 'Priority', 'Project', 'Project link', 'Repeat', 'Source', 'Status', 'Subtasks', 'ThreadId'],
  '357ea813ea2046959e0ab824ec564482': ['Cleared at', 'Deadline', 'From', 'Gist', 'MsgCount', 'Name', 'Snoozed until', 'Status', 'Thread', 'ThreadId', 'Tier', 'Why'],
  '65a7f29ecc53480eb8277fd935b755b0': ['Day', 'Habits done', 'Name', 'Note'],
  c82bdcc406554a0eb6e85c2b64e30817: ['Day', 'Headline', 'Mode', 'Name', 'Payload', 'Written at'],
  ccce8886191f44b2b85f5a4ebe6b33a3: ['About', 'Date value', 'Name', 'Number value', 'Value']
};
const SELECTS = {
  e90568360c41485ca061af857a70d99b: { Status: ['Open', 'Waiting', 'Blocked', 'Done', 'Needs review', 'Dismissed'], Source: ['Manual', 'Email', 'Slack', 'Shortcut'] },
  '357ea813ea2046959e0ab824ec564482': { Status: ['Open', 'Acknowledged', 'Replied', 'Expired'], Tier: ['Must know', 'Remember', 'Waiting on', 'Good to see'] }
};

/* ---------- fake Notion ---------- */
const pages = {};
let nextId = 1;
const bareId = s => String(s || '').replace(/-/g, '');
function pageOf(db, props) {
  const id = 'p' + (nextId++) + '-0000-0000-0000-000000000000';
  const p = { id, object: 'page', parent: { database_id: db }, created_time: new Date(Date.now() - 86400000).toISOString(),
    last_edited_time: new Date().toISOString(), properties: {}, url: 'https://notion.so/' + id };
  setProps(p, props || {});
  pages[id] = p;
  return p;
}
function toRead(v) {
  if (!v || typeof v !== 'object') return v;
  if (v.title) return { title: v.title.map(t => ({ plain_text: (t.text || {}).content || '' })) };
  if (v.rich_text) return { rich_text: v.rich_text.map(t => ({ plain_text: (t.text || {}).content || '' })) };
  return v;
}
function setProps(p, props) {
  const db = bareId(p.parent.database_id);
  Object.keys(props).forEach(k => {
    if (props[k] === undefined) return;
    if (SCHEMA[db] && SCHEMA[db].indexOf(k) === -1) {
      fail++; console.log('FAIL Notion would reject: no column "' + k + '" in ' + db);
    }
    const sel = (SELECTS[db] || {})[k];
    if (sel && props[k] && props[k].select && props[k].select.name && sel.indexOf(props[k].select.name) === -1) {
      console.log('  note: new option "' + props[k].select.name + '" for ' + k + ' (Notion adds it)');
    }
    p.properties[k] = toRead(props[k]);
  });
}
const txtOf = v => ((v && (v.title || v.rich_text)) || []).map(t => t.plain_text).join('');
function matches(p, f) {
  if (!f) return true;
  if (f.and) return f.and.every(x => matches(p, x));
  if (f.or) return f.or.some(x => matches(p, x));
  if (f.timestamp) return true;
  const v = p.properties[f.property];
  if (f.title) return f.title.equals !== undefined ? txtOf(v) === f.title.equals : true;
  if (f.rich_text) return f.rich_text.equals !== undefined ? txtOf(v) === f.rich_text.equals : true;
  if (f.select) {
    const n = ((v || {}).select || {}).name;
    if (f.select.equals !== undefined) return n === f.select.equals;
    if (f.select.does_not_equal !== undefined) return n !== f.select.does_not_equal;
    return true;
  }
  if (f.checkbox) return !!(v || {}).checkbox === f.checkbox.equals;
  if (f.date) return f.date.equals !== undefined ? ((v || {}).date || {}).start === f.date.equals : true;
  return true;
}
const notionLog = [];
function notionFetch(url, opt) {
  notionLog.push((opt.method || 'get').toLowerCase() + ' ' + url.replace(/^.*\/v1\//, ''));
  const pathPart = url.match(/api\.notion\.com\/v1\/(.*)$/)[1], method = (opt.method || 'get').toLowerCase();
  const body = opt.payload ? JSON.parse(opt.payload) : {};
  let out, q;
  if ((q = pathPart.match(/^databases\/([^/]+)\/query$/))) {
    const db = bareId(q[1]);
    const rows = Object.values(pages).filter(p => bareId(p.parent.database_id) === db && !p.archived && matches(p, body.filter));
    out = { results: rows.slice(0, body.page_size || 100), has_more: false };
  } else if (pathPart === 'pages' && method === 'post') {
    out = pageOf(body.parent.database_id, body.properties);
  } else if ((q = pathPart.match(/^pages\/([^/]+)$/))) {
    const p = pages[q[1]];
    if (!p) return { code: 404, text: '{"message":"not found"}' };
    if (method === 'patch') {
      if (body.archived !== undefined) p.archived = body.archived;
      if (body.properties) setProps(p, body.properties);
    }
    out = p;
  } else {
    out = { results: [], has_more: false };
  }
  return { code: 200, text: JSON.stringify(out) };
}

/* ---------- fake Gmail from the fixtures ---------- */
let ME = '';   // set from the engine's CFG once it's loaded
const TABS = { P: 'primary', U: 'updates', S: 'social', R: 'promotions', F: 'forums' };
const labels = {};
const archived = {};
function makeLabel(name) {
  if (!labels[name]) labels[name] = { name, threads: {},
    getName: () => name,
    addToThreads: list => list.forEach(t => { labels[name].threads[t.getId()] = t; }),
    addToThread: t => { labels[name].threads[t.getId()] = t; },
    removeFromThreads: list => list.forEach(t => { delete labels[name].threads[t.getId()]; }),
    getThreads: (a, b) => Object.values(labels[name].threads).slice(a || 0, (a || 0) + (b || 500)) };
  return labels[name];
}
const now = Date.now();
const threads = FIX.map((f, i) => {
  const id = (0x18f00000000 + i).toString(16);
  const msg = {
    getFrom: () => f.from, getTo: () => f.to || '', getCc: () => f.cc || '',
    getDate: () => new Date(now - (i % 5) * 3600 * 1000), getPlainBody: () => f.body || '',
    getSubject: () => f.subject, getId: () => 'm' + id,
    getAttachments: () => (i === 7 ? [{ getName: () => 'Relief list.pdf', getContentType: () => 'application/pdf', getSize: () => 2048, getBytes: () => [37, 80, 68, 70] }] : []),
    reply: (b, o) => replies.push({ to: f.from, body: b, opts: o, all: false }),
    replyAll: (b, o) => replies.push({ to: f.from, body: b, opts: o, all: true }),
    getHeader: h => (h === 'List-Unsubscribe' && /R|S|U/.test(f.tab) && !/toronto\.ca|firefighters/.test(f.from) ? '<https://unsub.example/' + i + '>' : '')
  };
  const t = { f, id, msg, tab: TABS[f.tab] || 'primary',
    getId: () => id, getFirstMessageSubject: () => f.subject, isUnread: () => true,
    getMessages: () => [msg], getLastMessageDate: () => msg.getDate(),
    addLabel: l => { l.threads[id] = t; }, moveToArchive: () => { archived[id] = true; }, markRead: () => { t.read = true; } };
  return t;
});
const capMsg = { getFrom: () => 'Me <' + ME + '>', getTo: () => ME.replace('@', '+brief@'), getCc: () => '',
  getDate: () => new Date(), getPlainBody: () => 'Renew the parking pass list', getSubject: () => 'Fwd: Parking pass renewals', getId: () => 'mcap', getHeader: () => '' };
const capThread = { id: 'cap1', tab: 'primary', capture: true, f: { subject: 'Fwd: Parking pass renewals', from: '' }, msg: capMsg,
  getId: () => 'cap1', getFirstMessageSubject: () => 'Fwd: Parking pass renewals', isUnread: () => true,
  getMessages: () => [capMsg], addLabel: l => { l.threads.cap1 = capThread; }, moveToArchive: () => { archived.cap1 = true; } };
const ALL = threads.concat([capThread]);
const searches = [], replies = [];
const composed = [];
const GmailApp = {
  search: (q, a, b) => {
    searches.push(q);
    if (/\+brief@/.test(q)) return labels['Db/Captured'] && labels['Db/Captured'].threads.cap1 ? [] : [capThread];
    if (/in:sent/.test(q)) return [];
    if (/is:starred|rfc822msgid/.test(q)) return [];
    let list = threads.slice();
    const lab = q.match(/(^|\s)label:([^\s"]+)/);
    if (lab && !/OR label/.test(q)) list = list.filter(t => labels[lab[2]] && labels[lab[2]].threads[t.id]);
    const cat = q.match(/(^|\s)category:(\w+)/);
    if (cat && !/\(category:/.test(q)) list = list.filter(t => t.tab === cat[2]);
    if (/-category:promotions/.test(q)) list = list.filter(t => t.tab !== 'promotions');
    if (/-category:social/.test(q)) list = list.filter(t => t.tab !== 'social');
    if (/in:inbox/.test(q) && !/OR label/.test(q)) list = list.filter(t => !archived[t.id]);
    return list.slice(a || 0, (a || 0) + (b || 500));
  },
  getMessagesForThreads: list => list.map(t => t.getMessages()),
  getThreadById: id => ALL.find(t => t.id === id) || null,
  getUserLabelByName: n => labels[n] || null,
  createLabel: makeLabel,
  moveThreadsToArchive: list => list.forEach(t => { archived[t.getId()] = true; }),
  moveThreadsToInbox: list => list.forEach(t => { delete archived[t.getId()]; }),
  getAliases: () => ['aidanavila@toronto.ca'],
  sendEmail: (to, subject, body) => composed.push({ to, subject, body })
};

/* ---------- fake Calendar ---------- */
const day0 = new Date(); day0.setHours(0, 0, 0, 0);
const at = (d, h, m) => new Date(day0.getTime() + d * 86400000 + (h * 60 + (m || 0)) * 60000);
function ev(title, s, e, allDay, status) {
  const tags = {};
  return { setTag: (k, v) => { tags[k] = v; }, getTag: k => tags[k] || null, getTitle: () => title, getStartTime: () => s, getEndTime: () => e, isAllDayEvent: () => !!allDay,
    getLocation: () => 'EO', getGuestList: () => [], isOwnedByMe: () => true, getId: () => 'ev-' + title,
    getMyStatus: () => status || 'OWNER', getCreators: () => ['organiser'], setMyStatus: () => {},
    deleteEvent() { EVENTS.splice(EVENTS.indexOf(this), 1); } };
}
const EVENTS = [
  ev('Meeting at Theo', at(0, 9, 50), at(0, 11, 50)),
  ev('POD', at(1, 0), at(2, 0), true),
  ev('Declined thing', at(0, 13), at(0, 14), false, 'NO'),
  ev('Overnight shift', at(0, 22), at(1, 6)),
  ev('Quest 2: Training Session', at(3, 12, 45), at(3, 14, 45), false, 'INVITED')
];
const CalendarApp = {
  GuestStatus: { NO: 'NO', YES: 'YES', INVITED: 'INVITED', OWNER: 'OWNER', MAYBE: 'MAYBE' },
  getAllCalendars: () => [{ getName: () => 'Main', getId: () => 'primary',
    getEvents: (a, b) => EVENTS.filter(e => e.getStartTime() < b && e.getEndTime() > a) }],
  getEventById: id => EVENTS.find(e => e.getId() === id) || null,
  getDefaultCalendar: () => ({
    getEventById: id => EVENTS.find(e => e.getId() === id) || null,
    createEvent: (t, s, e, o) => { const x = ev(t, s, e); EVENTS.push(x); return x; },
    createAllDayEvent: (t, d, o) => { const s0 = new Date(d); s0.setHours(0, 0, 0, 0); const x = ev(t, s0, new Date(s0.getTime() + 86400000), true); EVENTS.push(x); return x; } })
};

/* ---------- everything else ---------- */
const props = { WEB_SECRET: 'sim-secret-0001', WEB_APP_URL: 'https://script.example/exec',
  PUSH_WEBHOOK: 'https://app.example/api/push?action=send&k=pass1234' };
const mails = [], pushes = [], drive = [], aiCalls = [];
let AI_REPLY = () => ({ code: 500, text: '' });
const pad = n => String(n).padStart(2, '0');
const cached = {};
const ctx = {
  console, BigInt, Date, Math, JSON, Object, Array, String, Number, RegExp, Error, parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent,
  Logger: { log: () => {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null,
    setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
  Utilities: {
    base64Encode: b => Buffer.from(b.map(x => (x + 256) % 256)).toString('base64'),
    sleep: () => {},
    computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(v).digest()).map(b => b > 127 ? b - 256 : b),
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz, p) => {
      const t = new Date(d.toLocaleString('en-US', { timeZone: 'America/Toronto' }));
      const M = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      const D = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      return p.replace(/yyyy|MMMM|MMM|MM|dd|EEEE|EEE|HH|H|mm|ss|h|a|d|XXX|'T'/g, x => ({
        yyyy: t.getFullYear(), MMMM: M[t.getMonth()], MMM: M[t.getMonth()].slice(0, 3), MM: pad(t.getMonth() + 1),
        dd: pad(t.getDate()), d: t.getDate(), EEEE: D[t.getDay()], EEE: D[t.getDay()].slice(0, 3),
        HH: pad(t.getHours()), H: t.getHours(), mm: pad(t.getMinutes()), ss: pad(t.getSeconds()),
        h: (t.getHours() % 12) || 12, a: t.getHours() < 12 ? 'AM' : 'PM', XXX: '-05:00', "'T'": 'T' })[x]);
    }
  },
  UrlFetchApp: { fetch: (url, opt) => {
    opt = opt || {};
    let r;
    if (/api\.notion\.com/.test(url)) r = notionFetch(url, opt);
    else if (/api\/push/.test(url)) { pushes.push({ url, headers: opt.headers, body: JSON.parse(opt.payload) }); r = { code: 200, text: '{"sent":1}' }; }
    else if (/open-meteo/.test(url)) r = { code: 200, text: JSON.stringify({ daily: { temperature_2m_max: [2], temperature_2m_min: [-4], precipitation_sum: [0], weather_code: [3] }, hourly: { time: [], precipitation_probability: [] } }) };
    else if (/anthropic/.test(url)) { aiCalls.push(JSON.parse(opt.payload)); r = AI_REPLY(); }
    else r = { code: 200, text: '' };
    return { getResponseCode: () => r.code, getContentText: () => r.text };
  } },
  CalendarApp, GmailApp,
  CacheService: { getScriptCache: () => ({ get: k => cached[k] || null, put: (k, v) => { cached[k] = v; } }) },
  MailApp: { sendEmail: o => mails.push(o) },
  DriveApp: (function () {
    const files = [];
    const folder = { createFile: (n, c) => { const f = { n, c, d: new Date(), getDateCreated: () => f.d, setTrashed: () => { f.trashed = true; } }; files.push(f); drive.push(f); return f; },
      getFiles: () => { let i = 0; const live = files.filter(f => !f.trashed); return { hasNext: () => i < live.length, next: () => live[i++] }; } };
    let made = false;
    return { getFoldersByName: () => ({ hasNext: () => made, next: () => folder }), createFolder: () => { made = true; return folder; } };
  })(),
  ScriptApp: { getProjectTriggers: () => [], deleteTrigger: () => {}, getService: () => ({ getUrl: () => 'https://script.example/exec' }),
    WeekDay: { SUNDAY: 'SUNDAY' },
    newTrigger: () => { const b = { timeBased: () => b, everyHours: () => b, atHour: () => b, nearMinute: () => b, everyDays: () => b, onWeekDay: () => b, onMonthDay: () => b, after: () => b, everyMinutes: () => b, create: () => ({}) }; return b; } },
  HtmlService: { createHtmlOutput: h => ({ html: h, addMetaTag() { return this; }, setTitle() { return this; } }) },
  ContentService: { createTextOutput: t => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 'json', TEXT: 'text' } }
};
vm.createContext(ctx);
const code = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
vm.runInContext(code + '\n;this.E = { CFG, morningBrief, eveningBrief, sortInbox, weeklyReview, doGet, signedLink, setUpTriggers, sortBacklog, undoSortLabel, previewSort, actionLink, monthlyWrapUp, mergeDuplicateLogRows, compactForModel, billsBeforePayday, refreshTodayEvents, cleanBody, resetSettings: () => { SETTINGS_CACHE = null; } };', ctx);
const E = ctx.E;
ME = E.CFG.email;

/* seed Notion: settings, a habit, a task */
const S = 'ccce8886191f44b2b85f5a4ebe6b33a3';
[['sort_mode', 'on'], ['ai_mode', 'off'], ['primary_site', 'Etobicoke Olympium'], ['quiet_evening', 'short']].forEach(([k, v]) =>
  pageOf(S, { Name: { title: [{ text: { content: k } }] }, Value: { rich_text: [{ text: { content: v } }] } }));
pageOf('509ae70085b34dd59ed9f837ae81dfd5', { Name: { title: [{ text: { content: 'Water' } }] }, Active: { checkbox: true } });
pageOf('e90568360c41485ca061af857a70d99b', { Name: { title: [{ text: { content: 'Submit Winter 2027 availability' } }] }, Status: { select: { name: 'Open' } } });

const run = (name, fn) => { try { fn(); ok(true, name); } catch (e) { fail++; console.log('FAIL ' + name + ' threw: ' + String(e.stack || e).split('\n').slice(0, 3).join(' | ')); } };
const rowsIn = db => Object.values(pages).filter(p => bareId(p.parent.database_id) === db);

/* 1. morning brief */
const n0 = notionLog.length;
run('morning brief runs', () => E.morningBrief());
const attnQueries = notionLog.slice(n0).filter(x => x.indexOf('357ea813ea2046959e0ab824ec564482/query') >= 0).length;
ok(attnQueries <= 4, 'attention looked up in a few queries, not one per email: ' + attnQueries);
ok(notionLog.length - n0 < 120, 'a whole brief takes under 120 Notion calls: ' + (notionLog.length - n0));
const m1 = mails[mails.length - 1] || {};
const body1 = m1.htmlBody || '';
ok(/^Today · /.test(m1.subject || ''), 'morning email sent: ' + m1.subject);
ok(/Built by rules/.test(body1), 'footer says the free brief built it');
ok(!/duolingo|Starbucks|Petro/i.test(body1.split('Good to see')[0]), 'no bulk mail above Good to see');
ok(/Etobicoke Olympium/.test(body1), 'coverage names EO');
ok(!/Declined thing/.test(body1), 'declined invite left out');
ok(!/[?&]t=sim-secret/.test(body1), 'no raw secret in the email');
ok(/action=ack[^"]*&s=/.test(body1), 'Seen buttons are signed');
const p1 = pushes[pushes.length - 1] || {};
ok(p1.headers && p1.headers['x-engine-secret'] && !p1.headers['x-passcode'] && !/k=/.test(p1.url), 'push signs in with the engine secret, not the passcode');
ok(p1.body && p1.body.kind === 'brief' && typeof p1.body.badge === 'number', 'push is a brief with a badge count');
const todayRows = rowsIn('c82bdcc406554a0eb6e85c2b64e30817');
ok(todayRows.length === 1, 'today record saved');
let payload = {};
try { payload = JSON.parse(txtOf(todayRows[0].properties.Payload)); } catch (e) {}
ok(Array.isArray(payload.mustKnow) && payload.mustKnow.length > 0, 'payload has must-know items: ' + (payload.mustKnow || []).length);
ok((payload.mustKnow || []).every(i => i.id || i.threadId), 'every must-know item has an id');
ok((payload.events || []).some(e => /Overnight/.test(e.title)), 'overnight event kept');
const attn = rowsIn('357ea813ea2046959e0ab824ec564482');
ok(attn.length > 0, 'attention rows filed: ' + attn.length);
ok(!attn.some(p => /duolingo|nextdoor|paypal/i.test(txtOf(p.properties.From) + txtOf(p.properties.Name))), 'no bulk mail filed as attention');
const st = Object.values(pages).filter(p => txtOf(p.properties.Name) === 'engine_last_run');
ok(st.length === 1 && /morning · rules/.test(txtOf(st[0].properties.Value)), 'engine_last_run written');

/* 2. evening brief */
run('evening brief runs', () => E.eveningBrief());
ok(/^Tomorrow · /.test((mails[mails.length - 1] || {}).subject || ''), 'evening email sent');

/* 3. sorting + capture */
run('sort with only new mail', () => E.sortInbox());
ok(!labels['Db/Streaks'], 'mail under a day old is left alone');
// the rest of this file sorts straight away, so the fixtures needn't be old
pageOf('ccce8886191f44b2b85f5a4ebe6b33a3', { Name: { title: [{ text: { content: 'sort_after_hours' } }] }, 'Number value': { number: 0 } });
E.resetSettings();
delete props.SORT_FIRST_DONE; delete props.SORT_LAST_EPOCH;
run('sortInbox runs', () => E.sortInbox());
ok(labels['Db/Captured'] && labels['Db/Captured'].threads.cap1, 'forwarded email captured and labelled');
const capTask = Object.values(pages).find(p => txtOf(p.properties.Name) === 'Parking pass renewals');
ok(!!capTask && capTask.properties.Status.select.name === 'Open', 'forwarded email became an Open task without "Fwd:"');
ok(labels['Db/Streaks'] && Object.keys(labels['Db/Streaks'].threads).length >= 2, 'Duolingo filed under Db/Streaks');
ok(labels['Db/Work'] && Object.keys(labels['Db/Work'].threads).length >= 5, 'work mail labelled Db/Work');
ok(labels['Db/Work'] && Object.keys(labels['Db/Work'].threads).every(id => !archived[id]), 'work mail kept in the inbox');
const fwb = threads.find(t => /firefighterswithoutborders/.test(t.f.from));
ok(!archived[fwb.id] && !Object.values(labels).some(l => l.threads[fwb.id]), 'VIP mail never touched');
const s0 = searches.length;
run('second sort runs', () => E.sortInbox());
ok(searches.slice(s0).some(q => /^in:inbox after:\d+/.test(q)), 'the next hourly sort only reads mail since the last run');
ok(searches.slice(s0).some(q => /^after:\d+ -in:sent/.test(q)), 'the hiring check only reads new mail');
ok(Object.values(pages).filter(p => txtOf(p.properties.Name) === 'Parking pass renewals').length === 1, 'capture is not repeated');

/* 4. email buttons */
const ackId = attn[0].id;
const params = {}; new URL(E.signedLink('ack', 'id=' + ackId)).searchParams.forEach((v, k) => { params[k] = v; });
let page;
run('signed Seen button works', () => { page = E.doGet({ parameter: params }); });
ok(page && /Seen/.test(page.html) && pages[ackId].properties.Status.select.name === 'Acknowledged', 'Seen marked the item Acknowledged');
run('old-style secret link handled', () => { page = E.doGet({ parameter: { t: 'sim-secret-0001', action: 'ack', id: ackId } }); });
ok(page && /isn't valid/.test(page.html), 'the raw secret no longer clears items');
run('tampered link handled', () => { page = E.doGet({ parameter: Object.assign({}, params, { x: '20200101' }) }); });
ok(page && /isn't valid/.test(page.html), 'tampered expiry refused');
run('setuptriggers with the secret', () => { page = E.doGet({ parameter: { t: 'sim-secret-0001', action: 'setuptriggers' } }); });
ok(page && page.text === 'ok', 'server reschedule call answered ok');
const water = Object.values(pages).find(p => txtOf(p.properties.Name) === 'Water');
const hp = {}; new URL(E.actionLink({ date: '2026-12-08', habit: water.id })).searchParams.forEach((v, k) => { hp[k] = v; });
run('habit button works', () => { page = E.doGet({ parameter: hp }); });
ok(page && /Logged/.test(page.html), 'habit logged from a signed link');

/* 5. weekly review + backup */
run('weekly review runs', () => E.weeklyReview());
const wk = mails[mails.length - 1] || {};
ok(/^Week ending/.test(wk.subject || ''), 'weekly email sent');
ok(/Loudest senders/.test(wk.htmlBody || '') && /unsub\.example/.test(wk.htmlBody || ''), 'weekly lists loud senders with unsubscribe links');
ok(/Backup saved/.test(wk.htmlBody || '') && drive.length === 1, 'backup written to Drive');
let backup = {};
try { backup = JSON.parse(drive[0].c); } catch (e) {}
ok(backup.tables && backup.tables.tasks && backup.tables.tasks.length >= 2, 'backup holds the tasks');
ok(backup.tables && backup.tables.ref !== undefined, 'backup includes Reference');

/* 6. other entry points */
run('setUpTriggers runs', () => E.setUpTriggers());
run('previewSort runs', () => E.previewSort());
run('sortBacklog runs', () => E.sortBacklog());
run('undoSortLabel runs', () => E.undoSortLabel('Db/Streaks'));
ok(labels['Db/Streaks'] && Object.keys(labels['Db/Streaks'].threads).length === 0, 'undo emptied the label');
ok(labels['Db/Kept'] && Object.keys(labels['Db/Kept'].threads).length >= 2, 'undone mail marked Db/Kept');
run('sort after undo', () => E.sortInbox());
ok(Object.keys(labels['Db/Streaks'].threads).length === 0, 'sorting leaves undone mail alone');

/* 7. duplicate log rows, monthly wrap-up, AI privacy */
const LOG = '65a7f29ecc53480eb8277fd935b755b0';
const w2 = Object.values(pages).find(p => txtOf(p.properties.Name) === 'Water');
rowsIn(LOG).forEach(p => { p.archived = true; });
pageOf(LOG, { Name: { title: [{ text: { content: '2026-12-01' } }] }, Day: { date: { start: '2026-12-01' } }, Note: { rich_text: [{ text: { content: 'Long shift' } }] } });
pageOf(LOG, { Name: { title: [{ text: { content: '2026-12-01' } }] }, Day: { date: { start: '2026-12-01' } }, 'Habits done': { relation: [{ id: w2.id }] } });
let mergedN = 0;
run('merge duplicate log rows', () => { mergedN = E.mergeDuplicateLogRows(); });
const live = rowsIn(LOG).filter(p => !p.archived);
ok(mergedN === 1 && live.length === 1, 'two rows for one day became one');
ok(live[0] && txtOf(live[0].properties.Note) === 'Long shift' && (live[0].properties['Habits done'].relation || []).length === 1, 'the note and the habit both kept');
run('monthly wrap-up runs', () => E.monthlyWrapUp());
ok(/^Wrap-up — /.test((mails[mails.length - 1] || {}).subject || ''), 'wrap-up email sent: ' + (mails[mails.length - 1] || {}).subject);
const compact = E.compactForModel({ mode: 'morning', classified: [
  { id: 'a', subject: 'Relief list', work: true, snippet: 'staff names and numbers' },
  { id: 'b', subject: 'Lane ropes', work: false, snippet: 'could you look at the ropes' }] });
ok(compact.emails[0].text === '' && compact.emails[1].text !== '', 'work email bodies never go to the AI by default');

/* 8. AI on: a good reply, then a credit error */
const setSetting = (k, v) => {
  const row = Object.values(pages).find(p => txtOf(p.properties.Name) === k);
  if (row) row.properties.Value = { rich_text: [{ plain_text: v }] };
  else pageOf(S, { Name: { title: [{ text: { content: k } }] }, Value: { rich_text: [{ text: { content: v } }] } });
  E.resetSettings();
};
setSetting('ai_mode', 'auto');
props.ANTHROPIC_KEY = 'test-key';
const firstWork = (threads.find(t => /toronto\.ca/.test(t.f.from)) || {}).id;
AI_REPLY = () => ({ code: 200, text: JSON.stringify({ stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 600 },
  content: [{ type: 'text', text: JSON.stringify({ headline: '2 needing you.', mustKnow: [{ threadId: firstWork, title: 'Relief list', line: 'from Francesca' }],
    remember: [], goodToSee: [], coverage: [], extractedTasks: [{ threadId: firstWork, name: 'Send Winter availability', source: 'email' }] }) }] }) });
run('AI brief runs', () => E.morningBrief());
const aiMail = mails[mails.length - 1] || {};
ok(aiCalls.length === 1, 'one AI call made');
ok(aiCalls[0] && !/Hello staff, please submit/.test(JSON.stringify(aiCalls[0])), 'work email body not sent to the AI');
ok(/2 needing you/.test(aiMail.subject || ''), 'AI headline used: ' + aiMail.subject);
ok(/This brief: ~\$/.test(aiMail.htmlBody || ''), 'spend line shown');
ok(Object.values(pages).some(p => txtOf(p.properties.Name) === 'Send Winter availability' && p.properties.Status.select.name === 'Needs review'), 'AI task lands in Needs review');
AI_REPLY = () => ({ code: 400, text: '{"type":"error","error":{"message":"Your credit balance is too low to access the Anthropic API."}}' });
run('AI credit error falls back', () => E.eveningBrief());
const fb = mails[mails.length - 1] || {};
ok(/^Tomorrow · /.test(fb.subject || '') && /out of credit/.test(fb.htmlBody || ''), 'rules brief sent, saying the AI is out of credit');
ok(!!props.AI_PAUSED_UNTIL, 'AI paused for a few days');
const before = aiCalls.length;
run('paused AI is not called', () => E.morningBrief());
ok(aiCalls.length === before, 'no AI call while paused');
setSetting('ai_mode', 'off');

/* 9. the app's bridge: Gmail search, RSVP, meetings */
const J = o => JSON.parse(o.text);
let br;
run('bridge: search mail', () => { br = J(E.doGet({ parameter: { t: 'sim-secret-0001', format: 'json', action: 'searchmail', q: 'coverage' } })); });
ok(br.results && br.results.length > 0 && br.results[0].link && br.results[0].subject, 'Gmail search returns threads with links: ' + (br.results || []).length);
run('bridge: rsvp', () => { br = J(E.doGet({ parameter: { t: 'sim-secret-0001', format: 'json', action: 'rsvp', id: 'ev-Quest 2: Training Session', reply: 'accept' } })); });
ok(br.ok && /Quest 2/.test(br.title), 'invitation accepted through the bridge');
const PROP_DB = 'ff2aae911264439bb0481c2fbdb072d3';
const prop = pageOf(PROP_DB, { Name: { title: [{ text: { content: 'Meet with Kate' } }] }, Status: { select: { name: 'Proposed' } },
  Start: { date: { start: '2026-12-12T10:00:00-05:00' } }, End: { date: { start: '2026-12-12T11:00:00-05:00' } } });
run('bridge: add meeting', () => { br = J(E.doGet({ parameter: { t: 'sim-secret-0001', format: 'json', action: 'addev', id: prop.id } })); });
ok(br.ok && prop.properties.Status.select.name === 'Added', 'meeting added to the calendar');
run('bridge refuses signed email links', () => { br = E.doGet({ parameter: (function () { const o = {}; new URL(E.signedLink('searchmail', 'q=x&format=json')).searchParams.forEach((v, k) => { o[k] = v; }); return o; })() }); });
ok(br && br.html !== undefined, 'an email link cannot reach the bridge');

/* 10. bills before payday */
setSetting('payday_anchor', '');
const anchorRow = Object.values(pages).find(p => txtOf(p.properties.Name) === 'payday_anchor');
anchorRow.properties['Date value'] = { date: { start: new Date(Date.now() - 5 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }) } };
anchorRow.properties['Number value'] = { number: null };
pageOf(S, { Name: { title: [{ text: { content: 'payday_interval_days' } }] }, 'Number value': { number: 14 } });
E.resetSettings();
const REN = '64ceb67a58584b70a6aac52fcab8db61';
const soon = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
pageOf(REN, { Name: { title: [{ text: { content: 'Phone' } }] }, Active: { checkbox: true }, Renews: { date: { start: soon } }, Cost: { number: 45 } });
pageOf(REN, { Name: { title: [{ text: { content: 'Car insurance' } }] }, Active: { checkbox: true }, Renews: { date: { start: soon } }, Cost: { number: 120 } });
let bp;
run('bills before payday', () => { bp = E.billsBeforePayday(soon); });
ok(bp && /Before payday/.test(bp.line) && bp.total === 165, 'line lists both bills and the total: ' + (bp && bp.line));

/* 11. the hourly schedule refresh skips the write when nothing changed */
const todayRow = rowsIn('c82bdcc406554a0eb6e85c2b64e30817').find(p => txtOf(p.properties.Name) === new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })) || todayRows[0];
const w0 = notionLog.filter(x => x.indexOf('patch pages/' + todayRow.id) === 0).length;
run('schedule refresh x2', () => { E.refreshTodayEvents(); E.refreshTodayEvents(); });
const w1 = notionLog.filter(x => x.indexOf('patch pages/' + todayRow.id) === 0).length;
ok(w1 - w0 <= 1, 'unchanged schedule is not rewritten: ' + (w1 - w0) + ' write(s)');

/* 12. the email reader */
const reliefT = threads[7];
const B = a => J(E.doGet({ parameter: Object.assign({ t: 'sim-secret-0001', format: 'json' }, a) }));
let rd;
run('read ahead', () => { rd = B({ action: 'threads', ids: reliefT.id + ',ffffffffffff,' + threads[6].id }); });
ok(rd.threads.length === 2 && rd.threads[0].id === reliefT.id && rd.threads[0].messages[0].body.length > 0, 'several emails read at once, missing ones skipped');
ok(!reliefT.read && JSON.parse(cached.app_ctx).me.length > 0, 'reading ahead does not mark them read, and your addresses are remembered');
run('reader: open a thread', () => { rd = B({ action: 'thread', id: reliefT.id }); });
ok(rd.subject === reliefT.f.subject && rd.messages.length === 1 && rd.messages[0].body.length > 0, 'thread opens with its text');
ok(rd.messages[0].attachments.length === 1 && rd.messages[0].attachments[0].name === 'Relief list.pdf', 'attachments listed');
ok(reliefT.read === true, 'opening it marks it read');
run('reader: reply', () => { rd = B({ action: 'reply', id: reliefT.id, body: 'Thanks, got it.', all: 'no' }); });
ok(rd.ok && replies.length === 1 && replies[0].body === 'Thanks, got it.', 'reply sent');
ok(replies[0].opts.from === 'aidanavila@toronto.ca', 'work email answered from the work address');
run('reader: empty reply refused', () => { rd = B({ action: 'reply', id: reliefT.id, body: '  ' }); });
ok(rd.error && replies.length === 1, 'nothing sent for an empty reply');
run('reader: reply to someone unexpected', () => { rd = B({ action: 'reply', id: reliefT.id, body: 'Hi', expect: 'someone@else.com' }); });
ok(/Someone else has written/.test(rd.error) && replies.length === 1, 'a reply stops if it would go to someone else');
run('compose', () => { rd = B({ action: 'compose', to: 'p@example.com', subject: 'Saturday\nBcc: x@y.com', body: 'I can take it.' }); });
ok(rd.ok && composed.length === 1 && composed[0].to === 'p@example.com' && composed[0].subject === 'Saturday Bcc: x@y.com', 'a new email goes out, subject on one line');
['', 'not-an-address', 'a@b.com;c@d.com', 'a@b.com,b@b.com,c@b.com,d@b.com,e@b.com,f@b.com'].forEach(to => run('compose refused', () => { rd = B({ action: 'compose', to, subject: 'x', body: 'y' }); ok(rd.error, 'refused: ' + to); }));
ok(composed.length === 1, 'nothing else was sent');
const fromLine = reliefT.getMessages()[0].getFrom(), someone = (fromLine.match(/<([^>]+)>/) || [0, fromLine])[1].toLowerCase(), first = fromLine.replace(/["<].*?(?=\w)/, '').split(/[ <]/)[0];
run('people', () => { rd = B({ action: 'people', q: first }); });
ok(rd.people.some(x => x.addr === someone) && rd.people.every(x => (x.name + x.addr).toLowerCase().includes(first.toLowerCase())), 'a name finds the address: ' + first);
run('people: nobody', () => { rd = B({ action: 'people', q: 'zzqx' }); }); ok(rd.people.length === 0, 'no match, no guess');
run('reader: attachment', () => { rd = B({ action: 'attachment', id: reliefT.id, m: '0', a: '0' }); });
ok(rd.data === 'JVBERg==' && rd.type === 'application/pdf', 'attachment comes back as data');
run('reader: archive', () => { rd = B({ action: 'archive', id: reliefT.id }); });
ok(rd.ok && archived[reliefT.id], 'archived');
run('reader: missing thread', () => { rd = B({ action: 'thread', id: 'ffffffffffff' }); });
ok(/no longer/.test(rd.error || ''), 'a deleted email says so');
const cleaned = E.cleanBody('Can you cover Saturday?\n\nThanks\n\nOn Mon, Dec 7, 2026 at 9:00 AM Scott wrote:\n> earlier text\n> more');
ok(cleaned === 'Can you cover Saturday?\n\nThanks', 'quoted history trimmed: ' + JSON.stringify(cleaned));
const outlook = E.cleanBody('Approved.\n\nFrom: Jessica Amin\nSent: Monday\nTo: Scott\nSubject: EO - Coverage\n\nold text');
ok(outlook === 'Approved.', 'Outlook-style history trimmed too');
const mustKnowLinks = ((payload.mustKnow || [])).map(i => i.threadId).filter(Boolean);
ok(mustKnowLinks.length === (payload.mustKnow || []).length, 'every Must-know item carries the thread id the reader needs');
ok((payload.coverage || []).every(c => c.threadId), 'coverage items carry thread ids');

run('bridge: ping', () => { rd = B({ action: 'ping' }); });
ok(rd.ok && /^2026-/.test(rd.version), 'engine answers the connection check');

/* 13. shifts, hours, the week, adding events */
const tor = d => d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const yIso = tor(new Date(Date.now() - 86400000)), tIso = tor(new Date(Date.now() + 86400000));
let ae;
run('add a shift yesterday', () => { ae = B({ action: 'addevent', title: 'Shift — EO', date: yIso, start: '09:00', end: '17:30' }); });
ok(ae.ok && ae.hours === 8.5, 'shift added with its hours: ' + ae.hours);
run('add an overnight shift tomorrow', () => { ae = B({ action: 'addevent', title: 'Shift — Alderwood', date: tIso, start: '22:00', end: '06:00' }); });
ok(ae.ok && ae.hours === 8, 'overnight shift ends the next morning: ' + ae.hours);
run('add an all-day event', () => { ae = B({ action: 'addevent', title: 'Bronze recruitment', date: tIso, allday: 'yes' }); });
ok(ae.ok, 'all-day event added');
run('undo the all-day event', () => { ae = B({ action: 'dropevent', id: 'ev-Bronze recruitment' }); });
ok(ae.ok && !EVENTS.some(e => e.getTitle() === 'Bronze recruitment'), 'an event the app added can be undone');
run('someone else\'s event is safe', () => { ae = B({ action: 'dropevent', id: 'ev-POD' }); });
ok(ae.error && EVENTS.some(e => e.getTitle() === 'POD'), 'undo never deletes an event the app did not add');
run('bad add refused', () => { ae = B({ action: 'addevent', title: 'x', date: 'soon' }); });
ok(/date/.test(ae.error || ''), 'a missing date is refused');
let wkv;
run('week view', () => { wkv = B({ action: 'week', days: '7' }); });
ok(wkv.events && wkv.events.some(e => /Alderwood/.test(e.title) && e.shift) && wkv.events.every(e => e.date), 'week lists shifts with dates');
ok(wkv.hours && wkv.hours.next7 && wkv.hours.next7.hours >= 8, 'hours ahead counted: ' + JSON.stringify(wkv.hours));
ok(wkv.hours.period && wkv.hours.period.hours >= 8.5, 'hours since last payday counted: ' + JSON.stringify(wkv.hours.period));

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
