// node engine/tests/december.test.cjs [path to another Code.gs]
// Emails the rules got wrong between 9 and 30 December 2026, with the clock
// frozen at the 30 December morning brief. Bodies are shortened.
process.env.TZ = 'America/Toronto';
const load = require('./harness.cjs');
const x = load({}, { now: '2026-12-30T07:03:00-05:00', code: process.argv[2] });
const ctx = x.senderContext(), E = x.ctx;
const G = 'aidanavila63@gmail.com', W = 'Aidan.Avila@toronto.ca';
let pass = 0, fail = 0;
const is = (got, want, name) => { if (got === want) pass++; else { fail++; console.log('FAIL ' + name + ': want ' + want + ', got ' + got); } };
const mail = (from, subject, body, o) => {
  o = o || {};
  const m = x.describeThread({ id: '1a2b', from, subject, body, to: o.to === undefined ? G : o.to, cc: o.cc, tab: o.tab, count: o.count || 1,
    dateMs: new Date(o.at || '2026-12-29T15:00:00-05:00').getTime(), mineInThread: o.mine, listUnsub: o.list, autoSubmitted: o.auto }, ctx);
  m._firstMs = m.dateMs;
  return m;
};
const tier = m => x.isNoise(m) ? 'noise' : (x.tierOf(m).tier || 'none');
const sort = m => { const d = x.sortDecision(m); return d.skip ? 'skip' : d.label + (d.archive ? '' : ' kept'); };
const due = (s, at) => x.deadlineIn(s, new Date(at).getTime());

/* deadlines */
is(due('Winter 2027 Staffing. Reply by December 27', '2026-12-27T10:22:00-05:00'), '', 'a date gone by is not next year');
is(due('incomplete tasks which was due on December 4', '2026-12-09T10:00:00-05:00'), '', 'already late when it was sent');
is(due('payment due January 12', '2026-12-29T10:00:00-05:00'), '2027-01-12', 'over new year');
is(due('due Dec 30', '2026-12-29T10:00:00-05:00'), '2026-12-30', 'due today is today');
is(due('Summary 12 of the plan, starting August 2026', '2026-12-29T10:00:00-05:00'), '', 'no dates inside words or years');
is(due('Set on Jan 2, please reply by January 9', '2026-12-29T10:00:00-05:00'), '2027-01-09', 'the "by" date wins');
is(due('need it by month end', '2026-12-29T10:00:00-05:00'), '', '"by month" is not by Monday');
is(due('reply by tomorrow', '2026-12-28T20:39:00-05:00'), '', 'yesterday\'s tomorrow');
is(due('reply by Friday', '2026-12-29T10:00:00-05:00'), '2027-01-01', 'by Friday');

/* meetings */
const meet = (s, at) => { const r = x.meetingTimeIn(s, new Date(at).getTime()); return r ? r.label.replace(/\u2013.*/, '') : 'none'; };
is(meet('Zoom meeting tomorrow at 7:30pm', '2026-12-29T22:00:00-05:00'), 'Wed 30 Dec, 7:30pm', 'tomorrow is the sender\'s');
is(meet('Meeting December 11 at 12:45pm', '2026-12-10T10:00:00-05:00'), 'none', 'a past meeting is not next year');

/* what someone wrote, not what they quoted */
const wrapped = 'Confirmed, thanks!\n\nOn Thu, Dec 10, 2026 at 2:31 PM Another Guard <\nsomeone.with.a.long.address@gmail.com> wrote:\n\n> can you please confirm by Friday?';
is(x.gistOf(wrapped, ''), 'Confirmed, thanks!', 'wrapped quote line, gist');
is(x.cleanBody(wrapped), 'Confirmed, thanks!', 'wrapped quote line, reader');
is(tier(mail('pal@gmail.com', 'Re: Friday', 'Great!\n\nOn Mon, Dec 28, 2026 at 9:00 AM Aidan Avila <' + G + '> wrote:\n> could you send me the form?', { mine: true })), 'Good to see', 'your own question quoted back');

/* coverage */
const cov = (s, b, o) => { const t = x.tierOf(mail('Coworker <coworker@example.com>', s, b, Object.assign({ to: 'supervisor@toronto.ca', cc: W }, o))); return !t.tier ? 'closed' : t.coverage ? 'open' : t.tier; };
is(cov('EO LG Coverage Tonight', 'Looking for lifeguard coverage tonight. Due to the urgency, the first to respond gets it.', { at: '2026-12-28T14:32:00-05:00' }), 'closed', 'tonight, two days ago');
is(cov('EO LG Coverage Tonight', 'Looking for lifeguard coverage tonight.', { at: '2026-12-30T06:32:00-05:00' }), 'open', 'tonight, sent today');
is(cov('Re: Urgent Shift Coverage Request – December 30', 'Shift has been covered, thanks!', { count: 5 }), 'closed', 'covered');
is(cov('Re: Urgent Shift Coverage Request – December 30', 'Shift has not been covered yet', { count: 5 }), 'open', 'not covered');
is(cov('LG Relief needed for Friday January 8 at EO', 'I am looking for LG relief from 11:30-2pm.'), 'open', '"relief needed" is coverage');
is(cov('EO PIC Shift Coverage Thursday/Friday', 'Reply by tomorrow at noon.', { at: '2026-12-28T20:39:00-05:00' }), 'open', 'Thursday/Friday still ahead');
is(mail('pal@gmail.com', 'Podcast', 'Discover the best trails while recovering').coverage, false, 'discover / recovering');

