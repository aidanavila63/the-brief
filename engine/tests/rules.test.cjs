// node engine/tests/rules.test.cjs — checks the free brief's rules and the
// sorter against real inbox threads. Exit code 1 on any mismatch.
const load = require('./harness.cjs');
const fixtures = require('./inbox-fixtures.cjs');
const x = load({});
const ctx = x.senderContext();
const TAB = { P: 'primary', U: 'updates', S: 'social', R: 'promotions' };
let fail = 0, pass = 0;
const now = Date.now();
fixtures.forEach((f, i) => {
  const raw = { id: (0x1a2000000000000n + BigInt(i)).toString(16), subject: f.subject, from: f.from, to: f.to || '', cc: f.cc || '',
    body: f.body || '', tab: TAB[f.tab] || 'primary', count: 1, unread: true,
    mineInThread: /aidanavila/.test(f.from) };
  const m = x.describeThread(raw, ctx);
  m._firstMs = now - (f.ageDays || 0) * 86400000;
  const noise = x.isNoise(m);
  const t = x.tierOf(m);
  const got = noise ? 'noise' : (t.coverage ? 'coverage' : (t.tier || 'noise'));
  const d = x.sortDecision(m, { now });
  const gotSort = d.skip ? (d.skip === 'no rule' ? 'none' : 'skip') : d.label;
  const okBrief = got === f.brief;
  const okSort = gotSort === f.sort && (f.archive === undefined || d.archive === f.archive);
  const okSite = !f.site || t.site === f.site;
  if (okBrief && okSort && okSite) pass++;
  else {
    fail++;
    console.log('MISMATCH', JSON.stringify(f.subject).slice(0, 70));
    if (!okBrief) console.log('   brief: want', f.brief, 'got', got, '(' + (noise || t.why) + ')',
      { work: m.work, vip: m.vip, bulk: m.bulk, direct: m.direct, automated: m.automated });
    if (!okSort) console.log('   sort: want', f.sort, f.archive, 'got', gotSort, d.archive, d.skip || '');
    if (!okSite) console.log('   site: want', f.site, 'got', t.site);
  }
});
// gist extraction
const g = x.gistOf('Hi Aidan,\n\nCould you take a look at the lane ropes at Gus Ryder this week? They are tangled.\n\nOn Mon, Dec 7 Chris wrote:\n> old', 'Lane ropes');
if (g !== 'Could you take a look at the lane ropes at Gus Ryder this week?') { fail++; console.log('gist wrong:', g); } else pass++;
// the City sends as First.Last@, the setting holds firstlast@
if (!x.isMine('Aidan.Avila@toronto.ca', ctx) || x.isMine('alicia.martinez@toronto.ca', ctx) || x.isMine('', ctx)) { fail++; console.log('own address with a dot not recognised'); } else pass++;
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
