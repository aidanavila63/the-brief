const DB = {
  tasks:    'e90568360c41485ca061af857a70d99b',
  habits:   '509ae70085b34dd59ed9f837ae81dfd5',
  log:      '65a7f29ecc53480eb8277fd935b755b0',
  briefs:   'fa3fdf50ea6948bc88acb69d4593fe37',
  certs:    '31d959751d9e446da35500e9b7e5c8a6',
  settings: 'ccce8886191f44b2b85f5a4ebe6b33a3',
  info:     '81dd4d3f7a9847a1bdddc6d0d5650f77',
  today:    'c82bdcc406554a0eb6e85c2b64e30817',
  ref:      '705df48ddb7a4b5d8b6a87f2c80ad86f',
  projects: 'c01697fbe5784814b1e5f59f75a0c951'
};

const PROJECT_STAGES = ['Not started','Applied','Screening','Testing','Interview','References','Medical','Offer','In progress','Blocked','Closed'];

const REF_TOPICS  = ['Medical','Fishing','Vehicle','Home','Work','Training','Finance','Other'];
const INFO_CATS   = ['IDs & numbers','Work','Contacts','Health','Vehicle','Home','Other'];

/*
 * New settings this project needs, with sensible defaults — created lazily
 * by config() the first time Settings loads if the row doesn't already
 * exist in Notion, rather than requiring a one-time manual seed. Add a new
 * setting by adding a line here; it'll just appear next time Settings loads.
 */
const DEFAULT_SETTINGS = {
  primary_site:        { value: 'Etobicoke Olympium', about: 'Coverage sorts this site to the top of the list' },
  task_sort:           { value: 'oldest', about: 'How the Tasks Open list orders — oldest, newest, by due date, or by priority' },
  task_archive_days:   { number: 14, about: "Days after a task is marked Done before it's archived out of Notion" },
  quiet_hours_start:   { value: '22:00', about: 'No push notifications sent from this time onward' },
  quiet_hours_end:     { value: '07:00', about: 'Push notifications resume at this time' },
  brief_morning_time:  { value: '07:00', about: 'When the morning brief sends. Saving here reschedules the engine automatically if it\'s connected (see the Schedule note below) — otherwise re-run setUpTriggers by hand in Apps Script' },
  brief_evening_time:  { value: '19:00', about: 'When the evening brief sends. Same as brief_morning_time' },
  sort_time:           { value: '06:00', about: 'When the inbox gets sorted each morning. Same as brief_morning_time' },
  weekly_review_time:  { value: '20:00', about: 'When the Sunday weekly review runs. Same as brief_morning_time' },
  brief_labels:        { value: 'Db/Jobs/Shifts, Db/Banking', about: 'Gmail labels the brief still reads even after sorting archives them, comma separated — exact label names as they appear in Gmail' }
};

// Saving one of these can reschedule the engine automatically — see setSetting()
const SCHEDULE_SETTING_NAMES = ['brief_morning_time', 'brief_evening_time', 'sort_time', 'weekly_review_time'];

const bare = s => String(s || '').replace(/-/g, '');
const txt = p => {
  if (!p) return '';
  return (p.title || p.rich_text || []).map(t => t.plain_text || '').join('');
};
const sel = p => ((p || {}).select || {}).name || '';
const msel = p => ((p || {}).multi_select || []).map(o => o.name);
const dat = p => ((p || {}).date || {}).start || '';
const firstImageUrl = p => {
  const files = (p || {}).files || [];
  if (!files.length) return '';
  const f = files[0];
  if (!/\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(String(f.name || ''))) return '';
  return (f.file && f.file.url) || (f.external && f.external.url) || '';
};

async function notion(path, method = 'GET', body, version) {
  const res = await fetch('https://api.notion.com/v1/' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + process.env.NOTION_TOKEN,
      'Notion-Version': version || '2022-06-28',
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await res.json();
  if (!res.ok) throw new Error('Notion ' + res.status + ': ' + (json.message || ''));
  return json;
}

/*
 * File uploads are a newer Notion API surface than everything else in this
 * file. Scoping the newer version to just these three calls, rather than
 * bumping the shared default, avoids touching the database-query endpoints
 * elsewhere that would need a bigger migration under it. Shared by every
 * page that can attach a file (Reference, Info) — one implementation, one
 * place to fix if Notion ever changes how this works.
 */
async function attachFile(pageId, fileName, fileType, fileData) {
  const FILE_API_VERSION = '2026-03-11';
  const buffer = Buffer.from(String(fileData), 'base64');
  const MAX_BYTES = 4_000_000; // headroom under Vercel's fixed 4.5MB request limit post-decode
  if (buffer.length > MAX_BYTES) {
    throw new Error('too big to upload from here (about 3MB max) — add it directly in Notion instead');
  }
  const created = await notion('file_uploads', 'POST', {
    filename: String(fileName || 'upload').slice(0, 200),
    content_type: fileType || 'application/octet-stream'
  }, FILE_API_VERSION);

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: fileType || 'application/octet-stream' }), fileName || 'upload');
  const sendRes = await fetch(`https://api.notion.com/v1/file_uploads/${created.id}/send`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + process.env.NOTION_TOKEN,
      'Notion-Version': FILE_API_VERSION
    },
    body: form
  });
  if (!sendRes.ok) {
    const errJson = await sendRes.json().catch(() => ({}));
    throw new Error(errJson.message || ('Notion ' + sendRes.status));
  }

  await notion('pages/' + pageId, 'PATCH', {
    properties: {
      Files: { files: [{ type: 'file_upload', file_upload: { id: created.id }, name: String(fileName || 'upload').slice(0, 200) }] }
    }
  }, FILE_API_VERSION);
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

