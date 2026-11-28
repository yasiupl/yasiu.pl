// The webmentions of a blog post, for the post footer (see README.md, "Post footer").
// webmention.io receives them. The backend gets them for the post, and the browser gets them
// with the replies from the fediverse in one answer of /api/comments.
//
// Many websites (for example Blogger) have no microformats: webmention.io then gives no author and
// no text. For a mention of this kind, the backend reads the page of the mention and uses its
// OpenGraph data (title, description, site name, image), like a link preview.
const API = 'https://webmention.io/api/mentions.jf2';
const USER_AGENT = 'yasiu.pl link preview (+https://yasiu.pl/blog/)';
// The backend keeps the list of a post for one minute, and the preview of a page for one day.
// If webmention.io does not answer, the backend uses the last good list.
const LIST_TTL = 60 * 1000;
const PREVIEW_TTL = 24 * 3600 * 1000;
const PREVIEW_FAIL_TTL = 3600 * 1000;
const MAX_HTML = 512 * 1024;
const MAX_REDIRECTS = 3;

const lists = new Map();
const previews = new Map();

const web = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null);
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const originOf = (url) => { try { return new URL(url).origin; } catch { return null; } };

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? all);
const clean = (s) => (s ? decode(s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : '');

// GET of a public page. Each redirect must also go to a public server (see publicUrl in ap-http.js).
async function getPage(value) {
  let url = value;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const checked = await publicUrl(url);
    const response = await fetch(checked, {
      headers: { 'user-agent': USER_AGENT, accept: 'text/html' },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000)
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, checked).href;
      continue;
    }
    if (!response.ok) throw new Error(`GET ${url}: ${response.status}`);
    return { response, url };
  }
  throw new Error(`GET ${value}: too many redirects`);
}

// The start of the page (the head has the meta tags), in the charset of the page.
async function readHtml(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < MAX_HTML) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  const bytes = Buffer.concat(chunks);
  const charset = (response.headers.get('content-type') || '').match(/charset=([\w-]+)/i)?.[1];
  let html = new TextDecoder(charset || 'utf-8').decode(bytes);
  const metaCharset = html.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  if (!charset && metaCharset && !/utf-?8/i.test(metaCharset)) {
    try { html = new TextDecoder(metaCharset).decode(bytes); } catch {}
  }
  return html;
}

async function readPreview(pageUrl) {
  const { response, url } = await getPage(pageUrl);
  const html = await readHtml(response);
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const content = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (key && content && !(key in meta)) meta[key] = content[1] ?? content[2];
  }
  const pick = (...keys) => clean(keys.map((k) => meta[k]).find(Boolean));
  const image = pick('og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src');
  let imageUrl = null;
  try { imageUrl = image ? web(new URL(image, url).href) : null; } catch {}
  return {
    title: pick('og:title', 'twitter:title') || clean(html.match(/<title[^>]*>([^<]*)/i)?.[1]),
    description: pick('og:description', 'twitter:description', 'description'),
    siteName: pick('og:site_name', 'application-name'),
    image: imageUrl
  };
}

// The preview of a page, from the cache or from the page. Null if the page has no title.
async function preview(url) {
  const kept = previews.get(url);
  if (kept && Date.now() < kept.until) return kept.value;
  let value = null;
  let ttl = PREVIEW_TTL;
  try {
    const data = await readPreview(url);
    value = data.title ? data : null;
  } catch (error) {
    console.warn(`webmentions: no preview for ${url}: ${error.message}`);
    value = kept ? kept.value : null;
    ttl = PREVIEW_FAIL_TTL;
  }
  previews.set(url, { value, until: Date.now() + ttl });
  return value;
}

async function fetchList(target) {
  // Old webmentions can have the address without the last slash.
  const query = [target, target.replace(/\/$/, '')].map((t) => `&target[]=${encodeURIComponent(t)}`).join('');
  const response = await fetch(`${API}?per-page=200${query}`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`webmention.io: ${response.status}`);
  return (await response.json()).children || [];
}

const KINDS = { 'like-of': 'like', 'repost-of': 'boost', 'in-reply-to': 'reply', 'mention-of': 'mention' };

async function normalize(m) {
  const kind = KINDS[m['wm-property']];
  const url = web(m.url) || web(m['wm-source']);
  if (!kind || !url) return null;
  const a = m.author || {};
  const authorUrl = web(a.url);
  const text = clean((m.content && m.content.text) || '');
  const item = {
    kind,
    url,
    published: m.published || m['wm-received'] || null,
    author: { name: clean(a.name), handle: hostOf(authorUrl || url), url: authorUrl || originOf(url), icon: web(a.photo) },
    name: clean(m.name),
    text,
    preview: null
  };
  // A reply or a mention without microformats: the OpenGraph data of its page.
  if ((kind === 'reply' || kind === 'mention') && (!text || !item.author.name)) item.preview = await preview(url);
  if (!item.author.name) item.author.name = item.preview?.siteName || hostOf(url);
  return item;
}

// The numbers of webmentions of many pages, for the post cards (server/api/stats.get.js).
// webmention.io answers only a limited number of targets in one request: the backend asks for
// BATCH pages at a time. It keeps the answer for STATS_TTL; if webmention.io does not answer, it
// uses the last good answer.
const BATCH = 10;
const STATS_TTL = 5 * 60 * 1000;
let stats = null;

// { target: [{ kind, url }] } for each target that has webmentions.
export async function webmentionCounts(targets) {
  const key = targets.join(' ');
  if (stats && stats.key === key && Date.now() < stats.until) return stats.value;
  try {
    const value = {};
    const batches = [];
    for (let i = 0; i < targets.length; i += BATCH) batches.push(targets.slice(i, i + BATCH));
    const answers = await Promise.all(batches.map(async (batch) => {
      const query = batch.flatMap((t) => [t, t.replace(/\/$/, '')]).map((t) => `&target[]=${encodeURIComponent(t)}`).join('');
      const response = await fetch(`${API}?per-page=1000${query}`, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`webmention.io: ${response.status}`);
      return (await response.json()).children || [];
    }));
    for (const list of answers) {
      for (const m of list) {
        const kind = KINDS[m['wm-property']];
        const target = String(m['wm-target'] || '').replace(/\/?$/, '/');
        if (kind) (value[target] ||= []).push({ kind, url: web(m.url) || web(m['wm-source']) });
      }
    }
    stats = { key, value, until: Date.now() + STATS_TTL };
    return value;
  } catch (error) {
    if (stats && stats.key === key) return stats.value;
    throw error;
  }
}

// The webmentions of the page at the address "target": [{ kind, url, published, author, name, text,
// preview }]. "kind" is like, boost, reply or mention. Throws an error only if webmention.io does
// not answer and the backend has no earlier list.
export async function webmentionsOf(target) {
  const kept = lists.get(target);
  if (kept && Date.now() < kept.until) return kept.value;
  try {
    const value = (await Promise.all((await fetchList(target)).map(normalize))).filter(Boolean);
    lists.set(target, { value, until: Date.now() + LIST_TTL });
    return value;
  } catch (error) {
    if (kept) return kept.value;
    throw error;
  }
}
