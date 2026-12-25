/*
 * Attachment previews, loaded only when one is opened. Everything is read on
 * the phone: the file is never sent to another service.
 * readXlsx / readDocx / readCsv turn bytes into plain data; the *Html
 * functions turn that data into markup with every value escaped. Pure
 * functions, so tests/preview.test.mjs runs them in Node.
 */
import SSF from './vendor/ssf.js';

export const MAX_ROWS = 1000, MAX_COLS = 100, MAX_BYTES = 60e6;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = c => /^[0-9a-f]{6}$/i.test(c || '') ? '#' + c : '';

/* which preview suits this file; '' means none, offer to open it elsewhere */
export function kindOf(name, type) {
  const ext = (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const t = String(type || '').toLowerCase();
  if (/^(xlsx|xlsm|xltx)$/.test(ext) || (!ext && /spreadsheetml/.test(t))) return 'sheet';
  if (/^(docx|docm|dotx)$/.test(ext) || (!ext && /wordprocessingml/.test(t))) return 'doc';
  if (ext === 'pdf' || t === 'application/pdf') return 'pdf';
  if (/^(csv|tsv)$/.test(ext) || t === 'text/csv') return 'csv';
  if (/^(png|jpe?g|gif|webp|heic|heif|bmp|svg)$/.test(ext) || /^image\/(?!tiff)/.test(t)) return 'image';
  if (/^(txt|md|log|ics|json|xml|vcf)$/.test(ext) || t === 'text/plain') return 'text';
  return '';
}

/* ---- zip and xml, just enough for Office files ---- */
export async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let e = bytes.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This file is damaged or password-protected, so it can\'t be previewed.');
  const files = {}, td = new TextDecoder();
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const len = v.getUint16(p + 28, true);
    files[td.decode(bytes.subarray(p + 46, p + 46 + len)).replace(/^\//, '')] =
      { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) };
    p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  let total = 0;
  const read = async name => {
    const f = files[name];
    if (!f) return null;
    const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const raw = bytes.subarray(from, from + f.size);
    if (f.method === 0) return raw;
    if (f.method !== 8) throw new Error('This file uses a compression this preview can\'t read.');
    const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      size += value.length; total += value.length;
      if (total > MAX_BYTES) { r.cancel().catch(() => {}); throw new Error('This file is too large to preview.'); }
      parts.push(value);
    }
    const out = new Uint8Array(size); let o = 0;
    parts.forEach(x => { out.set(x, o); o += x.length; });
    return out;
  };
  return { names: Object.keys(files), read, text: async n => { const b = await read(n); return b ? td.decode(b) : ''; } };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = n => n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