async function findOrCreateLogRow(date) {
  const q = await notion(`databases/${DB.log}/query`, 'POST', {
    filter: { property: 'Name', title: { equals: date } }, page_size: 1
  });
  if (q.results.length) return q.results[0];
  return notion('pages', 'POST', {
    parent: { database_id: DB.log },
    properties: {
      Name: { title: [{ text: { content: date } }] },
      Day:  { date: { start: date } }
    }
  });
}

/* expiry is the certified date plus the validity period */
function expiryOf(certified, months) {
  if (!certified) return '';
  const d = new Date(certified + 'T12:00:00');
  d.setMonth(d.getMonth() + (Number(months) || 24));
  return d.toISOString().slice(0, 10);
}

function nextDueDate(currentDue, repeat) {
  const base = currentDue ? new Date(currentDue + 'T12:00:00') : new Date();
  if (repeat === 'Daily') base.setDate(base.getDate() + 1);
  else if (repeat === 'Weekly') base.setDate(base.getDate() + 7);
  else if (repeat === 'Monthly') base.setMonth(base.getMonth() + 1);
  return base.toISOString().slice(0, 10);
}

/*
 * Same running-total row the engine's own trackSpend() writes to
 * (ai_spend_month in Settings) — reused here rather than starting a second,
 * separate counter, since a follow-up draft is genuinely the same kind of
 * spend as a brief-writing call, just triggered from the app instead of a
 * scheduled trigger.
 */
async function trackAppSpend(cost) {
  if (!cost) return null;
  const monthKey = new Date().toISOString().slice(0, 7);
  try {
    const r = await notion(`databases/${DB.settings}/query`, 'POST', {
      filter: { property: 'Name', title: { equals: 'ai_spend_month' } }, page_size: 1
    });
    let total = cost;
    if (r.results.length) {
      const p = r.results[0];
      const storedMonth = txt(p.properties.Value);
      const storedTotal = (p.properties['Number value'] || {}).number || 0;
      total = (storedMonth === monthKey ? storedTotal : 0) + cost;
      await notion('pages/' + p.id, 'PATCH', { properties: {
        Value: { rich_text: [{ text: { content: monthKey } }] },
        'Number value': { number: total }
      }});
    } else {
      await notion('pages', 'POST', { parent: { database_id: DB.settings }, properties: {
        Name: { title: [{ text: { content: 'ai_spend_month' } }] },
        Value: { rich_text: [{ text: { content: monthKey } }] },
        'Number value': { number: total }
      }});
    }
    return total;
  } catch (e) { return null; }
}

