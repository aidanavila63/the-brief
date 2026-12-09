// node tests/actions.test.mjs — the server's actions against an in-memory Notion,
// with every write checked against the real column names (fetched 8 Dec 2026).
process.env.APP_PASSCODE = 'test-pass-1234';
process.env.NOTION_TOKEN = 'x';
const { DB, torontoDate } = await import('../api/_lib.js');
const bare = s => String(s || '').replace(/-/g, '');

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) pass++; else { fail++; console.log('FAIL', n); } };

const SCHEMA = {
  [bare(DB.tasks)]: ['Done at', 'Due', 'Link', 'MsgCount', 'Name', 'Parent task', 'Priority', 'Project', 'Project link', 'Repeat', 'Source', 'Status', 'Subtasks', 'ThreadId'],
  [bare(DB.attention)]: ['Cleared at', 'Deadline', 'From', 'Gist', 'MsgCount', 'Name', 'Snoozed until', 'Status', 'Thread', 'ThreadId', 'Tier', 'Why'],
  [bare(DB.log)]: ['Day', 'Habits done', 'Name', 'Note'],
  [bare(DB.settings)]: ['About', 'Date value', 'Name', 'Number value', 'Value']
};

const pages = {};
let n = 0;
const newId = () => (++n).toString(16).padStart(32, '0');
const txtOf = v => ((v && (v.title || v.rich_text)) || []).map(t => t.plain_text).join('');
function readable(v) {
  if (v && v.title) return { title: v.title.map(t => ({ plain_text: t.text.content })) };
  if (v && v.rich_text) return { rich_text: v.rich_text.map(t => ({ plain_text: t.text.content })) };
  return v;
}
function write(p, props) {
  const db = bare(p.parent.database_id);
  for (const k of Object.keys(props || {})) {
    if (SCHEMA[db] && !SCHEMA[db].includes(k)) { fail++; console.log('FAIL Notion would reject column "' + k + '"'); }
    p.properties[k] = readable(props[k]);
  }
}
function add(db, props) {
  const id = newId();
  pages[id] = { id, parent: { database_id: db }, properties: {}, created_time: new Date().toISOString(), url: 'u' };
  write(pages[id], props);
  return pages[id];
}
function match(p, f) {
  if (!f) return true;
  if (f.and) return f.and.every(x => match(p, x));
  if (f.or) return f.or.some(x => match(p, x));
  const v = p.properties[f.property];
  if (f.title) return txtOf(v) === f.title.equals;
  if (f.rich_text) return txtOf(v) === f.rich_text.equals;
  if (f.select) {
    const s = ((v || {}).select || {}).name;
    return f.select.equals !== undefined ? s === f.select.equals : s !== f.select.does_not_equal;
  }
  if (f.relation) {
    const rel = ((v || {}).relation || []).map(r => bare(r.id));
    if (f.relation.contains) return rel.includes(bare(f.relation.contains));
    if (f.relation.is_not_empty) return rel.length > 0;
  }
  if (f.checkbox) return !!(v || {}).checkbox === f.checkbox.equals;
  if (f.date) return true;
  return true;
}
const engineCalls = [];
globalThis.fetch = async (url, opt = {}) => {
  if (url.startsWith('https://engine.example/exec')) {
    const u = new URL(url); engineCalls.push(Object.fromEntries(u.searchParams));
    const act = u.searchParams.get('action');
    const body = act === 'searchmail' ? { results: [{ subject: 'EO coverage', link: 'https://mail.google.com/x' }] }
      : act === 'thread' ? { id: u.searchParams.get('id'), subject: 'Relief list', messages: [{ i: 0, from: 'Francesca', body: 'Attached', attachments: [] }] }
      : { ok: true };
    return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body, headers: { get: () => null } };
  }
  const path = url.replace('https://api.notion.com/v1/', ''), method = opt.method || 'GET';
  const body = opt.body ? JSON.parse(opt.body) : {};
  let out, q;
  if ((q = path.match(/^databases\/([^/]+)\/query$/))) {
    out = { results: Object.values(pages).filter(p => bare(p.parent.database_id) === bare(q[1]) && !p.archived && match(p, body.filter)), has_more: false };
  } else if (path === 'pages' && method === 'POST') out = add(body.parent.database_id, body.properties);
  else if ((q = path.match(/^pages\/([^/]+)$/))) {
    const p = pages[bare(q[1])];
    if (!p) return { ok: false, status: 404, json: async () => ({ message: 'not found' }), headers: { get: () => null } };
    if (method === 'PATCH') { if (body.archived !== undefined) p.archived = body.archived; write(p, body.properties); }
    out = p;
  } else out = {};
  return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(out)), headers: { get: () => null } };
};

