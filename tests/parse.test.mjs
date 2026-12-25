// node tests/parse.test.mjs — sentences as they'd be typed or dictated, and what must come out.
// "Today" is fixed to Friday 25 December 2026, so these never go stale.
import { parse, describe, bestMatch, addMonths } from '../parse.js';
const today = '2026-12-25', habits = ['Drink water', 'Work out', 'Eat breakfast'];
let pass = 0, fail = 0;
const t = (said, want) => {
  const got = parse(said, { today, habits }) || {};
  const bad = Object.keys(want).filter(k => JSON.stringify(got[k]) !== JSON.stringify(want[k]));
  if (!bad.length) pass++;
  else { fail++; console.log('FAIL', JSON.stringify(said), '\n   ', bad.map(k => k + ': want ' + JSON.stringify(want[k]) + ' got ' + JSON.stringify(got[k])).join('; ')); }
};
const task = (name, due = '', more = {}) => ({ kind: 'task', name, due, ...more });
const event = (title, date, start = '', end = '', more = {}) => ({ kind: 'event', title, date, start, end, ...more });

/* tasks */
t('Remind me to call Scott tomorrow', task('Call Scott', '2026-12-26'));
t('hey, can you remind me to call Scott tomorrow please', task('Call Scott', '2026-12-26'));
t('buy goggles by Friday', task('Buy goggles', '2027-01-01'));
t('Buy goggles', task('Buy goggles'));
t('call mom at 3 p.m.', task('Call mom (3 pm)', today));
t('call Dana tomorrow at 3', task('Call Dana (3 pm)', '2026-12-26'));
t('renew DZ licence in 3 weeks high priority', task('Renew DZ licence', '2027-01-15', { priority: 'High' }));
t('urgent: submit payroll', task('Submit payroll', '', { priority: 'High' }));
t('check AED every Monday', task('Check AED', '2026-12-28', { repeat: 'Weekly' }));
t('take vitamins every day', task('Take vitamins', '', { repeat: 'Daily' }));
t('finish the weekly report', task('Finish the weekly report', '', { repeat: '' }));
t('send invoice January 5th', task('Send invoice', '2027-01-05'));
t('send invoice 5 Jan 2028', task('Send invoice', '2028-01-05'));
t('pay visa by the 3rd', task('Pay visa', '2027-01-03'));
t('order patches #fwb', task('Order patches', '', { project: 'fwb' }));
t('book a dentist appointment', task('Book a dentist appointment'));
t('email Laura about the Friday in 4 weeks', task('Email Laura about the Friday in 4 weeks'));
t("read Friday's memo", task("Read Friday's memo"));
t('order 10 to 20 lane discs', task('Order 10 to 20 lane discs'));
t('may need new fins', task('May need new fins'));
t('sort the sun shade', task('Sort the sun shade'));
t('fix lane rope February 30', task('Fix lane rope February 30'));
t('add milk to my to-do list', task('Milk'));
t('remember to bring the whistle', task('Bring the whistle'));
t('find a new mechanic', task('Find a new mechanic'));
t('tomorrow', task('Tomorrow', ''));
t('https://www.toronto.ca/jobs/2027-01-05?x=1', task('Look at toronto.ca', '', { link: 'https://www.toronto.ca/jobs/2027-01-05?x=1' }));
t('apply here by Friday https://ofai.ca/apply', task('Apply here', '2027-01-01', { link: 'https://ofai.ca/apply' }));

