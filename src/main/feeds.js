// Real headlines for news threads: Google News search RSS per interest, plus any feeds you add.
const cache = new Map(); // url -> { at, items }

function decode(s) {
  return (s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
}

function parse(xml) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    let link = decode(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? m[1] : ''; }
    let title = decode(tag(b, 'title'));
    let source = decode(tag(b, 'source'));
    // Google News titles end with " - Source"
    if (!source) { const m = title.match(/ - ([^-]{2,40})$/); if (m) source = m[1]; }
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
    const date = Date.parse(decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated'))) || Date.now();
    const desc = decode(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content')).slice(0, 600);
    if (title && link) items.push({ title, link, source, date, desc: desc === title ? '' : desc });
  }
  return items;
}

async function get(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.items;
  const r = await fetch(url, { headers: { 'User-Agent': 'Solo/1.0 (RSS reader)' }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('feed ' + r.status);
  const items = parse(await r.text());
  cache.set(url, { at: Date.now(), items });
  return items;
}

function googleNews(topic) {
  return `https://news.google.com/rss/search?q=${encodeURIComponent((topic.includes(' ') ? `"${topic}"` : topic) + ' when:3d')}&hl=en-US&gl=US&ceid=US:en`;
}

// An unseen recent headline about `topic`, or null.
async function headline(topic, customFeeds, seen) {
  const urls = [googleNews(topic), ...customFeeds.filter(f => f.tag === topic).map(f => f.url)];
  const all = [];
  for (const u of urls) {
    try { all.push(...await get(u)); } catch { /* offline or bad feed */ }
  }
  const cut = Date.now() - 4 * 864e5;
  const fresh = all.filter(i => !seen[i.link] && i.date > cut);
  if (!fresh.length) return null;
  fresh.sort((a, b) => b.date - a.date);
  return fresh[Math.floor(Math.random() * Math.min(8, fresh.length))];
}

module.exports = { headline, parse };
