const isLocal = ['localhost', '127.0.0.1', ''].includes(location.hostname);

if ('serviceWorker' in navigator) {
  if (isLocal) {
    // No offline cache during development: remove any worker and cache left
    // from an earlier run, so edits always show on reload.
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    if (window.caches) caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js')
        .catch((err) => console.log('yasiu.pl service worker install failed: ', err));
    });
  }
}

document.getElementById("logo-container").innerText = location.hostname;

// The menu panel on a phone: a link to a section of the same page (for example #work) does not
// close the popover. Close it on each link.
document.getElementById("nav-menu").addEventListener("click", (event) => {
  if (event.target.closest("a") && event.currentTarget.matches(":popover-open")) event.currentTarget.hidePopover();
});

// Theme toggle: system -> light -> dark -> system. Saved per browser.
(function () {
  const root = document.documentElement;
  const button = document.getElementById("theme-toggle");
  const order = ["system", "light", "dark"];
  const svg = (body) => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' + body + "</svg>";
  const icons = {
    system: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>'),
    light: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    dark: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>')
  };
  let current = root.getAttribute("theme") || "system";

  function apply(theme) {
    current = theme;
    // Materialize 2 reads the theme from <html theme="light|dark">; no attribute = follow the OS.
    if (theme === "system") root.removeAttribute("theme");
    else root.setAttribute("theme", theme);
    try {
      if (theme === "system") localStorage.removeItem("theme");
      else localStorage.setItem("theme", theme);
    } catch (e) {}
    button.innerHTML = icons[theme];
    button.setAttribute("aria-label", "Theme: " + (theme === "system" ? "follow system" : theme));
  }

  apply(current);
  button.addEventListener("click", () => apply(order[(order.indexOf(current) + 1) % order.length]));
})();

// Timeline filters: show one type of entry. Without JavaScript all entries show.
(function () {
  const buttons = document.querySelectorAll(".tl-filter");
  const years = document.querySelectorAll(".tl-year");
  const defaultOpen = [...years].map((y) => y.open);
  buttons.forEach((button) => button.addEventListener("click", () => {
    const filter = button.dataset.filter;
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    years.forEach((year, i) => {
      let shown = 0;
      year.querySelectorAll(".tl-item").forEach((item) => {
        item.hidden = filter !== "all" && item.dataset.type !== filter;
        if (!item.hidden) shown++;
      });
      year.hidden = shown === 0;
      year.querySelector(".tl-count").textContent = shown;
      // A filter opens every year that has entries; "All" restores the default.
      year.open = filter === "all" ? defaultOpen[i] : shown > 0;
    });
  }));
})();

