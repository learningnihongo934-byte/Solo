// Tiny, safe markdown for posts and comments: paragraphs, **bold**, *italic*, `code`,
// > quotes, - lists, ~~strike~~, links, bare URLs, u/ and s/ links. Everything else is escaped.
(function () {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function inline(s) {
    s = esc(s);
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank">$1</a>');
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank">$2</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/&gt;!(.+?)!&lt;/g, '<span class="spoiler" title="Spoiler: click to show">$1</span>');
    s = s.replace(/(^|[\s(])\/?u\/([A-Za-z0-9_-]{2,24})/g, '$1<a href="#/u/$2">u/$2</a>');
    s = s.replace(/(^|[\s(])\/?[rs]\/([A-Za-z0-9_]{2,21})/g, '$1<a href="#/s/$2">s/$2</a>');
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
    return s;
  }
  window.md = function (text) {
    const lines = (text || '').replace(/\r/g, '').split('\n');
    const out = [];
    let para = [], list = null, quote = [];
    const flushPara = () => { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } };
    const flushList = () => { if (list) { out.push(`<${list.type}>` + list.items.map(i => '<li>' + inline(i) + '</li>').join('') + `</${list.type}>`); list = null; } };
    const flushQuote = () => { if (quote.length) { out.push('<blockquote>' + window.md(quote.join('\n')) + '</blockquote>'); quote = []; } };
    for (const raw of lines) {
      const line = raw.replace(/^#{1,6}\s+/, '');
      let m;
      if (/^\s*>(?!!)/.test(line)) { flushPara(); flushList(); quote.push(line.replace(/^\s*>\s?/, '')); continue; }
      flushQuote();
      if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { flushPara(); if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; } list.items.push(m[1]); continue; }
      if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flushPara(); if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; } list.items.push(m[1]); continue; }
      if (!line.trim()) { flushPara(); flushList(); continue; }
      flushList();
      para.push(line);
    }
    flushPara(); flushList(); flushQuote();
    return out.join('');
  };
  window.esc = esc;
})();
