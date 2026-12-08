/*
 * Is The Brief working? Checked by the uptime workflow every 2 hours.
 * 200 when Notion answers and a brief ran in the last 14 hours; 503 (with
 * what failed) otherwise. Says nothing about anyone's data, so it needs no
 * sign-in.
 */
import { settingsMap } from './_lib.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const out = { ok: false, notion: false, brief: null, sort: null, build: (process.env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7), at: new Date().toISOString() };
  try {
    const s = await settingsMap();
    out.notion = true;
    const run = String((s.engine_last_run || {}).value || '');
    const sort = String((s.sort_last_run || {}).value || '');
    const when = v => {
      const m = v.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})/);
      return m ? new Date(m[1] + 'T' + m[2] + ':' + m[3] + ':00-05:00') : null;
    };
    const last = when(run);
    out.brief = run ? run.slice(0, 16) : 'never recorded';
    out.sort = sort ? sort.slice(0, 16) : 'never recorded';
    out.briefFresh = !!last && (Date.now() - last.getTime()) < 14 * 3600 * 1000;
    // before the new engine is pasted in there is no engine_last_run yet — don't call that down
    out.ok = out.notion && (out.briefFresh || !run);
  } catch (e) {
    out.error = String(e.message || e).slice(0, 120);
  }
  res.status(out.ok ? 200 : 503).json(out);
}