function getAgoString(timestampSeconds) {
  const minutes = Math.ceil((Date.now() / 1000 - timestampSeconds) / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  
  if (minutes < 60) {
    return minutes + " Minute" + ((minutes-1)? "s" : "") + " ago";
  } else if (hours < 24) {
    return hours + " Hour" + ((hours-1)? "s" : "") + " ago";
  } else {
    return days + " Day" + ((days-1)? "s" : "") + " ago";
  }
}

// The bar under a blog post (see renderMeta in build/blog.js): the comments, the boosts, the likes
// and the views, each with an icon. The number shows next to the icon when it is more than 0
// (a short form, for example 1,2 tys.). The full text is in aria-label and title, with a word that
// agrees with the number (for example 1 komentarz, 2 komentarze, 5 komentarzy).
// Writes a number into an item of a bar. "words" are the plural forms of the word.
function setCount(item, count, lang, words) {
  if (!item || !count) return;
  const word = words[new Intl.PluralRules(lang).select(count)] || words.other || "";
  item.querySelector(".post-meta-count").textContent = count.toLocaleString(lang, { notation: "compact", maximumFractionDigits: 1 });
  item.title = (count.toLocaleString(lang) + " " + word).trim();
  item.setAttribute("aria-label", item.title);
  item.hidden = false;
}

const postMeta = document.querySelector(".post-meta");
function showCount(selector, count, kind) {
  if (!postMeta) return;
  const words = {};
  for (const form of ["zero", "one", "two", "few", "many", "other"]) {
    const word = postMeta.dataset[kind + form.charAt(0).toUpperCase() + form.slice(1)];
    if (word) words[form] = word;
  }
  setCount(postMeta.querySelector(selector), count, postMeta.closest("[lang]").lang, words);
}

// The bars of the post cards on /blog/ and on the home page (see cardMeta in build/blog.js).
// The numbers of all posts come in one answer of /api/stats and of /api/views. The words are
// in one JSON block of the page (#post-meta-words).
const cardMetas = document.querySelectorAll(".post-card-meta[data-slug]");
if (cardMetas.length) {
  let words = {};
  try { words = JSON.parse(document.getElementById("post-meta-words").textContent); } catch {}
  const show = (meta, kind, count) => {
    const lang = meta.closest("[lang]").lang;
    setCount(meta.querySelector(".post-meta-" + kind), count, lang, ((words[lang] || words.en || {})[kind]) || {});
  };
  const get = (path) => fetch(API_BASE + path, { headers: { "Accept": "application/json" }, cache: "no-store" })
    .then(response => response.ok ? response.json() : Promise.reject(response.status));
  get("/api/stats").then(stats => cardMetas.forEach(meta => {
    const s = stats[meta.dataset.slug];
    if (s) for (const kind of ["replies", "boosts", "likes"]) show(meta, kind, s[kind]);
  })).catch(() => {});
  get("/api/views").then(views => cardMetas.forEach(meta => show(meta, "views", views[meta.dataset.viewsPath]))).catch(() => {});
}

// The number of views (see server/api/views.get.js).
const postViews = postMeta && postMeta.querySelector(".post-meta-views[data-views-path]");
if (postViews) {
  fetch(API_BASE + "/api/views", { headers: { "Accept": "application/json" }, cache: "no-store" })
    .then(response => response.ok ? response.json() : Promise.reject(response.status))
    .then(views => showCount(".post-meta-views", views[postViews.dataset.viewsPath], "views"))
    .catch(() => {});
}

// The comments under a blog post (see "Post footer" in README.md). The backend sends the two
// sources in one answer (server/api/comments.get.js):
// - the replies from the fediverse. The backend made their HTML safe.
// - the replies and mentions from webmention.io. The script shows only their text, never HTML.
//   A mention from a website without microformats has the OpenGraph data of its page ("preview").
// With no replies, the card shows "be the first". If the backend does not answer, the card shows
// only how to comment.
const postComments = document.querySelector(".post-comments[data-comments-slug]");
if (postComments) {
  fetch(API_BASE + "/api/comments?slug=" + encodeURIComponent(postComments.dataset.commentsSlug), { headers: { "Accept": "application/json" }, cache: "no-store" })
    .then(response => response.ok ? response.json() : Promise.reject(response.status))
    .then(data => showComments(data))
    .catch(() => {});
}

function showComments(data) {
  const lang = postComments.closest("[lang]").lang;
  const web = (url) => (typeof url === "string" && /^https?:\/\//i.test(url) ? url : null);
  const MAX = 280; // The number of characters of a long text that the card shows.
  const cut = (full) => {
    if (full.length <= MAX) return full;
    const part = full.slice(0, MAX);
    return part.slice(0, Math.max(part.lastIndexOf(" "), MAX * 0.6)).replace(/[\s,.;:–-]+$/, "") + "…";
  };

  const items = data.replies.map(reply => ({ ...reply, isReply: reply.inReplyTo !== data.object }))
    .concat((data.mentions || []).map(m => ({ ...m, webmention: true })))
    .sort((a, b) => new Date(a.published || 0) - new Date(b.published || 0));

  showCount(".post-meta-replies", items.length, "replies");
  showCount(".post-meta-likes", data.likes, "likes");
  showCount(".post-meta-boosts", data.boosts, "boosts");

  const list = postComments.querySelector(".post-comments-list");
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });
  const element = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const link = (className, href) => {
    const a = element("a", className);
    a.href = href;
    a.rel = "nofollow noopener ugc";
    a.target = "_blank";
    return a;
  };

  for (const reply of items) {
    const item = element("li", "post-comment" + (reply.isReply ? " is-reply" : ""));
    const author = link("post-comment-author", web(reply.author.url) || reply.url);
    if (web(reply.author.icon)) {
      const icon = element("img");
      icon.src = reply.author.icon;
      icon.alt = "";
      icon.width = icon.height = 32;
      icon.loading = "lazy";
      icon.referrerPolicy = "no-referrer";
      author.append(icon);
    }
    const name = reply.author.name || "?";
    author.append(element("span", "post-comment-name", name));
    // A website without microformats has the same name and handle (its domain): show it one time.
    if (reply.author.handle && reply.author.handle !== name) author.append(element("span", "post-comment-handle", reply.author.handle));
    const time = link("post-comment-date", reply.url);
    time.textContent = reply.published ? date.format(new Date(reply.published)) : new URL(reply.url).hostname;

    const content = element("div", "post-comment-content");
    if (!reply.webmention) {
      content.innerHTML = reply.content;
    } else if (reply.preview && (!reply.text || reply.kind === "mention")) {
      // A link preview of the page that mentions the post.
      const card = link("post-comment-card", reply.url);
      if (web(reply.preview.image)) {
        const image = element("img");
        image.src = reply.preview.image;
        image.alt = "";
        image.loading = "lazy";
        image.referrerPolicy = "no-referrer";
        card.append(image);
      }
      const text = element("div");
      text.append(element("strong", "", reply.preview.title));
      if (reply.preview.description) text.append(element("p", "", cut(reply.preview.description)));
      card.append(text);
      content.append(element("p", "post-comment-note", postComments.dataset.mentioned), card);
    } else {
      const paragraph = element("p");
      const full = reply.text || "";
      const title = reply.kind === "mention" ? (reply.name && !full.startsWith(reply.name) ? reply.name : postComments.dataset.mentioned) : null;
      if (title) paragraph.append(element("strong", "", title), full ? " " : "");
      const text = cut(full);
      paragraph.append(text);
      if (text !== full) {
        const more = link("post-comment-more", reply.url);
        more.textContent = postComments.dataset.more + " →";
        paragraph.append(" ", more);
      }
      content.append(paragraph);
    }

    if (reply.summary) {
      // A content warning: the text stays closed until the reader opens it.
      const details = element("details");
      details.append(element("summary", "", reply.summary), content);
      item.append(author, time, details);
    } else {
      item.append(author, time, content);
    }
    list.append(item);
  }
  list.hidden = !items.length;
  postComments.querySelector(".post-comments-empty").hidden = items.length > 0;
}

