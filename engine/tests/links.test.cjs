// node engine/tests/links.test.cjs — signed email buttons, quiet evenings, the AI cap
const load = require('./harness.cjs');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) pass++; else { fail++; console.log('FAIL', n); } };
const E = load({ ai_budget_month: '' });
const params = u => { const o = {}; new URL(u).searchParams.forEach((v, k) => { o[k] = v; }); return o; };

const link = E.signedLink('ack', 'id=' + encodeURIComponent('abc-123'));
const p = params(link);
ok(!/test-secret-123/.test(link), 'the secret is not in the link');
ok(p.action === 'ack' && p.id === 'abc-123' && p.s && p.x, 'link carries action, id, expiry and signature');
ok(E.linkStatus(p) === 'signed', 'a fresh link verifies');
ok(E.linkStatus(Object.assign({}, p, { id: 'other' })) === '', 'changing the id breaks the signature');
ok(E.linkStatus(Object.assign({}, p, { action: 'rsvp' })) === '', 'changing the action breaks it');
const old = Object.assign({}, p, { x: '20200101' });
ok(E.linkStatus(old) === '', 'editing the expiry breaks the signature');
ok(E.linkStatus({ t: 'test-secret-123', action: 'setuptriggers' }) === 'secret', 'server calls with the secret still work');
ok(E.linkStatus({ t: 'nope' }) === '', 'a wrong secret fails');
ok(E.captureAddress() === 'aidanavila63+brief@gmail.com', 'capture address');

const empty = { mustKnow: [], coverage: [], remember: [] };
ok(E.isQuietDay(empty, {}), 'nothing at all is quiet');
ok(!E.isQuietDay({ mustKnow: [{}], coverage: [], remember: [] }, {}), 'a must-know is not quiet');
ok(!E.isQuietDay({ mustKnow: [], coverage: [{ settled: false }], remember: [] }, {}), 'open coverage is not quiet');
ok(E.isQuietDay({ mustKnow: [], coverage: [{ settled: true }], remember: [] }, {}), 'settled coverage is quiet');
ok(!E.isQuietDay(empty, { hiring: [{}] }), 'hiring is never quiet');
ok(!E.isQuietDay({ mustKnow: [], coverage: [], remember: [{ line: 'x  ·  by 2000-01-01' }] }, {}), 'a deadline due now is not quiet');
ok(E.isQuietDay({ mustKnow: [], coverage: [], remember: [{ line: 'x  ·  by 2099-01-01' }] }, {}), 'a far deadline is quiet');

ok(E.aiOverBudget() === false, 'no spend this month is under the default cap');
const capped = load({ ai_budget_month: '0' });
ok(capped.aiOverBudget() === true, 'a cap of 0 blocks the AI');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