/* must know, or not */
is(tier(mail('Coworker <coworker@toronto.ca>', 'Automatic reply: Re: Quest 2 Learning Pathway Compliance', 'I am currently out of the office.')), 'noise', 'out of office');
is(tier(mail('Vercel <account@vercel.com>', 'Your Vercel security code: 000000', 'This code expires in 5 minutes.')), 'noise', 'security code');
is(tier(mail('offers@m.popeyes.com', '000000 is your Popeyes login code', 'Welcome')), 'noise', 'login code');
const ack = mail('noreply@example.ca', 'Thank you for submitting your job application to the City of Example', 'We have received your application and will be reviewing it shortly. Only candidates to be interviewed will be contacted.', { tab: 'updates' });
is(ack.hiring, false, 'application receipt is not hiring news');
is(mail('hr@example.ca', 'Thank you for applying', 'We would like to invite you to an interview.').hiring, true, 'an invitation inside a thank-you still is');
is(mail('recruitment@toronto.ca', 'Toronto Fire Services — invitation to interview', 'We invite you to an interview.').hiring, true, 'Toronto Fire still is');
const panel = mail('coordinator@toronto.ca', 'RE: Spring 2027 new hire interviews - reminder for Tuesday December 29 and Wednesday December 30', 'Friendly reminder for new hire interviews.', { cc: W });
is(panel.hiring, false, 'interviews you help run'); is(tier(panel), 'Must know', '…are still must know');
is(tier(mail('supervisor@toronto.ca', 'Your certification', 'Your NLS certification expires soon, please renew.', { to: W })), 'Must know', 'work renewal is not a bill');
is(tier(mail('info@smallgarage.ca', 'Re: Booking', 'Could you drop it off Friday?', { mine: true })), 'Must know', 'info@ answering you');
is(/asks/.test(x.tierOf(mail('supervisor@toronto.ca', 'Winter schedule', 'Can you send me your availability?', { to: W })).why), true, 'work question can become a Reply-to task');

/* sorting */
is(sort(mail('customerexperience@davidstea.com', 'Explore our new arrivals', '', { tab: 'promotions', list: 'x' })), 'Db/Promos', 'davidstea is not EA Games');
is(sort(mail('info@mailer.netflix.com', 'New on Netflix', '', { tab: 'updates', list: 'x' })), 'Db/Updates', 'netflix is not X');
is(sort(mail('news@ea.com', 'Your season', '', { tab: 'updates', list: 'x' })), 'Db/Games', 'EA still is');
is(sort(mail('no-reply@accounts.google.com', 'Security alert', '', { tab: 'updates' })), 'skip', 'security alerts stay in the inbox');
is(sort(mail('customerupdate@e.ctfs.com', 'Spend $50, Get $10 Bonus CT Money', '', { tab: 'promotions', list: 'x' })), 'Db/Promos', 'bank flyer is a promo');
is(sort(mail('statements@bank.ctfs.com', 'Your Triangle Mastercard eStatement is Ready to view', '', { tab: 'updates', list: 'x' })), 'Db/Banking kept', 'statement stays');
is(sort(mail('uber@uber.com', 'Aidan, want 40% off your next 2 trips?', '', { tab: 'updates', list: 'x' })), 'Db/Updates', 'an offer is not a receipt');
is(sort(mail('service@intl.paypal.com', 'Starbucks Coffee Com...: $30.00 CAD', '', { tab: 'updates' })), 'Db/Receipts', 'PayPal still is');

/* waiting on: one Gmail call, names with commas */
const msg = (from, to, body) => ({ getFrom: () => from, getTo: () => to, getCc: () => '', getPlainBody: () => body, getDate: () => new Date('2026-12-20T10:00:00-05:00'), getHeader: () => '', getSubject: () => '' });
const th = (id, subject, list) => ({ getId: () => id, getFirstMessageSubject: () => subject, isUnread: () => false, getMessages: () => { E.single = (E.single || 0) + 1; return list; }, list });
let q = '', pushes = [];
E.GmailApp.search = s => { q = s; return E.found; };
E.GmailApp.getMessagesForThreads = l => l.map(t => t.list);
E.GmailApp.getThreadById = () => null;
E.found = [th('1a', 'Form', [msg(G, '"Smith, Pat" <pat@toronto.ca>', 'Did you get the form?')]),
           th('1b', 'Thanks', [msg(G, 'b@x.ca', 'Thanks a lot.\n\nOn Sat, Dec 19, 2026 at 11:53 AM A Club Admin With Quite A Long Display Name <\nadmin.with.long.address@example.com> wrote:\n> can you check?')])];
