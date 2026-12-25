/*
 * What did he mean? One sentence in, one plan out. No AI and no network.
 *
 * The app loads this to show what will happen while you type, and the server
 * imports the same file for the app, Siri and the Share Sheet, so all three
 * always read a sentence the same way.
 *
 * parse(text, { today: 'YYYY-MM-DD', habits: ['Drink water', ...] }) gives
 *   { kind: 'task',     name, due, priority, repeat, project }
 *   { kind: 'list',     list, items }
 *   { kind: 'event',    title, date, start, end, where, shift }
 *   { kind: 'habit',    name }
 *   { kind: 'complete', q }
 *   { kind: 'note',     text }
 *   { kind: 'fact',     name, value, sensitive }
 *   { kind: 'ask',      topic, q }
 *
 * Anything it isn't sure about becomes a task with the words left as they
 * were said: a task is easy to fix, a wrong calendar entry is not.
 */

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const NUMS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

const pad = n => (n < 10 ? '0' : '') + n;
const toDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const toIso = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
export const addDays = (iso, n) => { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
export function addMonths(iso, n) {
  const d = toDate(iso), day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toIso(d);
}
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
const tidy = s => String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.;])/g, '$1').trim();
const trimEnds = s => {
  let t = tidy(s), prev;
  do { prev = t; t = t.replace(/(?:^|\s)(?:on|at|by|due|from|this|before)$/i, '').replace(/[,;:\-–—.]+$/, '').replace(/^[,;:\-–—.]+\s*/, '').trim(); } while (t !== prev);
  return t;
};

/* ---------- dates ---------- */

const validDay = (y, m, d) => { const x = new Date(Date.UTC(y, m, d)); return x.getUTCMonth() === m && x.getUTCDate() === d; };