const unent = s => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, c) =>
  c[0] === '#' ? point(/^#x/i.test(c) ? parseInt(c.slice(2), 16) : +c.slice(1)) : (ENT[c] || m));
/* a small tree: {n: name without its prefix, a: attributes, k: children}; text is a plain string */
export function xml(src) {
  const root = { n: '', a: {}, k: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/[^>]+>|<([^\s\/>]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.k.push(m[1]);
    else if (m[4] !== undefined) top.k.push(unent(m[4]));
    else if (m[2]) {
      const a = {};
      m[3].replace(/([^\s=\/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (x, k, d, s) => { a[k.replace(/^.*:/, '')] = unent(d !== undefined ? d : s); });
      const el = { n: m[2].replace(/^.*:/, ''), a, k: [] };
      top.k.push(el);
      if (!/\/$/.test(m[3])) stack.push(el);
    } else if (m[0][1] === '/' && stack.length > 1) stack.pop();
  }
  return root;
}
const kids = (el, n) => el ? el.k.filter(x => x.n === n) : [];
const kid = (el, n) => el ? el.k.find(x => x.n === n) : undefined;
const path = (el, ...ns) => ns.reduce((x, n) => kid(x, n), el);
const textOf = el => typeof el === 'string' ? el : el.k.map(textOf).join('');
const on = el => !!el && !/^(0|false|none|off)$/.test(el.a.val || '');

async function relsOf(zip, part) {
  const dir = part.replace(/[^/]*$/, ''), out = {};
  kids(kid(xml(await zip.text(dir + '_rels/' + part.slice(dir.length) + '.rels')), 'Relationships'), 'Relationship').forEach(r => {
    const bits = [];
    (/^\//.test(r.a.Target || '') ? r.a.Target : dir + (r.a.Target || '')).split('/').forEach(b => { if (b === '..') bits.pop(); else if (b && b !== '.') bits.push(b); });
    out[r.a.Id] = { target: bits.join('/'), type: r.a.Type || '', external: r.a.TargetMode === 'External', href: /^(https?:|mailto:)/i.test(r.a.Target || '') ? r.a.Target : '' };
  });
  return out;
}

/* ---- Excel ---- */
const INDEXED = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ');
function tinted(c, t) {
  if (!t) return c;
  return [0, 2, 4].map(i => {
    const x = parseInt(c.substr(i, 2), 16);
    return Math.max(0, Math.min(255, Math.round(t < 0 ? x * (1 + t) : x + (255 - x) * t))).toString(16).padStart(2, '0');
  }).join('');
}
function colour(el, theme) {
  if (!el) return '';
  const c = el.a.rgb ? el.a.rgb.slice(-6) : el.a.theme !== undefined ? theme[+el.a.theme] : el.a.indexed !== undefined ? INDEXED[+el.a.indexed] : '';
  return hex(c) ? tinted(c, parseFloat(el.a.tint) || 0) : '';
}
const colNo = ref => { let n = 0; for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + c - 64; } return n - 1; };
const rowNo = ref => parseInt(ref.replace(/^[A-Z]+/, ''), 10) - 1;

export async function openXlsx(bytes) {
  const zip = await unzip(bytes);
  const wbPath = zip.names.find(n => /^xl\/workbook\.xml$/i.test(n)) || zip.names.find(n => /workbook\.xml$/i.test(n));
  if (!wbPath) throw new Error('This doesn\'t look like an Excel file inside, so it can\'t be previewed.');
  const wb = kid(xml(await zip.text(wbPath)), 'workbook'), rels = await relsOf(zip, wbPath);
  const by = t => { const k = Object.keys(rels).find(id => new RegExp('/' + t + '$').test(rels[id].type)); return k ? rels[k].target : ''; };
  const date1904 = /^(1|true)$/.test((path(wb, 'workbookPr') || { a: {} }).a.date1904 || '');

  const strings = kids(kid(xml(await zip.text(by('sharedStrings'))), 'sst'), 'si').map(si =>
    si.k.map(x => x.n === 't' ? textOf(x) : x.n === 'r' ? kids(x, 't').map(textOf).join('') : '').join(''));

  // theme colours are stored dark/light first but numbered light/dark first
  const scheme = path(xml(await zip.text(by('theme'))), 'theme', 'themeElements', 'clrScheme');
  const th = scheme ? scheme.k.filter(x => x.n).map(x => { const c = x.k.find(y => y.n); return c ? (c.a.lastClr || c.a.val || '') : ''; }) : [];
  const theme = [th[1], th[0], th[3], th[2]].concat(th.slice(4));

  const st = kid(xml(await zip.text(by('styles'))), 'styleSheet'), fmts = {};
  kids(kid(st, 'numFmts'), 'numFmt').forEach(f => { fmts[f.a.numFmtId] = f.a.formatCode; });
  const fonts = kids(kid(st, 'fonts'), 'font').map(f => ({ b: on(kid(f, 'b')), i: on(kid(f, 'i')), s: on(kid(f, 'strike')), c: colour(kid(f, 'color'), theme) }));
  const fills = kids(kid(st, 'fills'), 'fill').map(f => { const p = kid(f, 'patternFill'); return p && p.a.patternType === 'solid' ? colour(kid(p, 'fgColor'), theme) : ''; });
  const styles = kids(kid(st, 'cellXfs'), 'xf').map(x => {
    const al = kid(x, 'alignment') || { a: {} }, id = +x.a.numFmtId || 0;
    return { fmt: fmts[id] !== undefined ? fmts[id] : id, font: fonts[+x.a.fontId] || {}, fill: fills[+x.a.fillId] || '', h: al.a.horizontal || '', wrap: al.a.wrapText === '1' };
  });

  const sheets = kids(kid(wb, 'sheets'), 'sheet').filter(s => !/hidden/i.test(s.a.state || '') && rels[s.a.id] && /\/worksheet$/.test(rels[s.a.id].type))
    .map(s => ({ name: s.a.name || 'Sheet', path: rels[s.a.id].target }));
  if (!sheets.length) throw new Error('There are no sheets to show in this file.');

  return {
    names: sheets.map(s => s.name),
    async sheet(i) {
      let src = await zip.text(sheets[i].path), more = false;
      const end = /<\/(?:\w+:)?row>/g; let n = 0, m;
      while ((m = end.exec(src))) if (++n > MAX_ROWS) {
        const tail = src.search(/<\/(?:\w+:)?sheetData>/);
        src = src.slice(0, m.index + m[0].length) + (tail > 0 ? src.slice(tail) : ''); more = true; break;
      }
      const ws = kid(xml(src), 'worksheet'), rows = [], hiddenRows = {}, hiddenCols = {}, widths = {};
      let lastR = -1, lastC = -1, r = -1;
      kids(kid(ws, 'cols'), 'col').forEach(c => {
        for (let k = +c.a.min - 1; k < Math.min(+c.a.max, MAX_COLS); k++) {
          if (/^(1|true)$/.test(c.a.hidden || '')) hiddenCols[k] = 1;
          if (c.a.width) widths[k] = Math.round(parseFloat(c.a.width) * 7 + 5);
        }
      });
      kids(kid(ws, 'sheetData'), 'row').forEach(row => {
        r = row.a.r ? +row.a.r - 1 : r + 1;
        if (r >= MAX_ROWS) { more = true; return; }
        if (/^(1|true)$/.test(row.a.hidden || '')) hiddenRows[r] = 1;
        const cells = rows[r] = []; let c = -1;
        kids(row, 'c').forEach(el => {
          c = el.a.r ? colNo(el.a.r) : c + 1;
          if (c >= MAX_COLS) { more = true; return; }
          const s = styles[+el.a.s || 0] || { fmt: 0, font: {}, fill: '' }, v = kid(el, 'v'), raw = v ? textOf(v) : '', t = el.a.t || 'n';
          let text = '', right = false, mid = false, ink = s.font.c || '';
          if (t === 's') text = strings[+raw] || '';
          else if (t === 'inlineStr') { const is = kid(el, 'is'); text = is ? is.k.map(x => x.n === 't' ? textOf(x) : x.n === 'r' ? kids(x, 't').map(textOf).join('') : '').join('') : ''; }
          else if (t === 'str') text = raw;
          else if (t === 'e') { text = raw; mid = true; }
          else if (t === 'b') { text = raw === '1' ? 'TRUE' : raw ? 'FALSE' : ''; mid = true; }
          else if (raw !== '') {
            right = true;
            const num = t === 'd' ? NaN : Number(raw);
            if (isNaN(num)) text = raw;
            else { try { text = SSF.format(s.fmt, num, { date1904 }); } catch (e) { text = String(num); } }
            if (num < 0 && /\[red\]/i.test(String(s.fmt))) ink = 'C00000';
          }
          if (!text && !s.fill) return;
          if (text) { lastR = Math.max(lastR, r); }
          lastC = Math.max(lastC, text ? c : -1);
          cells[c] = { text, fill: s.fill, ink, b: s.font.b, i: s.font.i, s: s.font.s, wrap: s.wrap || /\n/.test(text),
            h: /^(left|right|center)$/.test(s.h) ? s.h : s.h === 'centerContinuous' ? 'center' : right ? 'right' : mid ? 'center' : '' };
        });
      });
      const merges = kids(kid(ws, 'mergeCells'), 'mergeCell').map(x => {
        const [a, b] = String(x.a.ref || '').split(':'); return { r1: rowNo(a), c1: colNo(a), r2: rowNo(b || a), c2: colNo(b || a) };
      });
      // a title merged across the page still counts toward how wide it is
      merges.forEach(g => { const cell = (rows[g.r1] || [])[g.c1]; if (cell && cell.text) { lastC = Math.max(lastC, Math.min(g.c2, MAX_COLS - 1)); lastR = Math.max(lastR, Math.min(g.r2, MAX_ROWS - 1)); } });
      const drawing = !!kid(ws, 'drawing');
      return { name: sheets[i].name, rows, nRows: lastR + 1, nCols: lastC + 1, hiddenRows, hiddenCols, widths, merges, more, drawing };
    }
  };
}

export function sheetHtml(s) {
  if (!s.nRows) return '<div class="pvnote">' + (s.drawing ? 'This sheet only holds pictures or charts, which don\'t show here.' : 'This sheet is empty.') + '</div>';
  const cols = [], rs = [];
  for (let c = 0; c < s.nCols; c++) if (!s.hiddenCols[c]) cols.push(c);
  for (let r = 0; r < s.nRows; r++) if (!s.hiddenRows[r]) rs.push(r);
  const start = {}, covered = {};
  s.merges.forEach(g => {
    const mr = rs.filter(r => r >= g.r1 && r <= g.r2), mc = cols.filter(c => c >= g.c1 && c <= g.c2);
    if (!mr.length || !mc.length) return;
    mr.forEach(r => mc.forEach(c => { covered[r + ',' + c] = 1; }));
    start[mr[0] + ',' + mc[0]] = { rows: mr.length, cols: mc.length, cell: (s.rows[g.r1] || [])[g.c1] };
  });
  const w = cols.map(c => Math.max(28, Math.min(s.widths[c] || 69, 420)));
  let out = '<table class="pvsheet" style="width:' + (w.reduce((a, b) => a + b, 0) + 34) + 'px"><colgroup><col style="width:34px">' + w.map(x => '<col style="width:' + x + 'px">').join('') + '</colgroup>';
  rs.forEach(r => {
    out += '<tr><th>' + (r + 1) + '</th>';
    cols.forEach((c, k) => {
      const key = r + ',' + c, g = start[key];
      if (covered[key] && !g) return;
      const cell = g ? g.cell : (s.rows[r] || [])[c];
      const span = g ? (g.rows > 1 ? ' rowspan="' + g.rows + '"' : '') + (g.cols > 1 ? ' colspan="' + g.cols + '"' : '') : '';
      if (!cell) { out += '<td' + span + '></td>'; return; }
      const next = (s.rows[r] || [])[cols[k + 1]];
      const css = (cell.fill ? 'background:#' + cell.fill + ';' : '') + (cell.ink ? 'color:#' + cell.ink + ';' : '') + (cell.b ? 'font-weight:700;' : '') + (cell.i ? 'font-style:italic;' : '')
        + (cell.s ? 'text-decoration:line-through;' : '') + (cell.h ? 'text-align:' + cell.h + ';' : '');
      // as in Excel, long text runs over an empty neighbour
      const cls = cell.wrap ? 'w' : !g && !cell.h && !(next && next.text) ? 'o' : '';
      out += '<td' + span + (cls ? ' class="' + cls + '"' : '') + (css ? ' style="' + css + '"' : '') + '>' + esc(cell.text) + '</td>';
    });
    out += '</tr>';
  });
  return out + '</table>' + (s.more ? '<div class="pvnote">Only the first part is shown. Open the full file to see the rest.</div>' : '')
    + (s.drawing ? '<div class="pvnote">Pictures and charts in this sheet aren\'t shown.</div>' : '');
}

export function readCsv(text, sep) {
  text = text.replace(/^\uFEFF/, '');
  if (!sep) { const l = text.split('\n')[0]; sep = ['\t', ';', ','].sort((a, b) => l.split(b).length - l.split(a).length)[0]; }
  const rows = [[]]; let cur = '', q = false, more = false;
  const push = () => { rows[rows.length - 1].push(cur); cur = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch !== '"') cur += ch; else if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
    else if (ch === '"' && !cur) q = true;
    else if (ch === sep) push();
    else if (ch === '\n') { push(); if (rows.length >= MAX_ROWS) { more = i < text.length - 1; break; } rows.push([]); }
    else if (ch !== '\r') cur += ch;
  }
  if (cur || rows[rows.length - 1].length) push();
  if (!rows[rows.length - 1].length) rows.pop();
  const nCols = Math.min(MAX_COLS, rows.reduce((a, r) => Math.max(a, r.length), 0)), widths = {};
  for (let c = 0; c < nCols; c++) widths[c] = Math.max(50, Math.min(260, 14 + 7 * rows.slice(0, 200).reduce((a, r) => Math.max(a, (r[c] || '').length), 0)));
  return { rows: rows.map(r => r.slice(0, nCols).map(x => x ? { text: x, h: /^-?[$€£]?[\d,]*\.?\d+%?$/.test(x) ? 'right' : '' } : undefined)), nRows: rows.length, nCols, hiddenRows: {}, hiddenCols: {}, widths, merges: [], more: more || rows.some(r => r.length > MAX_COLS) };
}

/* ---- Word: the words, headings, lists, tables and pictures, not the page layout ---- */
const PIC = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
export async function docxHtml(bytes, urlFor) {
  const zip = await unzip(bytes), part = zip.names.find(n => /^word\/document\d*\.xml$/i.test(n));
  if (!part) throw new Error('This doesn\'t look like a Word file inside, so it can\'t be previewed.');
  const rels = await relsOf(zip, part), body = path(xml(await zip.text(part)), 'document', 'body');
  const names = {};
  kids(kid(xml(await zip.text('word/styles.xml')), 'styles'), 'style').forEach(s => { names[s.a.styleId] = (kid(s, 'name') || { a: {} }).a.val || ''; });
  const nums = {}, abs = {}, count = {}, numbering = kid(xml(await zip.text('word/numbering.xml')), 'numbering');
  kids(numbering, 'abstractNum').forEach(a => { abs[a.a.abstractNumId] = {}; kids(a, 'lvl').forEach(l => { abs[a.a.abstractNumId][l.a.ilvl] = (kid(l, 'numFmt') || { a: {} }).a.val; }); });
  kids(numbering, 'num').forEach(x => { nums[x.a.numId] = abs[(kid(x, 'abstractNumId') || { a: {} }).a.val] || {}; });
  const pics = {};
  for (const id of Object.keys(rels)) {
    const mime = PIC[(rels[id].target.toLowerCase().match(/\.(\w+)$/) || [])[1]];
    if (!mime || rels[id].external || !/\/image$/.test(rels[id].type) || !urlFor) continue;
    const b = await zip.read(rels[id].target);
    if (b) pics[id] = urlFor(b, mime);
  }
  const find = (el, n) => { for (const x of el.k) { if (x.n === n) return x; if (x.k) { const f = find(x, n); if (f) return f; } } return null; };
  const run = r => {
    const p = kid(r, 'rPr'), t = r.k.map(x => {
      if (x.n === 't') return esc(textOf(x));
      if (x.n === 'tab') return '&emsp;';
      if (x.n === 'br' || x.n === 'cr') return '<br>';
      if (x.n === 'noBreakHyphen') return '-';
      if (x.n === 'drawing' || x.n === 'pict') { const b = find(x, 'blip') || find(x, 'imagedata'), id = b && (b.a.embed || b.a.id); return pics[id] ? '<img src="' + esc(pics[id]) + '" alt="">' : ''; }
      if (x.n === 'AlternateContent') { const c = kid(x, 'Choice'), b = c && find(c, 'blip'); return b && pics[b.a.embed] ? '<img src="' + esc(pics[b.a.embed]) + '" alt="">' : ''; }
      return '';
    }).join('');
    if (!t || !p) return t;
    const w = (tag, s) => '<' + tag + '>' + s + '</' + tag + '>';
    let o = t;
    if (on(kid(p, 'b'))) o = w('b', o);
    if (on(kid(p, 'i'))) o = w('i', o);
    if (on(kid(p, 'u'))) o = w('u', o);
    if (on(kid(p, 'strike'))) o = w('s', o);
    return o;
  };
  const inline = el => el.k.map(x => {
    if (x.n === 'r') return run(x);
    if (x.n === 'hyperlink') { const l = rels[x.a.id], u = l && l.external ? l.href : ''; return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + inline(x) + '</a>' : inline(x); }
    if (x.n === 'ins' || x.n === 'smartTag' || x.n === 'fldSimple' || x.n === 'sdtContent') return inline(x);
    if (x.n === 'sdt') return inline(kid(x, 'sdtContent') || { k: [] });
    return '';
  }).join('');
  const block = el => el.k.map(x => {
    if (x.n === 'p') {
      const p = kid(x, 'pPr'), style = names[(kid(p, 'pStyle') || { a: {} }).a.val] || '', html = inline(x);
      const jc = (kid(p, 'jc') || { a: {} }).a.val, al = /^(center|right|end)$/.test(jc || '') ? ' style="text-align:' + (jc === 'center' ? 'center' : 'right') + '"' : '';
      const h = /^title$/i.test(style) ? 1 : +(style.match(/^heading (\d)/i) || [])[1] || 0;
      if (h) return html ? '<h' + Math.min(h, 4) + al + '>' + html + '</h' + Math.min(h, 4) + '>' : '';
      const np = kid(p, 'numPr'), id = np && (kid(np, 'numId') || { a: {} }).a.val, lvl = np ? +((kid(np, 'ilvl') || { a: {} }).a.val || 0) : 0;
      if (id && id !== '0') {
        const f = (nums[id] || {})[lvl], key = id + ':' + lvl;
        Object.keys(count).forEach(k => { const [a, b] = k.split(':'); if (a === id && +b > lvl) delete count[k]; });
        count[key] = (count[key] || 0) + 1;
        const n = count[key], mark = f === 'bullet' || !f ? '\u2022' : (/Letter/.test(f) ? String.fromCharCode((f[0] === 'u' ? 65 : 97) + (n - 1) % 26) : n) + '.';
        return '<p class="li" style="margin-left:' + (lvl * 20) + 'px"><span>' + mark + '</span><span>' + html + '</span></p>';
      }
      return '<p' + al + '>' + (html || '&nbsp;') + '</p>';
    }
    if (x.n === 'tbl') return '<div class="pvscroll"><table>' + kids(x, 'tr').map(tr => '<tr>' + kids(tr, 'tc').map(tc => {
      const span = parseInt((path(tc, 'tcPr', 'gridSpan') || { a: {} }).a.val, 10);
      return '<td' + (span > 1 ? ' colspan="' + span + '"' : '') + '>' + block(tc) + '</td>';
    }).join('') + '</tr>').join('') + '</table></div>';
    if (x.n === 'sdt') return block(kid(x, 'sdtContent') || { k: [] });
    return '';
  }).join('');
  return block(body || { k: [] }) || '<p>This document is empty.</p>';
}
