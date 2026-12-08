/* The catalogue page (notes/BSWA_Prints_Static_Catalogue_Proposal.md, step 3).
 * Reads data/talks.json (tools/catalogue.py), the volunteer sheet's CSV for Reserved, and on a
 * download data/t/<code>.json plus template.docx (the BSWA transcription template, tools/portal.py). */
'use strict';

const RESERVE_TO = 'articles.transcriptions@bswa.org';
const SHEET_ID = '1191beMNRqu5wl6ZYo1ae4aoEa56mazlp1allmzvy3gM';  // the volunteer sheet (coord/apps-script/Config.gs)
const SHEET_CSV = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:csv&sheet=Talks';
const PER_PAGE = 50;
const CREDIT = 'AI transcript by Richard of Deeper Dhamma (deeperdhamma.podbean.com), used with his permission.';
const KINDS = {
  RR: 'Rains Retreat', ND: 'Nine-day retreat', RT: 'Other retreat', FN: 'Friday night talk',
  SC: 'Sutta class', WB: 'Word of the Buddha', DT: 'Other dated talk', AB: 'Undated talk'
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

let talks = [];
let reserved = { codes: new Set(), titles: new Set(), loaded: false };
let page = 0;
const $ = (id) => document.getElementById(id);

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const kindOf = (t) => t.code.slice(0, 2);

function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1] : '';
}

function hm(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? h + ' h ' + String(m).padStart(2, '0') + ' min' : m + ' min';
}

/* A small CSV reader: quoted fields, doubled quotes, newlines inside quotes. */
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

/* Reserved from the volunteer sheet: by Code once the sheet has that column, else by title and year. */
async function loadReserved() {
  try {
    const res = await fetch(SHEET_CSV, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const rows = parseCsv(await res.text());
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const ci = head.indexOf('code'), ti = head.findIndex((h) => h === 'title' || h.startsWith('title'));
    const yi = head.indexOf('year');
    const si = head.findIndex((h) => h.includes('status') || h.includes('available'));
    for (const r of rows.slice(1)) {
      const st = (si >= 0 ? r[si] : r[r.length - 1] || '').trim().toLowerCase();
      if (st !== 'reserved') continue;
      if (ci >= 0 && r[ci].trim()) reserved.codes.add(r[ci].trim());
      else if (ti >= 0) reserved.titles.add(norm(r[ti]) + '|' + (yi >= 0 ? r[yi].trim() : ''));
    }
    reserved.loaded = true;
  } catch (e) {
    const n = $('sheet-note');
    n.hidden = false;
    n.textContent = 'The list of reserved talks could not be read just now, so some talks may show as Available when they are not. ' +
      'Reload the page in a minute; if it persists, email ' + RESERVE_TO + ' before starting.';
  }
}

/* The live sheet decides; if it couldn't be read, a talk taken at the last build stays Reserved. */
const isReserved = (t) => reserved.loaded
  ? reserved.codes.has(t.code) || reserved.titles.has(norm(t.title) + '|' + t.year)
  : Boolean(t.taken);

function fillSelects() {
  const kinds = new Set(talks.map(kindOf));
  for (const k of Object.keys(KINDS)) if (kinds.has(k)) $('kind').add(new Option(KINDS[k], k));
  const years = [...new Set(talks.map((t) => t.year).filter(Boolean))].sort((a, b) => b - a);
  for (const y of years) $('year').add(new Option(y, y));
}

function filtered() {
  const words = norm($('q').value).split(' ').filter(Boolean);
  const kind = $('kind').value, year = $('year').value;
  const avail = $('avail').checked;
  return talks.filter((t) => {
    if (kind && kindOf(t) !== kind) return false;
    if (year && String(t.year) !== year) return false;
    if (avail && isReserved(t)) return false;
    if (words.length) {
      const hay = t._hay || (t._hay = norm(t.title + ' ' + t.code + ' ' + t.series_or_venue));
      return words.every((w) => hay.includes(w));
    }
    return true;
  });
}

function reserveLink(t) {
  const subject = 'Reserve ' + t.code + ': ' + t.title;
  const body = 'Hello,\n\nI would like to transcribe this talk:\n\n' + t.code + ': ' + t.title +
    (t.year ? ' (' + t.year + ')' : '') + '\n' + (t.page_url || t.audio_url || '') + '\n\nWith thanks,\n';
  return 'mailto:' + RESERVE_TO + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}

function render() {
  const list = filtered();
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  if (page >= pages) page = pages - 1;
  const shown = list.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  $('summary').textContent = list.length.toLocaleString('en-AU') + ' of ' +
    talks.length.toLocaleString('en-AU') + ' talks';
  $('talks').innerHTML = shown.map((t) => {
    const held = isReserved(t), st = held ? 'Reserved' : 'Available';
    const when = longDate(t.date) || (t.year || 'Year unknown');
    // A retreat track's title already starts with its series ("Nine-Day Retreat, April 2011 (3/19): …").
    const series = t.series_or_venue && !t.title.startsWith(t.series_or_venue) ? t.series_or_venue : '';
    const meta = [when, series, hm(t.duration)].filter(Boolean).map(esc).join(' · ');
    const acts = [];
    // Listen opens the episode page (player and download, counted in Podbean's statistics), not the bare file.
    const listen = t.page_url || t.audio_url;
    if (listen) acts.push('<a href="' + esc(listen) + '" target="_blank" rel="noopener">Listen</a>');
    if (t.has_draft) acts.push('<button type="button" data-docx="' + esc(t.code) + '">Draft (.docx)</button>');
    if (!held) acts.push('<a class="reserve" href="' + esc(reserveLink(t)) + '" target="_blank" rel="noopener">Reserve this talk</a>');
    return '<li><div><div class="title">' + esc(t.title) + '</div>' +
      '<div class="meta"><span class="code">' + esc(t.code) + '</span> · ' + meta + '</div>' +
      '<div class="status ' + st + '">' + st + '</div></div>' +
      '<div class="actions">' + acts.join('') + '</div></li>';
  }).join('');
  const nav = $('pager');
  nav.innerHTML = pages < 2 ? '' :
    '<button type="button" data-page="-1"' + (page ? '' : ' disabled') + '>Previous</button>' +
    '<span>Page ' + (page + 1) + ' of ' + pages + '</span>' +
    '<button type="button" data-page="1"' + (page < pages - 1 ? '' : ' disabled') + '>Next</button>';
}

/* ---- The .docx: the BSWA template with its body replaced, as tools/newtalks.py makes AI drafts. ---- */
let templatePromise = null;
const xmlText = (s) => esc(String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, ''));
const para = (style, text) => '<w:p><w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' +
  '<w:r><w:t xml:space="preserve">' + xmlText(text) + '</w:t></w:r></w:p>';