const w = x.ctx.waitingOn('2026-12-30');
is(w.length, 1, 'only the thread where you asked'); is((w[0] || {}).who, 'Smith, Pat', 'full name'); is(E.single || 0, 0, 'read in one call');
is(q.indexOf('-to:' + G) !== -1, true, 'the briefs themselves are left out');

/* hiring pushes: a second message in the thread counts, a re-read doesn't */
E.pushApp = (t, s) => pushes.push(s);
const h1 = msg('hr@example.ca', G, 'You are invited to an interview.');
E.found = [th('2a', 'Interview', [h1])];
const again = () => { vm.runInContext('typeof HOURLY !== "undefined" && Object.keys(HOURLY).forEach(k => delete HOURLY[k])', E); E.hiringWatch(); };
const vm = require('vm');
again(); again(); is(pushes.length, 1, 'one push for one message');
E.found = [th('2a', 'Interview', [h1, h1])]; again(); is(pushes.length, 2, 'and one for the next');

/* the register: an open item shows the newest message, and never moves down */
const writes = [];
const row = { id: 'r1', created_time: '2026-12-29T12:00:00Z', properties: { Name: { title: [{ plain_text: 'n' }] }, ThreadId: { rich_text: [{ plain_text: '3a' }] },
  Status: { select: { name: 'Open' } }, Tier: { select: { name: 'Must know' } }, MsgCount: { number: 1 } } };
E.notion = (p, m, b) => { if (m === 'patch') writes.push(b.properties); return { results: [row], has_more: false }; };
E.reclassifyOpenAttention = () => 0;
const c = { id: '3a', subject: 'n', tier: 'Remember', why: 'w', gist: 'new line', count: 2, dateMs: Date.now() };
E.syncAttention([c], []);
is(writes.length, 1, 'open item refreshed'); is(!!(writes[0] || {}).Gist && !(writes[0] || {}).Tier, true, 'new line, same tier');
writes.length = 0; E.syncAttention([Object.assign({}, c, { count: 1 })], []); is(writes.length, 0, 'nothing new, no write');

/* the backlog cleaner leaves starred mail alone; settled items close themselves */
const filed = [];
let served = false;
E.GmailApp.search = s => { if (served || !/category:promotions/.test(s)) return []; served = true; return E.found; };
E.GmailApp.getUserLabelByName = () => ({ addToThreads: () => {} });
E.GmailApp.moveThreadsToArchive = l => l.forEach(t => filed.push(t.getId()));
E.ScriptApp.getProjectTriggers = () => [];
const promo = msg('shop@store.example', G, 'Sale');
E.found = [Object.assign(th('4a', 'Sale', [promo]), { hasStarredMessages: () => true }), Object.assign(th('4b', 'Sale', [promo]), { hasStarredMessages: () => false })];
E.sortBacklog();
is(filed.join(), '4b', 'backlog keeps starred mail');
writes.length = 0; E.syncAttention([Object.assign({}, c, { tier: null })], []);
is(((writes[0] || {}).Status || { select: {} }).select.name, 'Expired', 'a settled thread closes its item');

/* mail waits a day; every brief from before today is filed */
const P = E.PropertiesService.getScriptProperties(), nowS = Math.floor(new Date('2026-12-30T07:03:00-05:00') / 1000);
const old = msg('shop@store.example', G, 'Sale'), recent = Object.assign({}, old, { getDate: () => new Date('2026-12-30T01:00:00-05:00') });
const qs = [];
const brief = (id, subject, at) => Object.assign(th(id, subject, []), { getLastMessageDate: () => new Date(at) });
filed.length = 0;
E.recordSort = () => {}; E.hiringWatch = () => {}; E.refreshTodayEvents = () => {}; E.captureForwarded = () => {};
P.setProperty('SORT_FIRST_DONE', '1'); P.setProperty('SORT_LAST_EPOCH', String(nowS - 3600));
E.GmailApp.search = s => {
  qs.push(s);
  if (/subject:Tomorrow/.test(s)) return [brief('b1', 'Today · Wed Dec 30 — x', '2026-12-30T07:00:00-05:00'), brief('b2', 'Tomorrow · Wed Dec 30 — x', '2026-12-29T19:04:00-05:00'),
    brief('b3', 'Today · Tue Dec 29 — x', '2026-12-29T07:03:00-05:00'), brief('b4', 'Today I ran', '2026-12-01T07:03:00-05:00')];
  if (/is:starred|Db.Kept|category:(social|updates|forums)/.test(s)) return [];
  return [th('5a', 'Sale', [old]), th('5b', 'Sale', [old, recent])];
};
E.sortInbox();
is(qs[0], 'in:inbox after:' + (nowS - 3600 - 600 - 86400) + ' before:' + (nowS - 86400), 'reads the hour that just turned a day old');
is(filed.join(), '5a,b2,b3', 'day-old mail and earlier briefs filed; new reply and today\'s brief stay');
filed.length = 0; E.sortInbox();
is(filed.join(), '5a', 'briefs are only looked for once a day');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
