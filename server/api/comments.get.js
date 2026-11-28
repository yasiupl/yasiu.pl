// The comments of one blog post, for the post footer (see README.md, "Post footer").
// The query: ?slug=<slug of the post>.
// Two sources:
// - the fediverse: the replies, likes and boosts that the actor @blog@yasiu.pl receives,
// - webmention.io: the webmentions of the post (see server/utils/webmentions.js).
// The answer: { object, likes, boosts, replies, mentions, sources }.
// - likes, boosts: the sums of the two sources.
// - replies: [{ id, url, inReplyTo, published, summary, content, author: { name, handle, url, icon } }].
//   The content is HTML that the backend made safe.
// - mentions: the replies and mentions from webmention.io that are not in "replies":
//   [{ kind, url, published, author, name, text, preview: { title, description, siteName, image } }].
//   The text is plain text.
// - sources: { fediverse, webmentions }: true for each source that answered.
// Only web addresses: a "javascript:" link from another server must not get into the page.
const web = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null);

function author(id) {
  const row = apDb().prepare('SELECT json FROM actors WHERE id = ?').get(id);
  const actor = row ? JSON.parse(row.json) : {};
  const host = new URL(id).host;
  const icon = [].concat(actor.icon || [])[0];
  return {
    name: plainText(actor.name || actor.preferredUsername || id),
    handle: `@${actor.preferredUsername || '?'}@${host}`,
    url: web(idOf([].concat(actor.url || id)[0])) || web(id),
    icon: icon ? web(idOf(icon.url ? [].concat(icon.url)[0] : icon)) : null
  };
}

function fediverse(slug) {
  const db = apDb();
  const count = (kind) => db.prepare('SELECT COUNT(*) AS n FROM reactions WHERE slug = ? AND kind = ?').get(slug, kind).n;
  const replies = db.prepare('SELECT * FROM replies WHERE slug = ? ORDER BY published').all(slug).map((r) => ({
    id: r.id,
    url: web(r.url) || web(r.id),
    inReplyTo: r.in_reply_to,
    published: r.published,
    summary: r.summary,
    content: r.content,
    author: author(r.actor)
  }));
  return { likes: count('like'), boosts: count('boost'), replies };
}

export default defineEventHandler(async (event) => {
  const slug = String(getQuery(event).slug || '');
  if (!/^[a-z0-9-]+$/.test(slug)) throw createError({ statusCode: 400, statusMessage: 'slug must be the slug of a post' });
  // The answer is new for each request: a new comment shows at the next load of the page.
  setResponseHeader(event, 'cache-control', 'no-store');

  let fedi = null;
  try {
    fedi = fediverse(slug);
  } catch (error) {
    console.warn(`comments: fediverse: ${error.message}`);
  }
  const mentions = await webmentionsOf(`${BLOG.site}/blog/${slug}/`).catch((error) => {
    console.warn(`comments: ${error.message}`);
    return null;
  });

  const replies = fedi ? fedi.replies : [];
  const seen = new Set(replies.flatMap((r) => [r.url, r.id]));
  const count = (kind) => (mentions || []).filter((m) => m.kind === kind).length;
  return {
    object: `${BLOG.objects}${slug}.json`,
    likes: (fedi ? fedi.likes : 0) + count('like'),
    boosts: (fedi ? fedi.boosts : 0) + count('boost'),
    replies,
    mentions: (mentions || []).filter((m) => (m.kind === 'reply' || m.kind === 'mention') && !seen.has(m.url)),
    sources: { fediverse: Boolean(fedi), webmentions: Boolean(mentions) }
  };
});