/* the date a sentence names, and the sentence without it */
export function takeDate(text, today) {
  const none = { date: '', rest: text };
  const lead = '(?:\\b(?:by|on|due|due on|due by|before|for|this)\\s+)?';
  const cut = (m, date) => ({ date, rest: tidy(text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)) });
  const dayWord = '\\b(' + DAYS.join('|') + ')\\b(?!\')';
  // "a Friday in 4 weeks" could mean two different days, so it is left alone
  if (new RegExp(dayWord, 'i').test(text) && /\bin\s+(\d+|a|an|one|two|three|four|five|six)\s+(week|month)s?\b/i.test(text)) return none;
  let m;
  if ((m = text.match(new RegExp(lead + '\\b(\\d{4})-(\\d{2})-(\\d{2})\\b', 'i')))) return cut(m, m[1] + '-' + m[2] + '-' + m[3]);
  if ((m = text.match(new RegExp(lead + '\\bthe day after tomorrow\\b|' + lead + '\\bday after tomorrow\\b', 'i')))) return cut(m, addDays(today, 2));
  if ((m = text.match(new RegExp(lead + '\\b(?:tomorrow|tmrw|tmr)\\b(?!\')', 'i')))) return cut(m, addDays(today, 1));
  if ((m = text.match(new RegExp(lead + '\\btoday\\b(?!\')', 'i')))) return cut(m, today);
  if ((m = text.match(/\btonight\b/i))) return cut(m, today);
  if ((m = text.match(/\bin\s+(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+(day|week|month)s?\b/i))) {
    const n = NUMS[m[1].toLowerCase()] || Number(m[1]);
    return cut(m, m[2].toLowerCase() === 'day' ? addDays(today, n) : m[2].toLowerCase() === 'week' ? addDays(today, n * 7) : addMonths(today, n));
  }
  // January 5 / Jan 5th 2027, 5 January / 5th of Jan
  const md = text.match(new RegExp(lead + '\\b' + MONTH_RE + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?', 'i'));
  const dm = md ? null : text.match(new RegExp(lead + '\\b(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MONTH_RE + '\\b(?:,?\\s+(\\d{4})\\b)?', 'i'));
  if (md || dm) {
    m = md || dm;
    const mon = MONTHS.indexOf((md ? m[1] : m[2]).slice(0, 3).toLowerCase()), day = Number(md ? m[2] : m[1]);
    let y = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
    if (validDay(y, mon, day)) {
      let iso = y + '-' + pad(mon + 1) + '-' + pad(day);
      if (!m[3] && iso < today) { y++; iso = y + iso.slice(4); }
      return cut(m, iso);
    }
  }
  if ((m = text.match(new RegExp('(?:\\b(?:by|on|due|before|for)\\s+)?(?:\\b(next|this)\\s+)?' + dayWord, 'i')))) {
    const now = toDate(today).getUTCDay(), want = DAYS.indexOf(m[2].toLowerCase());
    let ahead = (want - now + 7) % 7 || 7;
    // "next Friday" is the one in the following Monday-to-Sunday week
    if (/next/i.test(m[1] || '')) { const left = (7 - now) % 7; if (ahead <= left) ahead += 7; }
    return cut(m, addDays(today, ahead));
  }
  const abbr = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
  if ((m = text.match(/\b(?:by|on|due|this|next)\s+(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b\.?/i)) ||
      (m = text.match(/\b(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b\.?(?=\s*(?:$|\d|at\b|from\b))/i))) {
    const ahead = (abbr[m[1].toLowerCase()] - toDate(today).getUTCDay() + 7) % 7 || 7;
    return cut(m, addDays(today, ahead));
  }
  if ((m = text.match(new RegExp(lead + '\\bnext week\\b', 'i')))) return cut(m, addDays(today, 7));
  if ((m = text.match(/\b(?:by|on|due|before)\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b/i))) {
    const day = Number(m[1]);
    for (let i = 0; i < 3; i++) {
      const base = addMonths(today.slice(0, 8) + '01', i);
      if (!validDay(Number(base.slice(0, 4)), Number(base.slice(5, 7)) - 1, day)) continue;
      const iso = base.slice(0, 8) + pad(day);
      if (iso >= today) return cut(m, iso);
    }
  }
  return none;
}

/* ---------- times ---------- */

const T = '(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)?';
const mk = (h, m) => pad(h) + ':' + pad(m);
function hour24(h, ap, evening) {
  if (h > 23) return -1;
  if (ap === 'pm') return h < 12 ? h + 12 : h;
  if (ap === 'am') return h === 12 ? 0 : h;
  if (h > 12 || h === 0) return h;
  if (evening && h !== 12) return h + 12;
  return h >= 1 && h <= 6 ? h + 12 : h;      // 1 to 6 with no am/pm means afternoon
}

/* start and end as 24-hour HH:MM, and the sentence without them.
   loose: accept "9 to 5" with nothing else to mark it as a time */
export function takeTime(text, loose) {
  const evening = /\b(tonight|evening|dinner|party|night)\b/i.test(text);
  const t = text.replace(/\b(at\s+)?noon\b/ig, '$1' + '12 pm').replace(/\b(at\s+)?midnight\b/ig, '$1' + '12 am').replace(/\bo'?clock\b/ig, '');
  const cut = m => tidy(t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length));
  let m = t.match(new RegExp('\\b(from\\s+|at\\s+)?' + T + '\\s*(?:-|–|—|to|until|till|til)\\s*' + T + '(?![\\d%])(?!\\s*(?:st|nd|rd|th|people|weeks?|days?|months?|hours?|minutes?)\\b)', 'i'));
  if (m) {
    const ap1 = (m[4] || '').toLowerCase(), ap2 = (m[7] || '').toLowerCase();
    const h1 = Number(m[2]), h2 = Number(m[5]), m1 = Number(m[3] || 0), m2 = Number(m[6] || 0);
    const marked = m[1] || m[3] || m[6] || ap1 || ap2;
    if ((marked || loose) && h1 < 24 && h2 < 24 && m1 < 60 && m2 < 60) {
      let s, e;
      if (ap1) { s = hour24(h1, ap1); e = ap2 ? hour24(h2, ap2) : h2; if (!ap2 && h2 <= 12) { e = h2 % 12; while (e * 60 + m2 <= s * 60 + m1 && e < 24) e += 12; if (e >= 24) e -= 24; } }
      else if (ap2) { e = hour24(h2, ap2); s = hour24(h1, ap2); if (s * 60 + m1 >= e * 60 + m2) s = hour24(h1, ap2 === 'pm' ? 'am' : 'pm'); }
      else { s = hour24(h1, '', evening); e = h2 > 12 ? h2 : h2 % 12; while (e * 60 + m2 <= s * 60 + m1 && e < 24) e += 12; if (e >= 24) e -= 24; }
      return { start: mk(s, m1), end: mk(e, m2), rest: cut(m) };
    }
  }
  m = t.match(new RegExp('\\b(?:at\\s+|by\\s+|from\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)\\b', 'i'))
   || t.match(/\b(?:at\s+|by\s+|from\s+)?(\d{1,2}):(\d{2})()\b/i)
   || t.match(/\bat\s+(\d{1,2})()()(?=\s|$|,)(?!\s*(?:people|weeks?|days?|%))/i);
  if (m) {
    const h = hour24(Number(m[1]), (m[3] || '').toLowerCase(), evening), mm = Number(m[2] || 0);
    if (h >= 0 && h < 24 && mm < 60) return { start: mk(h, mm), end: '', rest: cut(m) };
  }
  return { start: '', end: '', rest: text };
}

export function clock(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return (h % 12 || 12) + (m ? ':' + pad(m) : '') + (h >= 12 ? ' pm' : ' am');
}
export function dayLabel(iso, today) {
  const n = daysBetween(today, iso);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  const d = toDate(iso);
  const wd = cap(DAYS[d.getUTCDay()]), mon = cap(MONTHS[d.getUTCMonth()]);
  if (n > 1 && n < 7) return wd + ', ' + mon + ' ' + d.getUTCDate();
  return wd.slice(0, 3) + ', ' + mon + ' ' + d.getUTCDate() + (Math.abs(n) > 180 && iso.slice(0, 4) !== today.slice(0, 4) ? ', ' + iso.slice(0, 4) : '');
}

/* ---------- matching what you said to something that exists ---------- */

const STOP = new Set(('a an and at my the to of for is it its i im me on in this that today just some glass cup bottle with done did had have has all off up ' +
  'when does do what whats how much many are was were show find look tell about list get will be expire expires expiring').split(' '));
export const words = s => String(s || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w));
const IRREGULAR = { drank: 'drink', drunk: 'drink', ate: 'eat', eaten: 'eat', ran: 'run', slept: 'sleep', swam: 'swim', took: 'take', wrote: 'write', went: 'go' };
const stem = w => { const x = IRREGULAR[w] || w; return x.replace(/(ing|ed|es|s)$/, '').slice(0, 5) || x; };
const alike = (a, b) => { const x = stem(a), y = stem(b); return x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x))); };

/* the one best match, or null when nothing fits or two fit equally well */
export function bestMatch(q, list, nameOf = x => x) {
  const want = words(q);
  if (!want.length) return null;
  let best = null, score = 0, tie = false;
  list.forEach(item => {
    const have = words(nameOf(item));
    if (!have.length) return;
    const hits = want.filter(w => have.some(h => alike(w, h))).length;
    if (hits < Math.ceil(want.length * 0.6)) return;
    const s = hits / want.length + hits / have.length;
    if (s > score + 1e-9) { best = item; score = s; tie = false; }
    else if (Math.abs(s - score) < 1e-9) tie = true;
  });
  return tie ? null : best;
}

/* ---------- the sentence itself ---------- */

const EVENT_NOUN = /\b(meeting|appointment|appt|dentist|doctor|optometrist|physio|interview|practice|game|breakfast|brunch|lunch|dinner|coffee|party|wedding|flight|reservation|training|course|class|exam|test|tour|orientation|concert|haircut|call with|zoom|teams call)\b/i;
const TASK_VERB = /^(call|email|text|message|buy|send|pay|book|make|pick up|drop off|ask|tell|check|submit|sign|print|clean|fix|order|return|renew|finish|write|reply|follow up|bring|pack|get|cancel|confirm|update|review|prepare|register|apply|wash|find)\b/i;
const SECRET = /\b(pass ?word|pass ?code|pin|combo|combination|code|sin|passport|licen[cs]e|health card|account|card number|student number)\b/i;

export function parse(input, opts = {}) {
  const today = opts.today;
  let t = tidy(String(input || '').replace(/[’‘]/g, "'").replace(/\b([ap])\.\s?m\.?(?=\W|$)/gi, '$1m'));
  t = t.replace(/^(?:(?:hey|ok|okay|um|so)[, ]+)+/i, '').replace(/^(?:can|could|will|would) you (?:please )?/i, '').replace(/^please\s+/i, '').replace(/[,\s]+please[.!]?$/i, '').trim();
  if (!t) return null;
  const bareT = t.replace(/[.!]+$/, '');
  let m;

  // 1. notes and lists say what they are up front
  if ((m = t.match(/^(?:(?:add|make|take|write)\s+(?:a\s+)?note(?:\s+(?:that|saying))?|(?:quick\s+)?note(?:\s+to\s+self)?|journal|dear diary)(?:\s*[:,-]\s*|\s+)(.+)$/is))) return { kind: 'note', text: cap(m[1].trim()) };
  m = bareT.match(/^(?:add|put|stick|throw)\s+(.+?)\s+(?:to|on|onto|in)\s+(?:my\s+|the\s+|our\s+)?([\w' -]+?)\s+list$/i);
  if (m && !/^(to-?\s?do|task)s?$/i.test(m[2])) return listOf(m[2], m[1]);
  if (m) t = m[1];
  if (!m && (m = bareT.match(/^(shopping|grocery|groceries|packing)(?:\s+list)?\s*[:,-]\s*(.+)$/i))) return listOf(m[1], m[2]);

  // a shared link is something to look at later, never a question or a date
  const url = t.match(/https?:\/\/\S+/i);
  if (url) {
    const said = trimEnds(t.replace(url[0], ' ')), host = url[0].replace(/^https?:\/\/(www\.)?/i, '').split(/[/?#]/)[0];
    return Object.assign(said ? taskOf(said, today) : { kind: 'task', name: 'Look at ' + host, due: '', priority: '', repeat: '', project: '' }, { link: url[0] });
  }

  // 2. questions
  const q = askOf(bareT);
  if (q) return q;

  // 3. "log water", "drank water", "worked out": only when it fits a real habit and says nothing else
  if (opts.habits && opts.habits.length) {
    const logged = bareT.match(/^(?:log(?:ged)?|tick(?:ed)?(?:\s+off)?|track|habit)[\s:]+(.+)$/i);
    const said = logged ? logged[1] : bareT;
    if (logged || /^(i\s+(just\s+)?)?(drank|ate|had|did|went|took|swam|ran|slept|read|walked|stretched|worked|meditated|finished|done)\b/i.test(bareT)) {
      const h = bestMatch(said.replace(/^(i\s+)?(just\s+)?(had|did|finished|done)\s+/i, ''), opts.habits);
      const extra = h ? words(said).filter(w => !/^(had|finished|did|done)$/.test(w) && !words(h).some(x => alike(w, x))).length : 1;
      if (h && (logged || !extra)) return { kind: 'habit', name: h };
      if (logged) return { kind: 'habit', name: logged[1], unknown: true };
    }
  }

  // 4. finishing a task
  if ((m = bareT.match(/^(?:mark|check off|tick off|cross off|complete|i finished|finished|i'?m done with|done with|done)[\s:]+(.+?)(?:\s+(?:as\s+)?(?:done|complete|completed|finished))?$/i))) return { kind: 'complete', q: m[1] };

  // 5. facts to keep
  if ((m = bareT.match(/^(?:remember|save|keep|store)(?:\s+(?:that|this))?\s*:?\s+(?!to\b)(.+)$/i))) {
    const kv = m[1].match(/^(.{2,80}?)\s*(?:\s(?:is|are|was)\s|=|:\s)\s*(.+)$/i);
    if (kv) { const name = cap(kv[1].replace(/^(my|the)\s+/i, '')); return { kind: 'fact', name, value: kv[2].trim(), sensitive: SECRET.test(name) }; }
    return { kind: 'note', text: cap(m[1]) };
  }

  // 6. shifts and events
  const ev = eventOf(t.replace(/[.!]+$/, ''), today);
  if (ev) return ev;

  // 7. everything else is a task
  return taskOf(t, today);
}

function listOf(name, items) {
  const n = /^(grocery|groceries|shopping)$/i.test(name.trim()) ? 'Shopping' : cap(name.trim().toLowerCase());
  return { kind: 'list', list: n, items: items.split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*;\s*/i).map(x => cap(x.replace(/^(some|more|and)\s+/i, '').trim())).filter(Boolean).slice(0, 30) };
}

function askOf(t) {
  if (/^(?:find|search)\s+(?:a|an|someone|out)\b/i.test(t)) return null;
  const lead = /^(?:what|whats|what's|when|when's|where|where's|who|who's|how|do i|did i|am i|is|are there|any|show|search|look up|tell me|brief me|read me|find my|find the|give me)\b/i;
  if (!lead.test(t) && !/\?$/.test(t)) return null;
  const s = t.replace(/\?+$/, '').trim();
  const ask = (topic, q) => ({ kind: 'ask', topic, q: q === undefined ? s : q });
  let m;
  if ((m = s.match(/\b(?:e-?mails?|mail)\b(?:\s+(?:from|about|for|on))?\s*(.*)$/i))) return ask('mail', m[1].trim());
  if (/\b(expir\w*|cert\w*|recert\w*|renew\w*|lapsed?)\b/i.test(s)) return ask('certs');
  if (/\b(weather|rain|snow|cold|warm|temperature|umbrella|jacket)\b/i.test(s)) return ask('weather');
  if (/\b(hours|pay ?day|paid|pay period)\b/i.test(s) && !/\bopen(ing)? hours\b/i.test(s)) return ask('pay');
  if (/\bhabits?\b/i.test(s)) return ask('habits');
  if ((m = s.match(/\b(shopping|grocery|groceries|packing|[\w']+)\s+list\b/i)) && !/^(to-?do|task|the|my)$/i.test(m[1])) return ask('list', listOf(m[1], 'x').list);
  if (/\b(tasks?|to-?dos?|to do|due|overdue)\b/i.test(s)) return ask('tasks');
  if (/\btomorrow\b/i.test(s)) return ask('tomorrow');
  if (/\bweek\b/i.test(s)) return ask('week');
  if (/^brief me|^read me|\b(my day|today|my brief|on my calendar|my schedule|happening|next up|whats next|what's next|coming up)\b/i.test(s)) return ask('day');
  return ask('search', words(s).join(' '));
}

function eventOf(t, today) {
  const isReminder = /^(remind me|don'?t (?:let me )?forget|i (?:need|have|want) to|todo|task)\b/i.test(t);
  if (isReminder) return null;
  const shift = /^(?:(?:add|i have|i've got|got|put)\s+(?:a|an|my)?\s*)?(?:[\w']+\s+)?shift\b/i.test(t) || /^(?:i'?m |i am |i )?work(?:ing)?\b/i.test(t);
  const told = t.match(/^(?:schedule|book|add|put|create)\s+(?:an?\s+)?(?:(?:calendar\s+)?event\s*:?\s*)?/i);
  const saysCalendar = /\b(?:in|on|to)\s+(?:my\s+|the\s+)?calendar\b/i.test(t) || /^(?:schedule|add an? (?:calendar )?event)\b/i.test(t);
  if (!shift && !saysCalendar && !told && TASK_VERB.test(t)) return null;
  let rest = t.replace(/\b(?:in|on|to)\s+(?:my\s+|the\s+)?calendar\b/i, ' ');
  const time = takeTime(rest, shift);
  const day = takeDate(time.rest, today);
  if (shift && !(time.start && time.end)) return null;
  if (!shift && !saysCalendar && !(EVENT_NOUN.test(t) && (time.start || (told && day.date)))) return null;
  if (!shift && !day.date && !time.start) return null;
  rest = day.rest;
  if (/\b(tonight)\b/i.test(t) && !day.date) day.date = today;
  let where = '';
  if (shift) {
    rest = rest.replace(/^(?:(?:add|i have|i've got|got|put)\s+)?(?:(?:a|an|my)\s+)?/i, '').replace(/\bshift\b/i, ' ').replace(/^\s*(?:i'?m |i am |i )?work(?:ing)?\b/i, ' ');
    rest = trimEnds(rest).replace(/^(?:at|for|@)\s+/i, '');
    return { kind: 'event', shift: true, title: trimEnds(rest) || 'EO', date: day.date || today, start: time.start, end: time.end, where: '' };
  }
  rest = trimEnds(rest.replace(/^(?:schedule|book|put|create|add)\s+/i, '').replace(/^(?:an?\s+)?(?:calendar\s+)?event\s*:?\s*/i, '').replace(/^(?:i have|i've got|got|there'?s)\s+/i, '').replace(/^(?:an?|my|the)\s+/i, ''));
  const w = rest.match(/^(.+?)\s+at\s+(.+)$/i);
  if (w) { rest = w[1]; where = trimEnds(w[2]); }
  if (!rest) return null;
  return { kind: 'event', shift: false, title: cap(trimEnds(rest)), date: day.date || today, start: time.start, end: time.end, where };
}

function taskOf(text, today) {
  const original = text.replace(/[.!]+$/, '');
  let t = original
    .replace(/^(?:remind me(?: to| about| that)?|don'?t (?:let me )?forget(?: to)?|remember to|i (?:need|have|want|gotta|got) to|i gotta|todo|to-?do|task|new task|add (?:a )?(?:new )?task(?: to)?|add)\s*:?\s+/i, '')
    .replace(/^to\s+/i, '');
  let priority = '', repeat = '', project = '', due = '';
  if (/\b(high priority|urgent(?:ly)?|asap)\b|!!/i.test(t)) { priority = 'High'; t = t.replace(/[,\s]*\b(high priority|urgent(?:ly)?|asap)\b[:,]?|!!+/ig, ' '); }
  else if (/\bmedium priority\b/i.test(t)) { priority = 'Medium'; t = t.replace(/[,\s]*\bmedium priority\b/i, ' '); }
  else if (/\blow priority\b/i.test(t)) { priority = 'Low'; t = t.replace(/[,\s]*\blow priority\b/i, ' '); }
  let m;
  if ((m = t.match(/\bevery\s+(day|week|month|morning|night|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i))) {
    const w = m[1].toLowerCase();
    repeat = /day$/.test(w) && w !== 'day' ? 'Weekly' : w === 'week' ? 'Weekly' : w === 'month' ? 'Monthly' : 'Daily';
    t = tidy(t.replace(m[0], ' '));
    if (DAYS.includes(w)) due = toDate(today).getUTCDay() === DAYS.indexOf(w) ? today : takeDate(w, today).date;
  } else if ((m = t.match(/[,\s]+(daily|weekly|monthly)$/i))) { repeat = cap(m[1].toLowerCase()); t = t.slice(0, m.index); }
  if ((m = t.match(/(?:^|\s)#([\w-]+)/))) { project = m[1].replace(/[-_]/g, ' '); t = t.replace(m[0], ' '); }
  const d = takeDate(tidy(t), today);
  if (d.date) { due = d.date; t = d.rest; }
  // tasks have a day but no clock time, so a time stays readable in the name
  const time = takeTime(tidy(t));
  let name = trimEnds(time.start ? time.rest : t);
  if (time.start && name) { name += ' (' + clock(time.start) + (time.end ? ' to ' + clock(time.end) : '') + ')'; if (!due) due = today; }
  if (!name) { name = trimEnds(original); due = ''; }
  return { kind: 'task', name: cap(name), due, priority, repeat, project };
}

/* what will happen, in a few words: shown while typing and read back after */
export function describe(p, today) {
  if (!p) return { label: '', text: '' };
  const when = p.date ? dayLabel(p.date, today) : '';
  const times = p.start ? clock(p.start) + (p.end ? ' to ' + clock(p.end) : '') : 'all day';
  switch (p.kind) {
    case 'task': return { label: 'New task', text: p.name, detail: [p.due && 'due ' + dayLabel(p.due, today), p.priority && p.priority.toLowerCase() + ' priority', p.repeat && 'repeats ' + p.repeat.toLowerCase(), p.project && 'in ' + p.project].filter(Boolean).join(', ') };
    case 'list': return { label: p.list + ' list', text: p.items.join(', '), detail: '' };
    case 'event': return { label: p.shift ? 'Shift on your calendar' : 'Calendar', text: p.title, detail: when + ', ' + times + (p.where ? ', at ' + p.where : '') };
    case 'habit': return { label: 'Habit', text: p.name, detail: p.unknown ? 'no habit by that name' : 'ticked for today' };
    case 'complete': return { label: 'Finish task', text: p.q, detail: '' };
    case 'note': return { label: "Today's note", text: p.text, detail: '' };
    case 'fact': return { label: 'Saved to Records', text: p.name, detail: p.sensitive ? 'hidden behind your password' : p.value };
    default: return { label: 'Question', text: { mail: 'Search your email', certs: 'Check your certifications', weather: 'Check the weather', pay: 'Hours and payday', habits: 'Today\'s habits', list: p.q + ' list', tasks: 'Your open tasks', tomorrow: 'Tomorrow', week: 'The next seven days', day: 'Your day', search: 'Search everything' }[p.topic], detail: p.topic === 'search' || p.topic === 'mail' ? p.q : '' };
  }
}