const ACTIONS = {

  async bootstrap({ date }) {
    const day = date || today();
    const [habits, logRow, open, review, briefs, sortRow, allSubtasks] = await Promise.all([
      notion(`databases/${DB.habits}/query`, 'POST', {
        filter: { property: 'Active', checkbox: { equals: true } }
      }),
      findOrCreateLogRow(day),
      notion(`databases/${DB.tasks}/query`, 'POST', {
        filter: { or: [
          { property: 'Status', select: { equals: 'Open' } },
          { property: 'Status', select: { equals: 'Waiting' } },
          { property: 'Status', select: { equals: 'Blocked' } }
        ]},
        sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
        page_size: 60
      }),
      notion(`databases/${DB.tasks}/query`, 'POST', {
        filter: { property: 'Status', select: { equals: 'Needs review' } },
        sorts: [{ timestamp: 'created_time', direction: 'descending' }],
        page_size: 30
      }),
      notion(`databases/${DB.briefs}/query`, 'POST', {
        sorts: [{ property: 'Day', direction: 'descending' }], page_size: 5
      }),
      notion(`databases/${DB.settings}/query`, 'POST', {
        filter: { property: 'Name', title: { equals: 'task_sort' } }, page_size: 1
      }).catch(() => ({ results: [] })),
      // Every subtask regardless of status — an open-only count can't show
      // real progress, since a done subtask disappears from the 'Open'
      // query the instant it's completed. This is the one place that
      // matters, so it's worth the extra query.
      notion(`databases/${DB.tasks}/query`, 'POST', {
        filter: { property: 'Parent task', relation: { is_not_empty: true } },
        page_size: 100
      }).catch(() => ({ results: [] }))
    ]);

    const doneIds = ((logRow.properties['Habits done'] || {}).relation || []).map(r => bare(r.id));

    const subtaskProgress = {};
    allSubtasks.results.forEach(p => {
      const parentId = (((p.properties['Parent task'] || {}).relation || [])[0] || {}).id;
      if (!parentId) return;
      const status = sel(p.properties.Status);
      if (!subtaskProgress[parentId]) subtaskProgress[parentId] = { done: 0, total: 0 };
      subtaskProgress[parentId].total++;
      if (status === 'Done') subtaskProgress[parentId].done++;
    });

    const task = p => ({
      id: p.id,
      name: txt(p.properties.Name),
      project: txt(p.properties.Project),
      projectId: (((p.properties['Project link'] || {}).relation || [])[0] || {}).id || '',
      source: sel(p.properties.Source),
      link: (p.properties.Link || {}).url || '',
      due: dat(p.properties.Due),
      priority: sel(p.properties.Priority),
      status: sel(p.properties.Status),
      repeat: sel(p.properties.Repeat),
      age: Math.floor((Date.now() - new Date(p.created_time)) / 86400000),
      parent: (((p.properties['Parent task'] || {}).relation || [])[0] || {}).id || '',
      progress: subtaskProgress[p.id] || null
    });

    // The query above already returns oldest-first, which is the 'oldest'
    // default — only 'newest', 'due', and 'priority' need any further
    // reordering here.
    let openTasks = open.results.map(task);
    const taskSort = sortRow.results[0] ? txt(sortRow.results[0].properties.Value) : 'oldest';
    if (taskSort === 'newest') {
      openTasks = openTasks.slice().reverse();
    } else if (taskSort === 'due') {
      openTasks = openTasks.slice().sort((a, b) => {
        if (!a.due && !b.due) return 0;
        if (!a.due) return 1;   // undated tasks sort to the end, not mixed in
        if (!b.due) return -1;
        return a.due.localeCompare(b.due);
      });
    } else if (taskSort === 'priority') {
      const rank = t => t.priority === 'High' ? 0 : t.priority === 'Medium' ? 1 : t.priority === 'Low' ? 2 : 3;
      openTasks = openTasks.slice().sort((a, b) => rank(a) - rank(b));   // no priority sorts to the end
    }

    return {
      date: day,
      habits: habits.results.map(p => ({
        id: p.id, name: txt(p.properties.Name), done: doneIds.includes(bare(p.id))
      })),
      note: txt(logRow.properties.Note),
      open: openTasks,
      review: review.results.map(task),
      briefs: briefs.results.map(p => ({
        id: p.id, name: txt(p.properties.Name),
        headline: txt(p.properties.Headline), url: p.url, day: dat(p.properties.Day)
      }))
    };
  },

  /* ---------- the day's assessment, written by the engine ---------- */

  async today({ date }) {
    const day = date || today();
    let r = await notion(`databases/${DB.today}/query`, 'POST', {
      filter: { property: 'Name', title: { equals: day } }, page_size: 1
    });
    if (!r.results.length) {
      r = await notion(`databases/${DB.today}/query`, 'POST', {
        sorts: [{ property: 'Day', direction: 'descending' }], page_size: 1
      });
    }
    if (!r.results.length) return { day: day, stale: true, payload: null };
    const page = r.results[0];
    const recordDay = dat(page.properties.Day);
    let payload = null;
    try { payload = JSON.parse(txt(page.properties.Payload)); } catch (e) {}
    return {
      day: recordDay,
      stale: recordDay !== day,
      headline: txt(page.properties.Headline),
      writtenAt: dat(page.properties['Written at']),
      mode: sel(page.properties.Mode),
      payload: payload
    };
  },

  /* ---------- category lists, read live from Notion's own schema ---------- */

  /*
   * The Topic/Category select options are configured directly on the
   * Reference and Info databases in Notion — reading them here instead of
   * keeping a second hardcoded list in this file means adding a category
   * in Notion just works, nothing to edit in code to make it show up in
   * the app's own dropdowns.
   */
  async categories() {
    const [ref, info] = await Promise.all([
      notion('databases/' + DB.ref),
      notion('databases/' + DB.info)
    ]);
    const opts = (db, propName) => (((db.properties || {})[propName] || {}).select || {}).options || [];
    const multiOpts = (db, propName) => (((db.properties || {})[propName] || {}).multi_select || {}).options || [];
    const names = list => list.map(o => o.name);
    return {
      refTopics: names(opts(ref, 'Topic')).length ? names(opts(ref, 'Topic')) : REF_TOPICS,
      infoCats: names(opts(info, 'Category')).length ? names(opts(info, 'Category')) : INFO_CATS,
      refTags: names(multiOpts(ref, 'Tags'))
    };
  },

  /*
   * Waiting On is computed fresh from a live Gmail search on every brief
   * run — it's never a persisted record, so there's nowhere to already
   * attach a phone number. This is a small, bounded lookup against
   * Reference entries that do have one set, matched by name client-side
   * when Waiting On renders, rather than baking phone lookups into the
   * engine's own computation.
   */
  async contactsWithPhone() {
    const r = await notion(`databases/${DB.ref}/query`, 'POST', {
      filter: { property: 'Phone', phone_number: { is_not_empty: true } },
      page_size: 100
    });
    return {
      contacts: r.results.map(p => ({
        name: txt(p.properties.Name),
        phone: (p.properties.Phone || {}).phone_number || ''
      })).filter(c => c.name && c.phone)
    };
  },

  /* ---------- search across everything ---------- */

  /*
   * Notion's own search reaches inside page bodies, which the database query
   * API cannot, so a scanned PDF or a paragraph of notes is findable too.
   */
  async search({ q, category }) {
    const query = String(q || '').trim();
    const cat = String(category || '').trim();
    if (query.length < 2 && !cat) return { results: [] };

    const owned = {};
    Object.keys(DB).forEach(k => owned[DB[k].replace(/-/g, '')] = k);
    const label = {
      ref: 'Reference', info: 'Info', certs: 'Certification', tasks: 'Task',
      log: 'Daily log', briefs: 'Brief', today: 'Day', habits: 'Habit'
    };
    const toResult = (p, kindOverride) => {
      const parent = (p.parent || {}).database_id || '';
      const kind = kindOverride || owned[String(parent).replace(/-/g, '')];
      if (!kind) return null;
      const props = p.properties || {};
      const titleKey = Object.keys(props).find(k => props[k].type === 'title');
      const name = titleKey ? txt(props[titleKey]) : '(untitled)';
      // Sensitive Info records must never leak their value through search,
      // regardless of unlock state elsewhere — this path had no awareness
      // of the Sensitive flag at all until now.
      const sensitive = kind === 'info' && !!(props.Sensitive || {}).checkbox;
      const extra = sensitive
        ? '\u{1F512} Sensitive \u2014 open Info to view'
        : (txt(props.Summary) || txt(props.Value) || txt(props.Headline)
           || txt(props.Note) || txt(props.Notes) || '');
      return {
        id: p.id, kind: label[kind] || kind, name: name,
        line: extra.slice(0, 160),
        topic: sel(props.Topic) || sel(props.Category) || sel(props.Body) || '',
        tags: msel(props.Tags),
        url: sensitive ? '' : (p.url || ''), edited: p.last_edited_time || '',
        image: sensitive ? '' : firstImageUrl(props.Files)
      };
    };

    const seen = {};
    const out = [];
    const add = item => { if (item && item.id && !seen[item.id]) { seen[item.id] = true; out.push(item); } };

    const byCategory = async name => {
      const [refs, infos] = await Promise.all([
        notion(`databases/${DB.ref}/query`, 'POST', {
          filter: { property: 'Topic', select: { equals: name } }, page_size: 40
        }).catch(() => ({ results: [] })),
        notion(`databases/${DB.info}/query`, 'POST', {
          filter: { property: 'Category', select: { equals: name } }, page_size: 40
        }).catch(() => ({ results: [] }))
      ]);
      refs.results.forEach(p => add(toResult(p, 'ref')));
      infos.results.forEach(p => add(toResult(p, 'info')));
    };

    // explicit category filter (the dropdown) — a direct query, not
    // dependent on Notion's free-text search picking up a select value
    if (cat) await byCategory(cat);

    if (query.length >= 2) {
      // /v1/search is a global endpoint, not one of the database-query
      // endpoints the 2025-09-03 breaking change affects, so the newer
      // version needed to read Files properties reliably is lower-risk here
      // than bumping the shared default elsewhere in this file.
      const r = await notion('search', 'POST', {
        query: query,
        filter: { value: 'page', property: 'object' },
        page_size: 40
      }, '2026-03-11');
      r.results.forEach(p => add(toResult(p)));

      // Notion's search reaches page titles and body content well, but not
      // select-property values — "fishing" won't surface a page whose only
      // connection to that word is a Topic of "Fishing". Catch that case by
      // checking whether the typed text loosely matches one of the known
      // Topic/Category option names, and pulling that category directly too.
      if (!cat) {
        const q = query.toLowerCase();
        const guess = REF_TOPICS.concat(INFO_CATS)
          .filter((c, i, arr) => arr.indexOf(c) === i)
          .find(c => c.toLowerCase().includes(q) || q.includes(c.toLowerCase()));
        if (guess) await byCategory(guess);
      }

      // Same gap, different property: Notion's search doesn't reliably
      // reach multi_select values either, so "urgent" won't surface a
      // Reference item whose only connection to that word is a Tag of
      // "Urgent". Unlike Topic/Category, tags are free-form — there's no
      // fixed list to guess-match against — so this just always runs
      // directly rather than trying to first decide whether the query
      // looks like a tag.
      const tagged = await notion(`databases/${DB.ref}/query`, 'POST', {
        filter: { property: 'Tags', multi_select: { contains: query } }, page_size: 40
      }).catch(() => ({ results: [] }));
      tagged.results.forEach(p => add(toResult(p, 'ref')));
    }

    out.sort((a, b) => {
      const rank = x => x.kind === 'Reference' ? 0 : (x.kind === 'Info' ? 1 : 2);
      return rank(a) - rank(b) || String(b.edited).localeCompare(String(a.edited));
    });
    return { results: out.slice(0, 30) };
  },

  async addRef({ name, topic, tags, summary, source, phone, fileName, fileType, fileData }) {
    if (!name) throw new Error('needs a name');
    const props = { Name: { title: [{ text: { content: String(name).slice(0, 120) } }] } };
    if (topic) props.Topic = { select: { name: topic } };
    if (Array.isArray(tags) && tags.length) {
      props.Tags = { multi_select: tags.slice(0, 10).map(t => ({ name: String(t).slice(0, 40) })) };
    }
    if (summary) props.Summary = { rich_text: [{ text: { content: String(summary).slice(0, 1900) } }] };
    if (source) props.Source = { url: String(source).slice(0, 400) };
    if (phone) props.Phone = { phone_number: String(phone).slice(0, 40) };
    const p = await notion('pages', 'POST', { parent: { database_id: DB.ref }, properties: props });

    if (!fileData) return { id: p.id, url: p.url };
    try {
      await attachFile(p.id, fileName, fileType, fileData);
      return { id: p.id, url: p.url };
    } catch (e) {
      // The reference note itself is already saved regardless — surface the
      // file-specific problem without making it look like the whole thing failed.
      return { id: p.id, url: p.url, fileError: String(e.message || e) };
    }
  },

  /* ---------- habit history, for the streaks grid ---------- */

  async history({ days }) {
    const n = Math.min(Number(days) || 120, 200);
    const from = new Date();
    from.setDate(from.getDate() - n);
    const fromIso = from.toISOString().slice(0, 10);
    const [log, habits] = await Promise.all([
      notion(`databases/${DB.log}/query`, 'POST', {
        filter: { property: 'Day', date: { on_or_after: fromIso } },
        sorts: [{ property: 'Day', direction: 'descending' }],
        page_size: 100
      }),
      notion(`databases/${DB.habits}/query`, 'POST', {
        filter: { property: 'Active', checkbox: { equals: true } }
      })
    ]);
    const active = habits.results.map(p => ({ id: bare(p.id), name: txt(p.properties.Name) }));
    const byDay = {};
    log.results.forEach(p => {
      const day = dat(p.properties.Day) || txt(p.properties.Name);
      if (!day) return;
      const done = ((p.properties['Habits done'] || {}).relation || []).map(r => bare(r.id));
      byDay[day] = { done: done, note: !!txt(p.properties.Note) };
    });
    return { habits: active, days: byDay, total: active.length };
  },

  /* ---------- Info tab: certifications and records ---------- */

  async info({ unlock }) {
    const [certs, records] = await Promise.all([
      notion(`databases/${DB.certs}/query`, 'POST', { page_size: 60 }),
      notion(`databases/${DB.info}/query`, 'POST', { page_size: 80 })
    ]);
    const now = new Date();
    const c = certs.results.map(p => {
      const certified = dat(p.properties['Certified on']);
      const months = (p.properties['Valid months'] || {}).number;
      const expires = dat(p.properties.Expires) || expiryOf(certified, months);
      const days = expires ? Math.round((new Date(expires + 'T12:00:00') - now) / 86400000) : null;
      return {
        id: p.id, name: txt(p.properties.Name), body: sel(p.properties.Body),
        certified: certified, months: months || 24, expires: expires, days: days,
        status: sel(p.properties.Status),
        required: !!(p.properties['Required for work'] || {}).checkbox,
        notes: txt(p.properties.Notes)
      };
    }).filter(x => x.status !== 'Retired')
      .sort((a, b) => {
        if (a.days === null) return 1;
        if (b.days === null) return -1;
        return a.days - b.days;
      });
    // Redaction happens here, server-side — a wrong or missing passcode means
    // the real value never leaves the server, not just that the UI hides it.
    const sensitiveOk = !!process.env.SENSITIVE_PASSCODE
      && String(unlock || '').trim() === String(process.env.SENSITIVE_PASSCODE).trim();
    const r = records.results.map(p => {
      const sensitive = !!(p.properties.Sensitive || {}).checkbox;
      const locked = sensitive && !sensitiveOk;
      return {
        id: p.id, name: txt(p.properties.Name), category: sel(p.properties.Category),
        value: locked ? '' : txt(p.properties.Value),
        notes: locked ? '' : txt(p.properties.Notes),
        image: locked ? '' : firstImageUrl(p.properties.Files),
        pinned: !!(p.properties.Pinned || {}).checkbox,
        sensitive: sensitive,
        locked: locked
      };
    }).sort((a, b) => (b.pinned - a.pinned) || a.name.localeCompare(b.name));
    return { certs: c, records: r };
  },

  async addCert({ name, body, certified, months }) {
    if (!name) throw new Error('needs a name');
    const m = Number(months) || 24;
    const props = {
      Name: { title: [{ text: { content: String(name).slice(0, 120) } }] },
      'Valid months': { number: m },
      Status: { select: { name: 'Current' } }
    };
    if (body) props.Body = { select: { name: body } };
    if (certified) {
      props['Certified on'] = { date: { start: certified } };
      props.Expires = { date: { start: expiryOf(certified, m) } };
    }
    const p = await notion('pages', 'POST', { parent: { database_id: DB.certs }, properties: props });
    return { id: p.id };
  },

  async setCertRequired({ id, required }) {
    await notion('pages/' + id, 'PATCH', {
      properties: { 'Required for work': { checkbox: !!required } }
    });
    return { ok: true };
  },

  async dropCert({ id }) {
    await notion('pages/' + id, 'PATCH', { archived: true });
    return { ok: true };
  },

  async addInfo({ name, category, value, notes, sensitive, fileName, fileType, fileData }) {
    if (!name) throw new Error('needs a name');
    const props = { Name: { title: [{ text: { content: String(name).slice(0, 120) } }] } };
    if (category) props.Category = { select: { name: category } };
    if (value) props.Value = { rich_text: [{ text: { content: String(value).slice(0, 1900) } }] };
    if (notes) props.Notes = { rich_text: [{ text: { content: String(notes).slice(0, 1900) } }] };
    if (sensitive) props.Sensitive = { checkbox: true };
    const p = await notion('pages', 'POST', { parent: { database_id: DB.info }, properties: props });

    if (!fileData) return { id: p.id };
    try {
      await attachFile(p.id, fileName, fileType, fileData);
      return { id: p.id };
    } catch (e) {
      return { id: p.id, fileError: String(e.message || e) };
    }
  },

  async pinInfo({ id, pinned }) {
    await notion('pages/' + id, 'PATCH', { properties: { Pinned: { checkbox: !!pinned } } });
    return { ok: true };
  },

  /* ---------- projects ---------- */

  /*
   * Same Projects database the engine already reads for Today's brief —
   * this is the app's own read/write access to it, previously nonexistent.
   * Shows Active and Waiting-on-them projects, matching the engine's own
   * projectNudges() filter, so what's "current" here means the same thing
   * it means there.
   */
  /*
   * Recent briefs on Log only show the last 3 by default now — this reaches
   * the rest, with a direct title/headline filter rather than Notion's own
   * global search, since a straight database query is more reliable for
   * exact title matching than fuzzy full-text search.
   */
  async searchBriefs({ q }) {
    const query = String(q || '').trim();
    if (query.length < 2) return { briefs: [] };
    const r = await notion(`databases/${DB.briefs}/query`, 'POST', {
      filter: { or: [
        { property: 'Name', title: { contains: query } },
        { property: 'Headline', rich_text: { contains: query } }
      ]},
      sorts: [{ property: 'Day', direction: 'descending' }],
      page_size: 20
    });
    return {
      briefs: r.results.map(p => ({
        id: p.id, name: txt(p.properties.Name),
        headline: txt(p.properties.Headline), url: p.url, day: dat(p.properties.Day)
      }))
    };
  },

  /*
   * Drafts a short follow-up for a Waiting On item. Not free — nothing on
   * the Anthropic API is — but genuinely tiny: a few hundred tokens either
   * way, well under a cent per draft. Tracked through the same spend
   * counter the brief itself uses, so it's never a surprise.
   */
  async draftFollowUp({ who, subject, days }) {
    if (!process.env.ANTHROPIC_KEY) throw new Error('ANTHROPIC_KEY is not set on the server');
    const prompt = 'Write a short, polite follow-up message to ' + (who || 'someone')
      + ' about "' + (subject || 'this') + '" — it has been ' + (days || 'a few')
      + ' days since the last reply. Two or three sentences, no greeting or signature, '
      + 'just the body text, ready to paste into an email or message.';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': process.env.ANTHROPIC_KEY,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5',
        max_tokens: 200,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error('Anthropic ' + res.status + ': ' + errText.slice(0, 200));
    }
    const data = await res.json();
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    const usage = data.usage || {};
    const cost = (usage.input_tokens || 0) / 1e6 * 2 + (usage.output_tokens || 0) / 1e6 * 10;
    const monthTotal = await trackAppSpend(cost);
    return { text, cost, monthTotal };
  },

  async projects() {
    const [r, linkedTasks] = await Promise.all([
      notion(`databases/${DB.projects}/query`, 'POST', {
        filter: { or: [
          { property: 'Status', select: { equals: 'Active' } },
          { property: 'Status', select: { equals: 'Waiting on them' } }
        ]},
        sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
        page_size: 40
      }),
      notion(`databases/${DB.tasks}/query`, 'POST', {
        filter: { property: 'Project link', relation: { is_not_empty: true } },
        page_size: 100
      }).catch(() => ({ results: [] }))
    ]);

    const progress = {};
    linkedTasks.results.forEach(p => {
      const projectId = (((p.properties['Project link'] || {}).relation || [])[0] || {}).id;
      if (!projectId) return;
      const status = sel(p.properties.Status);
      if (!progress[projectId]) progress[projectId] = { done: 0, total: 0 };
      progress[projectId].total++;
      if (status === 'Done') progress[projectId].done++;
    });

    return {
      projects: r.results.map(p => ({
        id: p.id,
        name: txt(p.properties.Name),
        kind: sel(p.properties.Kind),
        org: txt(p.properties.Organisation),
        stage: sel(p.properties.Stage),
        status: sel(p.properties.Status),
        priority: sel(p.properties.Priority),
        due: dat(p.properties.Due),
        next: txt(p.properties['Next step']),
        progress: progress[p.id] || null
      }))
    };
  },

  async addProject({ name, kind, priority }) {
    if (!name) throw new Error('needs a name');
    const props = {
      Name:   { title: [{ text: { content: String(name).slice(0, 190) } }] },
      Status: { select: { name: 'Active' } },
      Stage:  { select: { name: 'Not started' } }
    };
    if (kind) props.Kind = { select: { name: kind } };
    if (priority) props.Priority = { select: { name: priority } };
    const p = await notion('pages', 'POST', { parent: { database_id: DB.projects }, properties: props });
    return { id: p.id };
  },

  async setProjectStage({ id, stage }) {
    if (!PROJECT_STAGES.includes(stage)) throw new Error('bad stage');
    await notion('pages/' + id, 'PATCH', { properties: { Stage: { select: { name: stage } } } });
    return { ok: true };
  },

  async setProjectPriority({ id, priority }) {
    const props = { Priority: priority ? { select: { name: priority } } : { select: null } };
    await notion('pages/' + id, 'PATCH', { properties: props });
    return { ok: true };
  },

  async setProjectStatus({ id, status }) {
    if (!['Active', 'Waiting on them', 'Done', 'Dropped'].includes(status)) throw new Error('bad status');
    await notion('pages/' + id, 'PATCH', { properties: { Status: { select: { name: status } } } });
    return { ok: true };
  },

  async dropInfo({ id }) {
    await notion('pages/' + id, 'PATCH', { archived: true });
    return { ok: true };
  },

  /* ---------- Settings ---------- */

  async config() {
    const r = await notion(`databases/${DB.settings}/query`, 'POST', { page_size: 40 });
    const settings = r.results.map(p => ({
      id: p.id, name: txt(p.properties.Name), value: txt(p.properties.Value),
      date: dat(p.properties['Date value']),
      number: (p.properties['Number value'] || {}).number,
      about: txt(p.properties.About)
    }));

    const have = {};
    settings.forEach(s => { have[s.name] = true; });
    for (const name of Object.keys(DEFAULT_SETTINGS)) {
      if (have[name]) continue;
      const def = DEFAULT_SETTINGS[name];
      try {
        const props = { Name: { title: [{ text: { content: name } }] } };
        if (def.about) props.About = { rich_text: [{ text: { content: def.about } }] };
        if (def.value !== undefined) props.Value = { rich_text: [{ text: { content: String(def.value) } }] };
        if (def.number !== undefined) props['Number value'] = { number: def.number };
        const p = await notion('pages', 'POST', { parent: { database_id: DB.settings }, properties: props });
        settings.push({ id: p.id, name, value: def.value || '', date: '', number: def.number, about: def.about || '' });
      } catch (e) { /* not fatal — the setting just won't show until manually added */ }
    }

    return { settings: settings.sort((a, b) => a.name.localeCompare(b.name)) };
  },

  /*
   * These four settings only mean anything once the engine's own triggers
   * are rescheduled to match — saving the Notion row alone changes nothing
   * about when things actually run. If ENGINE_URL and ENGINE_SECRET are
   * configured (Vercel env vars, separate from NOTION_TOKEN/APP_PASSCODE —
   * this is the engine's own web app URL and its WEB_SECRET script
   * property, found in Apps Script, not created here), saving one of these
   * calls the engine's setuptriggers endpoint automatically. If either is
   * missing, or the call fails for any reason, the setting still saves —
   * this is a convenience on top, not something the save itself depends on.
   */
  async setSetting({ id, value, date, number }) {
    const props = {};
    if (value !== undefined) {
      props.Value = { rich_text: [{ text: { content: String(value).slice(0, 400) } }] };
    }
    if (date !== undefined) {
      props['Date value'] = date ? { date: { start: date } } : { date: null };
    }
    if (number !== undefined && number !== '' && number !== null) {
      props['Number value'] = { number: Number(number) };
    }
    if (!Object.keys(props).length) throw new Error('nothing to change');

    const patched = await notion('pages/' + id, 'PATCH', { properties: props });
    const name = txt(patched.properties.Name);

    let rescheduled = false;
    if (SCHEDULE_SETTING_NAMES.includes(name) && process.env.ENGINE_URL && process.env.ENGINE_SECRET) {
      try {
        const sep = process.env.ENGINE_URL.includes('?') ? '&' : '?';
        const url = process.env.ENGINE_URL + sep + 'action=setuptriggers&t=' + encodeURIComponent(process.env.ENGINE_SECRET);
        const r = await fetch(url);
        // Apps Script's doGet always answers HTTP 200, even for its own
        // "failed: ..." text — r.ok alone would misreport a caught error
        // as success, so the actual body has to be checked too.
        const bodyText = await r.text();
        rescheduled = r.ok && bodyText.trim() === 'ok';
      } catch (e) { /* saved fine either way — just couldn't reschedule automatically */ }
    }
    return { ok: true, rescheduled, isSchedule: SCHEDULE_SETTING_NAMES.includes(name) };
  },

  /* ---------- tasks, habits, the daily note ---------- */

  async toggleHabit({ habitId, date }) {
    const row = await findOrCreateLogRow(date || today());
    const rel = (row.properties['Habits done'] || {}).relation || [];
    const on = rel.some(r => bare(r.id) === bare(habitId));
    const next = on ? rel.filter(r => bare(r.id) !== bare(habitId)) : rel.concat([{ id: habitId }]);
    await notion('pages/' + row.id, 'PATCH', {
      properties: { 'Habits done': { relation: next } }
    });
    return { on: !on };
  },

  async addTask({ name, project, parent, priority, due, projectId, repeat }) {
    const props = {
      Name:   { title: [{ text: { content: String(name).slice(0, 190) } }] },
      Status: { select: { name: 'Open' } },
      Source: { select: { name: 'Manual' } }
    };
    if (project) props.Project = { rich_text: [{ text: { content: String(project).slice(0, 90) } }] };
    if (projectId) props['Project link'] = { relation: [{ id: projectId }] };
    if (parent) props['Parent task'] = { relation: [{ id: parent }] };
    if (priority) props.Priority = { select: { name: priority } };
    if (due) props.Due = { date: { start: due } };
    if (repeat) props.Repeat = { select: { name: repeat } };
    const p = await notion('pages', 'POST', { parent: { database_id: DB.tasks }, properties: props });
    return { id: p.id };
  },

  async setTaskPriority({ id, priority }) {
    const props = { Priority: priority ? { select: { name: priority } } : { select: null } };
    await notion('pages/' + id, 'PATCH', { properties: props });
    return { ok: true };
  },

  async setStatus({ id, status }) {
    if (!['Open', 'Waiting', 'Blocked', 'Done', 'Needs review'].includes(status)) throw new Error('bad status');
    const props = { Status: { select: { name: status } } };
    if (status === 'Done') {
      props['Done at'] = { date: { start: new Date().toISOString() } };
      // Recurring task — spin up the next occurrence before marking this one
      // done. A failure here never blocks completing the current task; it
      // just means no follow-up got created this time.
      try {
        const page = await notion('pages/' + id);
        const repeat = sel(page.properties.Repeat);
        if (repeat) {
          const newProps = {
            Name: { title: [{ text: { content: txt(page.properties.Name).slice(0, 190) } }] },
            Status: { select: { name: 'Open' } },
            Due: { date: { start: nextDueDate(dat(page.properties.Due), repeat) } },
            Repeat: { select: { name: repeat } }
          };
          const projectText = txt(page.properties.Project);
          if (projectText) newProps.Project = { rich_text: [{ text: { content: projectText } }] };
          const projLink = ((page.properties['Project link'] || {}).relation || [])[0];
          if (projLink) newProps['Project link'] = { relation: [{ id: projLink.id }] };
          const priority = sel(page.properties.Priority);
          if (priority) newProps.Priority = { select: { name: priority } };
          await notion('pages', 'POST', { parent: { database_id: DB.tasks }, properties: newProps });
        }
      } catch (e) { /* not fatal — see comment above */ }
    }
    await notion('pages/' + id, 'PATCH', { properties: props });
    return { ok: true };
  },

  async dropTask({ id }) {
    await notion('pages/' + id, 'PATCH', { archived: true });
    return { ok: true };
  },

  /*
   * Dismissing a Needs Review item must NOT archive the page. The engine's
   * thread-dedup (taskAlreadyOfferedFor) works by finding the previously
   * created task for a given ThreadId — an archived page is invisible to
   * that query, which silently destroys the only record that a thread was
   * already offered, letting the same suggestion resurface on a later
   * brief. Setting Status to 'Dismissed' instead keeps the page alive and
   * findable, while still fully excluding it from Open and Review views.
   */
  async dismissReview({ id }) {
    await notion('pages/' + id, 'PATCH', { properties: { Status: { select: { name: 'Dismissed' } } } });
    return { ok: true };
  },

  async setNote({ date, note }) {
    const row = await findOrCreateLogRow(date || today());
    await notion('pages/' + row.id, 'PATCH', {
      properties: { Note: { rich_text: [{ text: { content: String(note).slice(0, 1900) } }] } }
    });
    return { ok: true };
  },

  async addHabit({ name }) {
    const p = await notion('pages', 'POST', {
      parent: { database_id: DB.habits },
      properties: {
        Name: { title: [{ text: { content: String(name).slice(0, 90) } }] },
        Active: { checkbox: true }
      }
    });
    return { id: p.id };
  }
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.NOTION_TOKEN) {
    return res.status(500).json({ error: 'NOTION_TOKEN is not set on the server' });
  }
  if (String(req.headers['x-passcode'] || '').trim() !== String(process.env.APP_PASSCODE || '').trim()) {
    return res.status(401).json({ error: 'wrong passcode' });
  }
  const { action, ...args } = req.body || {};
  const fn = ACTIONS[action];
  if (!fn) return res.status(400).json({ error: 'unknown action: ' + action });
  try {
    res.status(200).json(await fn(args));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
}
