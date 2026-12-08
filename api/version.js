/* which build is live — the app compares it with its own and offers "Update ready" */
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ build: (process.env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7) });
}