// "Reply from your instance": the reader writes the address of their instance (for example
// 0x3c.pl, or a handle like @me@0x3c.pl), and the script opens the post on that instance.
// The page for this depends on the software of the instance (from its NodeInfo):
// - Mastodon and most other servers: /authorize_interaction?uri=<object>
// - Misskey and its forks: /authorize-follow?acct=<object>
// - Pleroma and Akkoma: /ostatus_subscribe?acct=<object>
// - GoToSocial has no such page: the script copies the address of the object, and the reader
//   pastes it into the search of their app.
// If the instance does not answer, the script uses the page of Mastodon. The browser keeps the
// address of the instance for the next time.
const replyForm = document.querySelector(".post-reply[data-object]");
if (replyForm) {
  const input = replyForm.elements.instance;
  const KEY = "fediverse-instance";
  try { input.value = localStorage.getItem(KEY) || ""; } catch {}
  const MISSKEY = ["misskey", "sharkey", "firefish", "iceshrimp", "cherrypick", "foundkey", "catodon", "calckey", "meisskey"];
  const PLEROMA = ["pleroma", "akkoma"];
  // Software without a web page that opens a post from another server.
  const NO_WEB = ["gotosocial"];

  const hostOf = (value) => {
    const text = value.trim().replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0];
    const host = text.slice(text.lastIndexOf("@") + 1).toLowerCase();
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/.test(host) ? host : null;
  };
  const software = async (host) => {
    try {
      const signal = AbortSignal.timeout(3000);
      const index = await fetch("https://" + host + "/.well-known/nodeinfo", { signal }).then(r => r.json());
      const href = (index.links || []).map(l => l.href).filter(h => typeof h === "string" && h.startsWith("https://" + host + "/")).pop();
      return href ? String((await fetch(href, { signal }).then(r => r.json())).software.name).toLowerCase() : "";
    } catch {
      return "";
    }
  };

  input.addEventListener("input", () => input.setCustomValidity(""));
  replyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const host = hostOf(input.value);
    if (!host) {
      input.setCustomValidity(input.placeholder);
      input.reportValidity();
      return;
    }
    try { localStorage.setItem(KEY, host); } catch {}
    // Open the tab at once: a tab that a script opens later is stopped by the popup blocker.
    const tab = window.open("", "_blank");
    const name = await software(host);
    if (NO_WEB.includes(name)) {
      // This software has no page for this. Copy the address for the search of the app.
      if (tab) tab.close();
      const hint = replyForm.querySelector(".post-reply-hint");
      const object = replyForm.dataset.object;
      const done = () => { hint.textContent = replyForm.dataset.copied + " " + object; };
      if (navigator.clipboard) navigator.clipboard.writeText(object).then(done, done); else done();
      return;
    }
    const uri = encodeURIComponent(replyForm.dataset.object);
    const url = "https://" + host + (MISSKEY.includes(name) ? "/authorize-follow?acct=" + uri
      : PLEROMA.includes(name) ? "/ostatus_subscribe?acct=" + uri
      : "/authorize_interaction?uri=" + uri);
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      location.href = url;
    }
  });
}

