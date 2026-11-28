// The numbers of comments, likes and boosts of all blog posts, for the post cards on /blog/ and on
// the home page (see README.md, "Post cards"). The numbers are the same as in /api/comments:
// the fediverse and the webmentions together, and a reply from both sources counts one time.
// The answer: { "<slug>": { replies, likes, boosts } }, only for posts with a number more than 0.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store');
  const db = apDb();
  const out = {};
  const add = (slug, kind, n = 1) => { (out[slug] ||= { replies: 0, likes: 0, boosts: 0 })[kind] += n; };

  const seen = new Set();
  for (const r of db.prepare('SELECT slug, id, url FROM replies').all()) {
    add(r.slug, 'replies');
    seen.add(r.id);
    if (r.url) seen.add(r.url);
  }
  for (const r of db.prepare('SELECT slug, kind, COUNT(*) AS n FROM reactions GROUP BY slug, kind').all()) {
    add(r.slug, r.kind === 'like' ? 'likes' : 'boosts', r.n);
  }

  // The posts that the backend knows (blog:sync), as page addresses.
  const slugs = db.prepare('SELECT object FROM posts').all()
    .map((r) => r.object.startsWith(BLOG.objects) && r.object.slice(BLOG.objects.length).replace(/\.json$/, ''))
    .filter((slug) => slug && /^[a-z0-9-]+$/.test(slug))
    .sort();
  const pages = slugs.map((slug) => `${BLOG.site}/blog/${slug}/`);
  const mentions = pages.length ? await webmentionCounts(pages).catch((error) => {
    console.warn(`stats: ${error.message}`);
    return {};
  }) : {};
  for (const [target, list] of Object.entries(mentions)) {
    const slug = target.slice(`${BLOG.site}/blog/`.length).replace(/\/$/, '');
    if (!slugs.includes(slug)) continue;
    for (const m of list) {
      if (m.kind === 'like') add(slug, 'likes');
      else if (m.kind === 'boost') add(slug, 'boosts');
      else if (!seen.has(m.url)) add(slug, 'replies');
    }
  }
  return out;
});
