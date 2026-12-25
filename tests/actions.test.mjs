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
  [bare(DB.info)]: ['Category', 'Files', 'Name', 'Notes', 'Pinned', 'Sensitive', 'Value'],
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
  if ((f.rich_text || {}).is_not_empty) return !!txtOf(v);
  if (f.title) return txtOf(v) === f.title.equals;
  if (f.rich_text) return txtOf(v) === f.rich_text.equals;
  if (f.select) {
    const s = ((v || {}).select || {}).name;
    return f.select.equals !== undefined ? s === f.select.equals : s !== f.select.does_not_equal;
  }
  if (f.phone_number || f.multi_select) return false;
  if (f.relation) {
    const rel = ((v || {}).relation || []).map(r => bare(r.id));
    if (f.relation.contains) return rel.includes(bare(f.relation.contains));
    if (f.relation.is_not_empty) return rel.length > 0;
  }
  if (f.checkbox) return !!(v || {}).checkbox === f.checkbox.equals;
  if (f.date) {
    const d = ((v || {}).date || {}).start || '';
    if (f.date.equals) return d.slice(0, 10) === f.date.equals;
    if (f.date.on_or_after) return d >= f.date.on_or_after;
    return true;
  }
  return true;
}
const engineCalls = [];
let engineDown = false;
globalThis.fetch = async (url, opt = {}) => {
  if (url.startsWith('https://engine.example/exec')) {
    const u = new URL(url); engineCalls.push(Object.fromEntries(u.searchParams));
    const act = u.searchParams.get('action');
    const body = act === 'searchmail' ? { results: [{ subject: 'EO coverage', link: 'https://mail.google.com/x' }] }
      : act === 'thread' ? { id: u.searchParams.get('id'), subject: 'Relief list', messages: [{ i: 0, from: 'Francesca', body: 'Attached', attachments: [] }] }
      : act === 'week' ? { events: [{ title: 'Meeting at Theo', date: torontoDate(1), start: '09:30', allDay: false }], hours: { period: { since: 'Dec 24', hours: 1, shifts: 1, payday: 'Jan 7' }, next7: { hours: 8, shifts: 1 } } }
      : act === 'addevent' && engineDown ? null
      : act === 'addevent' ? { ok: true, id: 'cal-1' } : { ok: true };
    if (!body) return { ok: true, status: 200, text: async () => '<html>', headers: { get: () => null } };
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
await ACTIONS.openThreads({ ids: ['19a2b3c4d5e6f708', 'x" OR 1', '19a2b3c4d5e6f709'] });
ok(engineCalls[engineCalls.length - 1].action === 'threads' && engineCalls[engineCalls.length - 1].ids === '19a2b3c4d5e6f708,19a2b3c4d5e6f709', 'emails on screen are read ahead, bad ids dropped');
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

/* the assistant: does it, says so, and can take it back */
const say = (text, more) => ACTIONS.assist({ text, ...more });
const live = db => Object.values(pages).filter(p => bare(p.parent.database_id) === bare(DB[db]) && !p.archived);
let a = await say('remind me to call Priya tomorrow');
const made = pages[bare(a.items[0].id)];
ok(txtOf(made.properties.Name) === 'Call Priya' && made.properties.Due.date.start === torontoDate(1), 'a sentence becomes a task with its day');
ok(/^Added: Call Priya, due tomorrow\.$/.test(a.text) && made.properties.Source.select.name === 'Shortcut', 'and says what it did');
a = await say('done call priya');
ok(made.properties.Status.select.name === 'Done' && a.text === 'Done: Call Priya.', 'a task is finished by name');
await ACTIONS.undoAssist({ item: a.items[0] });
ok(made.properties.Status.select.name === 'Open', 'and reopened with undo');
const before = live('tasks').length;
a = await say('done paint the boat');
ok(/No open task matches/.test(a.text) && live('tasks').length === before, 'a task that does not exist is not invented');
a = await say('call Dana tomorrow', { today: '2026-12-20' });
ok(pages[bare(a.items[0].id)].properties.Due.date.start === '2026-12-21', 'a sentence saved offline keeps its own tomorrow');
a = await say('add milk and eggs to the shopping list');
ok(a.items[0].ids.length === 2 && /Milk and Eggs added to your shopping list/.test(a.text), 'list items are added one by one');
ok((await say("what's on my shopping list")).text === 'Shopping list: Milk and Eggs.', 'and read back');
ok(!/Milk/.test((await say('what are my tasks')).text), 'list items are not counted as tasks');
await ACTIONS.undoAssist({ item: a.items[0] });
ok(/empty/.test((await say("what's on my shopping list")).text), 'undo clears the items it added');
a = await say('log water');
ok(/Drink water ticked for today/.test(a.text), 'a habit is ticked');
a = await say('log yoga');
ok(/no habit called yoga/.test(a.text), 'an unknown habit is said plainly');
await say('note: first line');
a = await say('note: second line');
await ACTIONS.undoAssist({ item: a.items[0] });
const nt = live('log').find(p => txtOf(p.properties.Name) === torontoDate());
ok(/First line$/.test(txtOf(nt.properties.Note)) && !/Second/.test(txtOf(nt.properties.Note)), 'undo removes only its own note line');
a = await say('remember that my locker combination is 12-34-56');
ok(live('info')[0].properties.Sensitive.checkbox === true && !/12-34/.test(a.text), 'a combination is saved as Sensitive and never read aloud');
a = await say('shift at EO tomorrow 9 to 5');
ok(engineCalls[engineCalls.length - 1].title === 'Shift — EO' && engineCalls[engineCalls.length - 1].end === '17:00' && a.items[0].undo, 'a shift goes on the calendar');
await ACTIONS.undoAssist({ item: a.items[0] });
ok(engineCalls[engineCalls.length - 1].action === 'dropevent' && engineCalls[engineCalls.length - 1].id === 'cal-1', 'and can be undone');
engineDown = true;
a = await say('dentist tomorrow at 3 pm');
ok(a.items[0].kind === 'task' && a.items[0].failed && /could not be reached/.test(a.text), 'with the calendar down the words are kept as a task, and it says so');
engineDown = false;
ok(/1 thing booked tomorrow: at 9:30 am, Meeting at Theo\./.test((await say("what's on tomorrow")).text), 'tomorrow is answered');
ok(/1 hour over 1 shift since Dec 24\. Payday is Jan 7/.test((await say('how many hours have I worked')).text), 'hours and payday are answered');
add(DB.certs, { Name: T('Swim Instructor Recert'), Expires: { date: { start: torontoDate(73) } }, Status: sel('Current') });
ok(/^Swim Instructor Recert expires/.test((await say('when does my swim instructor expire')).text), 'an expiry is looked up');
a = await say('buy tape\nbuy glue');
ok(a.items.length === 2, 'two lines make two things');
a = await ACTIONS.syncReminders({ text: 'Milk run\nCall Evan\n' });
ok(a.created === 2 && (await ACTIONS.syncReminders({ text: 'Milk run\nCall Evan' })).created === 0, 'Reminders come in as plain lines, once each');

/* the Database tab, past days, finished tasks */
add(DB.ref, { Name: T('Lockbox at Alderwood'), Topic: sel('Work'), Summary: { rich_text: [{ text: { content: 'Behind the pump room' } }] }, Phone: { phone_number: '416-555-0100' } });
add(DB.projects, { Name: T('Recruitment'), Stage: sel('Testing'), Status: sel('Done') });
const lib = await ACTIONS.library();
ok(lib.ref[0].name === 'Lockbox at Alderwood' && lib.ref[0].line === 'Behind the pump room' && lib.ref[0].phone, 'Reference comes with its line and phone');
ok(lib.projects.length === 1 && lib.projects[0].topic === 'Testing' && lib.certs.length === 1, 'projects and certifications are on their shelves');
ok(!/12-34/.test(JSON.stringify(lib)), 'a Sensitive value never reaches the Database tab');
const doneT = await ACTIONS.addTask({ name: 'Finished thing' });
await ACTIONS.setStatus({ id: doneT.id, status: 'Done' });
ok((await ACTIONS.doneTasks({ days: 7 })).tasks.some(t => t.name === 'Finished thing' && t.doneAt === torontoDate()), 'finished tasks are listed with the day');
const logRows = live('log').length, empty9 = await ACTIONS.logDay({ date: '2026-03-03' });
ok(empty9.note === '' && !empty9.done.length && live('log').length === logRows, 'looking at an empty day makes nothing');
const day8 = await ACTIONS.logDay({ date: '2026-12-08' });
ok(/^Long shift/.test(day8.note), 'an old note is read back');
ok((await ACTIONS.browse({ kind: 'notes' })).rows.some(r => r.day === '2026-12-08'), 'and found under Daily notes');
await ACTIONS.setDue({ id: doneT.id, due: '2027-02-01' });
ok(pages[bare(doneT.id)].properties.Due.date.start === '2027-02-01', 'a due date can be moved');

const { pageReason } = await import('../api/notion.js');
ok(/old version/.test(pageReason("<p class=\"m\">That link isn't valid here.</p>")) && /secret does not match/.test(pageReason("<p>That link isn't valid. Buttons from briefs</p>")) && /sign-in/.test(pageReason('<title>Sign in - Google Accounts</title>')) && /address is dead/.test(pageReason('<p>Sorry, unable to open the file at this time.</p>')) && /old version/.test(pageReason('<h1>The Brief</h1><p>Tap any line to change it.</p>')), 'a page from the engine is explained by its cause');

/* Siri gets bare text; the engine can push without the passcode */
const { default: handler } = await import('../api/notion.js');
const { default: push } = await import('../api/push.js');
const call = async (fn, headers, body, query = {}) => {
  const res = { h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; } };
  await fn({ method: 'POST', headers, body, query, socket: { remoteAddress: '5.5.5.5' } }, res); return res;
};
let r = await call(handler, { 'x-passcode': 'test-pass-1234' }, { action: 'assist', plain: 'yes', text: 'buy chalk' });
ok(r.code === 200 && r.body === 'Added: Buy chalk.' && /text\/plain/.test(r.h['Content-Type']), 'plain gives Siri a sentence');
r = await call(handler, { 'x-passcode': 'nope' }, { action: 'assist', plain: 'yes', text: 'buy chalk' });
ok(r.code === 401 && r.body === 'That did not work: wrong passcode.', 'a wrong passcode is said out loud, and nothing is added');
process.env.ENGINE_SECRET = 'a-long-engine-secret';
r = await call(push, { 'x-engine-secret': 'a-long-engine-secret' }, { title: 'x', kind: 'test' }, { action: 'send' });
ok(r.code === 200, 'the engine can send a notification with its own secret');
r = await call(push, { 'x-engine-secret': 'wrong' }, { title: 'x', kind: 'test' }, { action: 'send' });
ok(r.code === 401, 'a wrong secret cannot');
r = await call(push, { 'x-engine-secret': 'a-long-engine-secret' }, {}, { action: 'subscribe' });
ok(r.code === 401, 'and the secret opens nothing but sending');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