// Live widgets: only the home page has them.
if (document.getElementById("track")) {
  // The API routes are in server/api/ and run on the backend (API_BASE, see webpack.config.js). The
  // backend keeps their responses for some minutes. Do not add a changing query (for example a time
  // stamp): each request then goes to Last.fm and OpenStreetMap.
  fetch(API_BASE + "/api/lastfm", {
      headers: {
        "Accept": "application/json"
      }
    })
    .then(response => response.ok ? response.json() : Promise.reject(response.status))
    .then(data => {
      document.getElementById("album-cover").src = data.recenttracks.track[0].image[3]["#text"] || "./assets/unknown-artist.png";
      document.getElementById("track").innerHTML = `${data.recenttracks.track[0].artist["#text"] || "Unknown Artist"}: ${data.recenttracks.track[0].name || "A beautiful song"}`;
    
      if (data.recenttracks.track[0]["@attr"] && data.recenttracks.track[0]["@attr"].nowplaying) {
        document.getElementById("track-status").innerHTML = "I'm listening to…"
        document.getElementById("track-ago").innerHTML = "Right now"
      } else {
        const agoString = getAgoString(data.recenttracks.track[0].date.uts);
        const minutes = Math.ceil((Date.now() / 1000 - data.recenttracks.track[0].date.uts) / 60);
      
        if (minutes < 60) {
          document.getElementById("track-status").innerHTML = "I just stopped listening to…"
        } else {
          document.getElementById("track-status").innerHTML = "Last played…"
        }
        document.getElementById("track-ago").innerHTML = agoString;
      }
    })
    // Without an answer, the card keeps its default text.
    .catch(() => {});
  
  // The area (a district, a town or a region), not the GPS position. See server/api/location.get.js.
  fetch(API_BASE + "/api/location", {
      headers: {
        "Accept": "application/json"
      }
    })
    .then(response => response.ok ? response.json() : Promise.reject(response.status))
    .then(last_seen => {
      // The names come from OpenStreetMap: write them as text, not as HTML.
      const comment = document.getElementById("position-comment");
      comment.textContent = last_seen.name || "Secret location";
      // The speed is there only on the move ("En route").
      if (last_seen.vel != null) {
        comment.append(document.createElement("br"), `Speed: ${Math.round(last_seen.vel)} km/h`);
      }

      document.getElementById("position-ago").innerHTML = getAgoString(last_seen.tst);

      if (last_seen.map_image) document.getElementById("position-map").src = last_seen.map_image;
    })
    .catch(() => {});
}