const { ACTIONS } = await import('../api/notion.js');
const T = s => ({ title: [{ text: { content: s } }] });
const sel = s => ({ select: { name: s } });

/* repeating task: one spawn, never in the past, never twice */
const weekly = add(DB.tasks, { Name: T('Check AED'), Status: sel('Open'), Repeat: sel('Weekly'), Due: { date: { start: '2026-01-05' } } });
const r1 = await ACTIONS.setStatus({ id: weekly.id, status: 'Done' });
ok(!!r1.spawned, 'Done on a weekly task makes the next one');
ok(pages[bare(r1.spawned)].properties.Due.date.start > torontoDate(), 'the next one is due after today');
const r2 = await ACTIONS.setStatus({ id: weekly.id, status: 'Done' });
ok(r2.unchanged && !r2.spawned, 'a second Done changes nothing');
await ACTIONS.undoDone({ id: weekly.id, spawned: r1.spawned });
ok(pages[bare(weekly.id)].properties.Status.select.name === 'Open' && pages[bare(r1.spawned)].archived, 'Undo reopens and removes the copy');

/* only Brief pages can be changed */
const settingRow = add(DB.settings, { Name: T('engine_last_run'), Value: { rich_text: [{ text: { content: 'x' } }] } });
let refused = false;
try { await ACTIONS.dropTask({ id: settingRow.id }); } catch (e) { refused = /not part of The Brief/.test(e.message); }
ok(refused, 'dropTask refuses a page that is not a task');
refused = false;
try { await ACTIONS.setSetting({ id: settingRow.id, value: 'y' }); } catch (e) { refused = /engine/.test(e.message); }
ok(refused, 'engine status rows cannot be edited');

/* subtasks */
const parent = add(DB.tasks, { Name: T('Winter schedule'), Status: sel('Open') });
const s1 = add(DB.tasks, { Name: T('Draft'), Status: sel('Open'), 'Parent task': { relation: [{ id: parent.id }] } });
const s2 = add(DB.tasks, { Name: T('Send'), Status: sel('Open'), 'Parent task': { relation: [{ id: parent.id }] } });
const cs = await ACTIONS.completeSubtasks({ id: parent.id });
ok(cs.done === 2 && pages[bare(s1.id)].properties.Status.select.name === 'Done', 'Finish them completes open subtasks');
await ACTIONS.reopenTasks({ ids: cs.ids });
ok(pages[bare(s2.id)].properties.Status.select.name === 'Open', 'Undo reopens them');

/* reminders from a Shortcut */
const sr1 = await ACTIONS.syncReminders({ reminders: [{ title: 'Book DZ road test', due: '2026-12-20' }, { title: '' }] });
ok(sr1.created === 1 && sr1.skipped === 1, 'reminder created, blank skipped');
const sr2 = await ACTIONS.syncReminders({ reminders: [{ title: 'Book DZ road test', due: '2026-12-22' }] });
ok(sr2.created === 0 && sr2.updated === 1, 'same reminder only moves its due date');

/* attention: Seen by thread id, snooze, mute */
const item = add(DB.attention, { Name: T('Relief list'), Status: sel('Open'), ThreadId: { rich_text: [{ text: { content: '18f0abc' } }] } });
await ACTIONS.ack({ threadId: '18f0abc' });
ok(pages[bare(item.id)].properties.Status.select.name === 'Acknowledged', 'Seen works from a thread id');
const sz = await ACTIONS.snooze({ id: item.id, days: 2 });
ok(sz.until === torontoDate(2), 'Tomorrow/snooze sets the date');
add(DB.settings, { Name: T('muted_senders'), Value: { rich_text: [{ text: { content: '' } }] } });
const mu = await ACTIONS.muteSender({ sender: 'promo@shop.example' });
ok(mu.muted.includes('promo@shop.example'), 'mute adds the sender');
const um = await ACTIONS.unmuteSender({ sender: 'PROMO@shop.example' });
ok(!um.muted.length, 'unmute removes it, any case');

/* habits by name */
add(DB.habits, { Name: T('Drink water'), Active: { checkbox: true } });
add(DB.habits, { Name: T('Stretch'), Active: { checkbox: true } });
const lh = await ACTIONS.logHabitByName({ name: 'water' });
ok(lh.habit === 'Drink water' && lh.on, 'log a habit by part of its name');