/* calendar */
t('Dentist January 5 at 3 pm', event('Dentist', '2027-01-05', '15:00'));
t('dentist appointment tomorrow at 9:30 at Kipling', event('Dentist appointment', '2026-12-26', '09:30', '', { where: 'Kipling' }));
t('Meeting with Alicia Tuesday 2 to 3:30pm', event('Meeting with Alicia', '2026-12-29', '14:00', '15:30'));
t('dinner with Mom tonight at 7', event('Dinner with Mom', today, '19:00'));
t('lunch with Evan next Friday at noon', event('Lunch with Evan', '2027-01-01', '12:00'));
t('interview Monday 11 to 2pm', event('Interview', '2026-12-28', '11:00', '14:00'));
t('schedule lane rope pickup Thursday', event('Lane rope pickup', '2026-12-31'));
t('put FWB call-out on my calendar January 9 from 10 to 4', event('FWB call-out', '2027-01-09', '10:00', '16:00'));
t('shift at EO Saturday 9 to 5', event('EO', '2026-12-26', '09:00', '17:00', { shift: true }));
t('add a shift at Alderwood tomorrow 6:30am to 2pm', event('Alderwood', '2026-12-26', '06:30', '14:00', { shift: true }));
t("I'm working Sunday 10 to 6 at EO", event('EO', '2026-12-27', '10:00', '18:00', { shift: true }));
t('shift tomorrow 10pm to 6am', event('EO', '2026-12-26', '22:00', '06:00', { shift: true }));
t('cover shift for Sam', task('Cover shift for Sam'));
t('remind me to prep for the meeting tomorrow at 3', { kind: 'task', due: '2026-12-26' });

/* habits */
t('log water', { kind: 'habit', name: 'Drink water' });
t('drank water', { kind: 'habit', name: 'Drink water' });
t('I just worked out', { kind: 'habit', name: 'Work out' });
t('had breakfast', { kind: 'habit', name: 'Eat breakfast' });
t('log yoga', { kind: 'habit', unknown: true });
t('water the plants', task('Water the plants'));

/* lists, notes, facts, finishing */
t('add milk, eggs and bread to the shopping list', { kind: 'list', list: 'Shopping', items: ['Milk', 'Eggs', 'Bread'] });
t('put boots on my packing list', { kind: 'list', list: 'Packing', items: ['Boots'] });
t('groceries: rice, chicken', { kind: 'list', list: 'Shopping', items: ['Rice', 'Chicken'] });
t('note: lane 4 rope has two cracked discs', { kind: 'note', text: 'Lane 4 rope has two cracked discs' });
t('make a note that Sam starts in March', { kind: 'note', text: 'Sam starts in March' });
t('remember that my locker combination is 12-34-56', { kind: 'fact', name: 'Locker combination', value: '12-34-56', sensitive: true });
t('remember my boot size is 11', { kind: 'fact', name: 'Boot size', value: '11', sensitive: false });
t('done call Scott', { kind: 'complete', q: 'call Scott' });
t('mark send invoice as done', { kind: 'complete', q: 'send invoice' });

/* questions */
t("what's my day look like?", { kind: 'ask', topic: 'day' });
t('brief me', { kind: 'ask', topic: 'day' });
t("What's on tomorrow", { kind: 'ask', topic: 'tomorrow' });
t('what do I have this week', { kind: 'ask', topic: 'week' });
t('when does my swim instructor expire', { kind: 'ask', topic: 'certs' });
t('how many hours have I worked', { kind: 'ask', topic: 'pay' });
t('when is payday', { kind: 'ask', topic: 'pay' });
t('any email from Alicia?', { kind: 'ask', topic: 'mail', q: 'Alicia' });
t("what's on my shopping list", { kind: 'ask', topic: 'list', q: 'Shopping' });
t("what's due", { kind: 'ask', topic: 'tasks' });
t('do I need a jacket', { kind: 'ask', topic: 'weather' });
t("what's my boot size", { kind: 'ask', topic: 'search', q: 'boot size' });

const ok = (c, n) => { if (c) pass++; else { fail++; console.log('FAIL', n); } };
ok(parse('   ', { today }) === null, 'nothing said, nothing made');
ok(bestMatch('call', ['Call Scott', 'Call Dana']) === null, 'two equal matches are not guessed between');
ok(bestMatch('call scott', ['Call Scott about ropes', 'Call Dana']) === 'Call Scott about ropes', 'the right task is found');
ok(addMonths('2027-01-31', 1) === '2027-02-28', 'a month after 31 January is the end of February');
ok(/due tomorrow, high priority/.test(describe(parse('call Scott tomorrow urgent', { today }), today).detail), 'the read-back names day and priority');
ok(!/12-34/.test(JSON.stringify(describe(parse('remember my locker code is 12-34', { today }), today))), 'a code is never read back');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
