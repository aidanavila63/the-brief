// node tests/preview.test.mjs — attachment previews against small sample files (tests/files, invented data)
import fs from 'node:fs';
import { kindOf, openXlsx, sheetHtml, readCsv, docxHtml, xml, unzip, MAX_ROWS } from '../preview.js';
let pass = 0, fail = 0;
const ok = (name, c) => { if (c) pass++; else { fail++; console.log('FAIL', name); } };
const file = n => new Uint8Array(fs.readFileSync(new URL('./files/' + n, import.meta.url)));

ok('kinds', [['a.xlsx', 'application/octet-stream', 'sheet'], ['A.PDF', '', 'pdf'], ['x', 'application/pdf', 'pdf'], ['a.docx', '', 'doc'], ['a.csv', 'text/plain', 'csv'],
  ['a.heic', '', 'image'], ['a.xls', 'application/vnd.ms-excel', ''], ['a.zip', '', ''], ['a.html', 'text/html', ''], ['a.txt', '', 'text']].every(([n, t, k]) => kindOf(n, t) === k));

const book = await openXlsx(file('s.xlsx'));
ok('hidden sheet left out', book.names.join() === 'Winter schedule,Notes,Big,Blank');
const s = await book.sheet(0), h = sheetHtml(s);
ok('merged title', /colspan="6"[^>]*>Winter 2027 pool schedule/.test(h));
const row = s.rows[2].map(c => c.text);
ok('dates, times, formula, money: ' + row, row.join('|') === 'Mon, Jan 4|Etobicoke Olympium|9:00 AM|5:30 PM|8.5|$25.50');
ok('fills kept', /background:#1F4E79/i.test(h) && /background:#FFF2CC/i.test(h));
const n = await book.sheet(1), nh = sheetHtml(n);
ok('escaped', nh.includes('&lt;img src=x') && !nh.includes('<img'));
ok('rich text', n.rows[2][0].text === 'Bold & plain');
ok('negative, percent, true', n.rows[3][1].text === '(1,234.50)' && n.rows[3][1].ink === 'C00000' && n.rows[4][1].text === '12.5%' && n.rows[5][1].text === 'TRUE');
ok('hidden row and column left out', !nh.includes('secret row') && !nh.includes('hidden col') && !nh.includes('<th>7</th>'));
ok('long text runs over', /class="o"[^>]*>This long note/.test(nh));
const big = await book.sheet(2);
ok('long sheet capped and says so', big.nRows === MAX_ROWS && big.more && /Only the first part/.test(sheetHtml(big)));
ok('blank sheet', /empty/.test(sheetHtml(await book.sheet(3))));

const c = readCsv('\uFEFFName,Note\r\n"Avila, A","said ""hi""\nthere"\r\nB,$5.00\r\n');
ok('csv', c.nRows === 3 && c.rows[1][0].text === 'Avila, A' && c.rows[1][1].text === 'said "hi"\nthere' && c.rows[2][1].h === 'right');
ok('csv semicolons', readCsv('a;b;c\n1;2;3').nCols === 3);

let urls = 0; const d = await docxHtml(file('d.docx'), () => 'blob:' + (++urls));
ok('word heading, bold, escaped', d.includes('<h1>Staff memo</h1>') && d.includes('<b>bold</b>') && d.includes('&lt;script&gt;') && !d.includes('<script'));
ok('word lists', /<span>1\.<\/span><span>first/.test(d) && /<span>2\.<\/span><span>second/.test(d) && /<span>\u2022<\/span><span>dot/.test(d));
ok('word links', d.includes('href="https://example.com/a?b=1&amp;c=2"') && !/javascript:/i.test(d) && d.includes('bad link'));
ok('word table and picture', /<td><p>Site<\/p><\/td>/.test(d) && d.includes('<img src="blob:1"') && urls === 1);

ok('xml prefixes and entities', xml('<x:a r:id="1&amp;2"><x:b/>&#65;&lt;</x:a>').k[0].a.id === '1&2' && xml('<x:a>&#65;&lt;</x:a>').k[0].k[0] === 'A<');
const bad = async f => { try { await f(); return ''; } catch (e) { return e.message; } };
ok('damaged file', /preview/.test(await bad(() => openXlsx(new Uint8Array(500)))));
ok('word file named xlsx', /preview/.test(await bad(async () => openXlsx(file('d.docx')))));
ok('unzip lists files', (await unzip(file('s.xlsx'))).names.includes('xl/workbook.xml'));
console.log(pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
