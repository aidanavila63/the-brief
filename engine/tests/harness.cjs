// Loads engine/Code.gs in Node with stand-ins for the Apps Script services,
// so the pure parts (rules, sorting decisions, the free brief) can be tested.
const fs = require('fs'), vm = require('vm'), path = require('path');
module.exports = function load(settings, opts) {
  settings = settings || {}; opts = opts || {};
  // opts.now freezes the clock; opts.code loads another copy of the engine
  const RealDate = global.Date;
  const Date = !opts.now ? RealDate : class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(opts.now); }
    static now() { return new RealDate(opts.now).getTime(); }
  };
  const props = { WEB_SECRET: 'test-secret-123', WEB_APP_URL: 'https://script.example/exec' };
  const rows = Object.keys(settings).map(k => ({ properties: {
    Name: { title: [{ plain_text: k }] }, Value: { rich_text: [{ plain_text: String(settings[k]) }] },
    'Number value': { number: settings[k] !== '' && !isNaN(Number(settings[k])) ? Number(settings[k]) : null } } }));
  const pad = n => String(n).padStart(2, '0');
  const ctx = {
    console, BigInt, Date, Math, JSON, Object, Array, String, Number, RegExp,
    Logger: { log: () => {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    Utilities: { computeHmacSha256Signature: (v, k) => Array.from(require('crypto').createHmac('sha256', k).update(v).digest()).map(b => b > 127 ? b - 256 : b),
      formatDate: (d, tz, p) => {
      const t = new Date(d.toLocaleString('en-US', { timeZone: 'America/Toronto' }));
      const M = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      const D = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      return p.replace(/yyyy|MMMM|MMM|MM|dd|EEEE|EEE|HH|H|mm|ss|h|a|d|XXX|'T'/g, x => ({
        yyyy: t.getFullYear(), MMMM: M[t.getMonth()], MMM: M[t.getMonth()].slice(0, 3), MM: pad(t.getMonth() + 1),
        dd: pad(t.getDate()), d: t.getDate(), EEEE: D[t.getDay()], EEE: D[t.getDay()].slice(0, 3),
        HH: pad(t.getHours()), H: t.getHours(), mm: pad(t.getMinutes()), ss: pad(t.getSeconds()),
        h: (t.getHours() % 12) || 12, a: t.getHours() < 12 ? 'AM' : 'PM', XXX: '-05:00', "'T'": 'T' })[x]);
    } },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200,
      getContentText: () => JSON.stringify({ results: rows, has_more: false }) }) },
    CalendarApp: { GuestStatus: { NO: 'NO', YES: 'YES', INVITED: 'INVITED' } },
    GmailApp: {}, ScriptApp: {}, MailApp: {}, HtmlService: {}, ContentService: {}
  };
  vm.createContext(ctx);
  const code = fs.readFileSync(opts.code || path.join(__dirname, '..', 'Code.gs'), 'utf8');
  vm.runInContext(code + '\n;this.__x = { describeThread, senderContext, tierOf, isNoise, isMine, sortDecision, triage, gistOf, siteIn, buildPlainBrief, threadLink, scoreThread, COVERAGE_RE, actionLink, signedLink, linkStatus, isQuietDay, aiOverBudget, captureAddress, weatherNudge, deadlineIn, meetingTimeIn, cleanBody };', ctx);
  ctx.__x.ctx = ctx;
  return ctx.__x;
};
