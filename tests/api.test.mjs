// node tests/api.test.mjs — server checks that need no Notion connection
process.env.APP_PASSCODE = 'test-pass-1234';
process.env.NOTION_TOKEN = 'x';
const { nextDueDate } = await import('../api/notion.js');
const { checkAuth, sessionCookie, torontoDate, guessGate } = await import('../api/_lib.js');
let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.log('FAIL', name); } };

const today = torontoDate();
ok(nextDueDate('2020-01-01', 'Weekly') > today, 'weekly repeat from an old due date lands after today');
ok(nextDueDate('', 'Daily') > today, 'daily repeat with no due date lands after today');
ok(nextDueDate(torontoDate(10), 'Monthly') > torontoDate(10), 'future due date moves forward by a month');

const req = (h = {}, q = {}) => ({ headers: h, query: q, socket: { remoteAddress: '1.2.3.' + Math.floor(Math.random() * 200) } });
ok(checkAuth(req({ 'x-passcode': 'test-pass-1234' })) === null, 'right passcode header passes');
ok((checkAuth(req({ 'x-passcode': 'nope' })) || [])[0] === 401, 'wrong passcode refused');
ok((checkAuth(req({}, { k: 'test-pass-1234' })) || [])[0] === 401, '?k= refused unless allowed');
ok(checkAuth(req({}, { k: 'test-pass-1234' }), { allowQueryKey: true }) === null, '?k= allowed for push');
const cookie = sessionCookie(false).split(';')[0];
ok(checkAuth(req({ cookie })) === null, 'session cookie passes');
ok((checkAuth(req({ cookie: 'brief_session=forged' })) || [])[0] === 401, 'forged cookie refused');
ok(/HttpOnly/.test(sessionCookie(false)) && /Max-Age=0/.test(sessionCookie(true)), 'cookie is HttpOnly, logout clears it');

const gr = { headers: { 'x-forwarded-for': '9.9.9.9' } };
for (let i = 0; i < 5; i++) guessGate(gr, 'sensitive', 5).miss();
ok(guessGate(gr, 'sensitive', 5).blocked, 'five wrong Sensitive passwords lock that for a while');
ok(checkAuth(Object.assign({}, gr, { headers: Object.assign({ 'x-passcode': 'test-pass-1234' }, gr.headers) })) === null, '...without locking you out of the app');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