/* config fills blank rows and hides engine rows */
add(DB.settings, { Name: T('brief_morning_time'), Value: { rich_text: [{ text: { content: '' } }] } });
const conf = await ACTIONS.config();
ok(conf.settings.find(s => s.name === 'brief_morning_time').value === '07:00', 'blank morning time filled');
ok(conf.settings.some(s => s.name === 'quiet_evening') && conf.settings.some(s => s.name === 'ai_budget_month'), 'new settings created');
ok(!conf.settings.some(s => s.name === 'engine_last_run') && conf.status.some(s => s.name === 'engine_last_run'), 'engine rows shown as status only');

/* dictated note lines add to the day, never replace it */
await ACTIONS.setNote({ date: '2026-12-08', note: 'Long shift' });
await ACTIONS.appendNote({ date: '2026-12-08', text: 'Ask Scott about the relief list' });
const logRow = Object.values(pages).find(p => txtOf(p.properties.Name) === '2026-12-08');
ok(/^Long shift\n.+ — Ask Scott about the relief list$/.test(txtOf(logRow.properties.Note)), 'appendNote keeps the note and adds a timed line');

/* engine bridge */
process.env.ENGINE_URL = 'https://engine.example/exec';
process.env.ENGINE_SECRET = 'eng-secret';
const ms = await ACTIONS.searchMail({ q: 'coverage' });
ok(ms.results.length === 1 && engineCalls[0].t === 'eng-secret' && engineCalls[0].format === 'json', 'mail search goes to the engine with the secret, as JSON');
await ACTIONS.rsvp({ id: 'ev1', reply: 'accept' });
ok(engineCalls[1].action === 'rsvp' && engineCalls[1].reply === 'accept', 'RSVP sent to the engine');
let bad = false; try { await ACTIONS.rsvp({ id: 'ev1', reply: 'maybe' }); } catch (e) { bad = true; }
ok(bad, 'only accept or decline');
const f = await ACTIONS.setFocus({ ids: [weekly.id, parent.id, s1.id, s2.id, 'not-an-id'] });
ok(f.focus.length === 3, 'focus keeps three real ids');
const boot = await ACTIONS.bootstrap({});
ok(boot.focus.length === 3, 'bootstrap returns the focus list');

/* email reader */
const th = await ACTIONS.openThread({ id: '19a2b3c4d5e6f708' });
ok(th.subject === 'Relief list' && engineCalls[engineCalls.length - 1].action === 'thread', 'open an email through the engine');
let badId = false; try { await ACTIONS.openThread({ id: 'x" OR 1' }); } catch (e) { badId = /bad email id/.test(e.message); }
ok(badId, 'odd ids are refused before reaching the engine');
await ACTIONS.replyThread({ id: '19a2b3c4d5e6f708', body: 'Thanks', all: true });
ok(engineCalls[engineCalls.length - 1].all === 'yes' && engineCalls[engineCalls.length - 1].body === 'Thanks', 'reply all passed on');
let empty = false; try { await ACTIONS.replyThread({ id: '19a2b3c4d5e6f708', body: ' ' }); } catch (e) { empty = true; }
ok(empty, 'an empty reply is never sent');

/* Siri */
const today0 = add(DB.today, { Name: { title: [{ text: { content: torontoDate() } }] }, Day: { date: { start: torontoDate() } },
  Payload: { rich_text: [{ text: { content: JSON.stringify({ events: [{ title: 'Meeting at Theo', start: '23:58', end: '23:59' }], mustKnow: [{ title: 'Relief list' }, { title: 'Quest 2 training' }], coverage: [{ settled: false }], hiring: [] }) } }] } });
const sp = await ACTIONS.speak();
ok(/Next: 11:58 pm Meeting at Theo\./.test(sp.text), 'Siri hears the next event: ' + sp.text);
ok(/2 emails need you: Relief list; Quest 2 training\./.test(sp.text) && /1 coverage request is still open\./.test(sp.text), 'Siri hears what needs you');

/* calendar + email tasks */
await ACTIONS.addEvent({ title: 'EO', date: '2026-12-12', start: '09:00', end: '17:00', shift: true });
ok(engineCalls[engineCalls.length - 1].title === 'Shift — EO' && engineCalls[engineCalls.length - 1].action === 'addevent', 'a shift is named so it counts');
let nodate = false; try { await ACTIONS.addEvent({ title: 'x' }); } catch (e) { nodate = true; }
ok(nodate, 'events need a date');
const et = await ACTIONS.addTask({ name: 'Send availability', link: 'https://mail.google.com/x', threadId: '19a2b3c4d5e6f708' });
ok(pages[bare(et.id)].properties.ThreadId && pages[bare(et.id)].properties.Source.select.name === 'Email', 'task from an email keeps its thread');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