async function makeDocx(code) {
  templatePromise = templatePromise || fetch('template.docx').then((r) => {
    if (!r.ok) throw new Error('template ' + r.status); return r.arrayBuffer();
  });
  const [buf, t] = await Promise.all([templatePromise,
    fetch('data/t/' + encodeURIComponent(code) + '.json').then((r) => {
      if (!r.ok) throw new Error('draft ' + r.status); return r.json();
    })]);
  const zip = await JSZip.loadAsync(buf);
  const doc = await zip.file('word/document.xml').async('string');
  const date = longDate(t.date) || '[date]';
  const opening = t.venue ? 'A talk given at ' + t.venue + ', on ' + date + '.' : 'A talk given at [venue] on ' + date + '.';
  const ps = t.paragraphs && t.paragraphs.length ? t.paragraphs : [''];
  const body = [para('Title', t.title), para('Byline', 'By Ajahn Brahm'), para('Openingline', opening),
    para('FirstParagraph', ps[0])].concat(ps.slice(1).map((p) => para('BodyText', p))).join('');
  const start = doc.indexOf('<w:body>') + '<w:body>'.length, end = doc.indexOf('<w:sectPr');
  if (start < 8 || end < start) throw new Error('template layout');
  zip.file('word/document.xml', doc.slice(0, start) + body + doc.slice(end));
  // The footer, small, under the page number: the talk's code (the transcriber's guide, 'Sending it back'),
  // and Richard's credit (decision 3) on his drafts.
  const small = (text) => '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' +
    '<w:r><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve">' + xmlText(text) +
    '</w:t></w:r></w:p>';
  const ftr = await zip.file('word/footer1.xml').async('string');
  if (ftr.indexOf('</w:ftr>') < 0) throw new Error('template footer');
  zip.file('word/footer1.xml', ftr.replace('</w:ftr>', small('Catalogue code: ' + t.code) +
    (t.source === 'deeperdhamma' ? small(CREDIT) : '') + '</w:ftr>'));
  const core = await zip.file('docProps/core.xml').async('string');
  zip.file('docProps/core.xml', core.replace(/<dc:title>[^<]*<\/dc:title>|<dc:title\s*\/>/,
    '<dc:title>' + xmlText(t.title) + '</dc:title>'));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (t.file || code) + '_Transcript-AI.docx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.page) { page += Number(b.dataset.page); render(); window.scrollTo(0, 0); return; }
  if (b.dataset.docx) {
    const label = b.textContent;
    b.disabled = true; b.textContent = 'Preparing…';
    try { await makeDocx(b.dataset.docx); }
    catch (err) { alert('The draft could not be made just now (' + err.message + '). Please try again, or email ' + RESERVE_TO + '.'); }
    finally { b.disabled = false; b.textContent = label; }
  }
});

for (const id of ['q', 'kind', 'year', 'avail']) {
  $(id).addEventListener(id === 'q' ? 'input' : 'change', () => { page = 0; render(); });
}

(async function start() {
  try {
    const [list] = await Promise.all([fetch('data/talks.json').then((r) => r.json()), loadReserved()]);
    talks = list;
  } catch (e) {
    $('summary').textContent = 'The list could not be loaded. Please reload the page.';
    return;
  }
  fillSelects();
  render();
})();
