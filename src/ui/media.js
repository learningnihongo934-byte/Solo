// Image posts drawn by the app: original meme templates (with Solo's own cartoon faces) and
// screenshot-style cards (a short social post, a text-message chat, a phone note).
(function () {
  const e = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function rng(seed) { let x = (seed >>> 0) || 7; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 10000) / 10000; }; }
  const BG = ['#ff6b6b', '#4dabf7', '#51cf66', '#fcc419', '#9775fa', '#ff922b', '#20c997', '#f06595', '#5c7cfa', '#94d82d'];
  const SKIN = ['#fff4e6', '#ffe8cc', '#f3d9c2', '#e8c39e', '#d9a679', '#b97f55', '#8d5a3b', '#ffffff'];
  const ink = '#1d1f21';

  function wrap(text, max) {
    const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
    let cur = '';
    for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
    if (cur) lines.push(cur);
    return lines.slice(0, 5);
  }
  // multi-line text block centered on (x, y)
  function block(text, x, y, { size = 40, max = 22, fill = '#fff', stroke = ink, weight = 900, family = "Impact, 'Arial Black', 'Helvetica Neue', sans-serif", anchor = 'middle', upper = true, valign = 'middle' } = {}) {
    const lines = wrap(upper ? String(text).toUpperCase() : text, max);
    const lh = size * 1.1;
    const y0 = valign === 'top' ? y + size : valign === 'bottom' ? y - (lines.length - 1) * lh : y - ((lines.length - 1) * lh) / 2 + size * 0.35;
    return `<text x="${x}" text-anchor="${anchor}" font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${fill}" ${stroke ? `stroke="${stroke}" stroke-width="${size / 9}" paint-order="stroke" stroke-linejoin="round"` : ''}>${lines.map((l, i) => `<tspan x="${x}" y="${(y0 + i * lh).toFixed(1)}">${e(l)}</tspan>`).join('')}</text>`;
  }

  // a cartoon face with an expression, drawn at (cx, cy) with radius r
  function face(cx, cy, r, expr, skin, shirt) {
    const s = r / 10, X = v => (cx + v * s).toFixed(1), Y = v => (cy + v * s).toFixed(1);
    let eyes = '', mouth = '', extra = '';
    switch (expr) {
      case 'no':
        eyes = `<path d="M${X(-5)} ${Y(-2)}h3.5M${X(1.5)} ${Y(-2)}h3.5" stroke="${ink}" stroke-width="${s * 0.9}" stroke-linecap="round"/>`;
        mouth = `<path d="M${X(-3)} ${Y(4.5)}q${3 * s} ${-2.2 * s} ${6 * s} 0" stroke="${ink}" stroke-width="${s * 0.9}" fill="none" stroke-linecap="round"/>`;
        extra = '';
        break;
      case 'yes':
        eyes = `<path d="M${X(-5.5)} ${Y(-1)}q${2 * s} ${-2.5 * s} ${4 * s} 0M${X(1.5)} ${Y(-1)}q${2 * s} ${-2.5 * s} ${4 * s} 0" stroke="${ink}" stroke-width="${s * 0.9}" fill="none" stroke-linecap="round"/>`;
        mouth = `<path d="M${X(-4)} ${Y(2.5)}q${4 * s} ${5 * s} ${8 * s} 0z" fill="${ink}"/><path d="M${X(-1.8)} ${Y(4.6)}q${1.8 * s} ${1.2 * s} ${3.6 * s} 0" fill="#ff8787"/>`;
        extra = `<ellipse cx="${X(-6.5)}" cy="${Y(2)}" rx="${1.8 * s}" ry="${1 * s}" fill="#ff8787" opacity=".6"/><ellipse cx="${X(6.5)}" cy="${Y(2)}" rx="${1.8 * s}" ry="${1 * s}" fill="#ff8787" opacity=".6"/>`;
        break;
      case 'shock':
        eyes = `<circle cx="${X(-3.5)}" cy="${Y(-2)}" r="${2.4 * s}" fill="#fff" stroke="${ink}" stroke-width="${s * 0.5}"/><circle cx="${X(3.5)}" cy="${Y(-2)}" r="${2.4 * s}" fill="#fff" stroke="${ink}" stroke-width="${s * 0.5}"/><circle cx="${X(-3.5)}" cy="${Y(-2)}" r="${0.9 * s}" fill="${ink}"/><circle cx="${X(3.5)}" cy="${Y(-2)}" r="${0.9 * s}" fill="${ink}"/>`;
        mouth = `<ellipse cx="${X(0)}" cy="${Y(4.5)}" rx="${1.8 * s}" ry="${2.4 * s}" fill="${ink}"/>`;
        break;
      case 'smug':
        eyes = `<path d="M${X(-5.5)} ${Y(-2)}h4M${X(1.5)} ${Y(-2)}h4" stroke="${ink}" stroke-width="${s * 0.9}" stroke-linecap="round"/><path d="M${X(-5.5)} ${Y(-1.2)}q${2 * s} ${1.2 * s} ${4 * s} 0M${X(1.5)} ${Y(-1.2)}q${2 * s} ${1.2 * s} ${4 * s} 0" stroke="${ink}" stroke-width="${s * 0.5}" fill="none"/>`;
        mouth = `<path d="M${X(-3)} ${Y(3.5)}q${4 * s} ${2.5 * s} ${6.5 * s} ${-1.5 * s}" stroke="${ink}" stroke-width="${s * 0.9}" fill="none" stroke-linecap="round"/>`;
        break;
      case 'think':
        eyes = `<circle cx="${X(-3.5)}" cy="${Y(-2.5)}" r="${1.1 * s}" fill="${ink}"/><circle cx="${X(3.5)}" cy="${Y(-2.5)}" r="${1.1 * s}" fill="${ink}"/><path d="M${X(-5.5)} ${Y(-5.5)}l${3.5 * s} ${-1 * s}M${X(2)} ${Y(-6.5)}l${3.5 * s} ${1 * s}" stroke="${ink}" stroke-width="${s * 0.6}" stroke-linecap="round"/>`;
        mouth = `<path d="M${X(-2.5)} ${Y(4)}h${5 * s}" stroke="${ink}" stroke-width="${s * 0.9}" stroke-linecap="round"/>`;
        extra = `<circle cx="${X(4)}" cy="${Y(9)}" r="${2.6 * s}" fill="${skin}" stroke="rgba(0,0,0,.25)" stroke-width="${s * 0.4}"/>`;
        break;
      default: // cry-laugh
        eyes = `<path d="M${X(-5.5)} ${Y(-1.5)}l${2 * s} ${-1.5 * s}l${2 * s} ${1.5 * s}M${X(1.5)} ${Y(-1.5)}l${2 * s} ${-1.5 * s}l${2 * s} ${1.5 * s}" stroke="${ink}" stroke-width="${s * 0.9}" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M${X(-6)} ${Y(0)}q${-1 * s} ${3 * s} 0 ${4 * s}M${X(6)} ${Y(0)}q${1 * s} ${3 * s} 0 ${4 * s}" stroke="#4dabf7" stroke-width="${s * 1.2}" fill="none" stroke-linecap="round"/>`;
        mouth = `<path d="M${X(-4.5)} ${Y(2)}q${4.5 * s} ${6 * s} ${9 * s} 0z" fill="${ink}"/>`;
    }
    return `<g><path d="M${X(-11)} ${Y(14)}c${1 * s} ${-4 * s} ${5 * s} ${-5.5 * s} ${11 * s} ${-5.5 * s}s${10 * s} ${1.5 * s} ${11 * s} ${5.5 * s}v${6 * s}h${-22 * s}z" fill="${shirt}"/><ellipse cx="${cx}" cy="${cy}" rx="${10 * s}" ry="${9.6 * s}" fill="${skin}" stroke="rgba(0,0,0,.18)" stroke-width="${s * 0.4}"/>${eyes}${mouth}${extra}</g>`;
  }

  window.memeSvg = function (m) {
    const r = rng(m.seed || 1), t = m.texts || [];
    const bg = BG[Math.floor(r() * BG.length)], skin = SKIN[Math.floor(r() * SKIN.length)], shirt = BG[Math.floor(r() * BG.length)];
    const skin2 = SKIN[Math.floor(r() * SKIN.length)], shirt2 = BG[Math.floor(r() * BG.length)];
    const W = 600;
    switch (m.template) {
      case 'nah-yeah': {
        const H = 560;
        return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="#fff"/>
          <rect width="260" height="280" fill="${bg}"/><rect y="280" width="260" height="280" fill="${shirt2}"/>
          <clipPath id="a${m.seed}"><rect width="260" height="280"/></clipPath><clipPath id="b${m.seed}"><rect y="280" width="260" height="280"/></clipPath>
          <g clip-path="url(#a${m.seed})">${face(130, 130, 92, 'no', skin, shirt)}</g><g clip-path="url(#b${m.seed})">${face(130, 410, 92, 'yes', skin, shirt)}</g>
          <path d="M0 280h${W}M260 0v${H}" stroke="#111" stroke-width="4"/>
          ${block(t[0], 430, 140, { size: 30, max: 14, fill: '#111', stroke: null, family: "'Helvetica Neue', Arial, sans-serif", weight: 800, upper: false })}
          ${block(t[1], 430, 420, { size: 30, max: 14, fill: '#111', stroke: null, family: "'Helvetica Neue', Arial, sans-serif", weight: 800, upper: false })}</svg>`;
      }
      case 'chart': {
        const H = 460, labels = t.slice(1, 4), hs = [60, 85, 520];
        return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="#fff"/>
          ${block(t[0], W / 2, 26, { size: 26, max: 34, fill: '#111', stroke: null, family: "'Helvetica Neue', Arial, sans-serif", weight: 800, upper: false, valign: 'top' })}
          <path d="M70 120v270h480" stroke="#111" stroke-width="3" fill="none"/>
          ${labels.map((l, i) => { const x = 110 + i * 150, h = Math.min(hs[i], 330); return `<rect x="${x}" y="${390 - h}" width="100" height="${h}" fill="${[BG[1], BG[2], BG[0]][i]}"/>${i === 2 ? `<path d="M${x} ${390 - h}l12 -14l14 14l14 -14l14 14l14 -14l14 14l14 -14" stroke="#fff" stroke-width="4" fill="none"/>` : ''}${block(l, x + 50, 412, { size: 18, max: 13, fill: '#111', stroke: null, family: "'Helvetica Neue', Arial, sans-serif", weight: 700, upper: false, valign: 'top' })}`; }).join('')}</svg>`;
      }
      case 'levels': {
        const H = 600, rows = t.slice(0, 4);
        return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="#fff"/>
          <defs><radialGradient id="g${m.seed}"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#ffe066"/><stop offset=".7" stop-color="#ff922b" stop-opacity=".7"/><stop offset="1" stop-color="#ff922b" stop-opacity="0"/></radialGradient></defs>
          ${rows.map((l, i) => { const y = i * 150; return `<rect y="${y}" width="${W}" height="150" fill="${i % 2 ? '#f8f9fa' : '#fff'}"/><rect x="300" y="${y}" width="300" height="150" fill="${['#e9ecef', '#d0bfff', '#748ffc', '#212529'][i]}"/>
            <circle cx="450" cy="${y + 75}" r="${30 + i * 18}" fill="url(#g${m.seed})" opacity="${0.15 + i * 0.28}"/>${face(450, y + 72, 34, ['think', 'smug', 'shock', 'yes'][i], skin, shirt)}
            ${block(l, 150, y + 75, { size: 24, max: 18, fill: '#111', stroke: null, family: "'Helvetica Neue', Arial, sans-serif", weight: 800, upper: false })}`; }).join('')}
          <path d="M300 0v${H}M0 150h${W}M0 300h${W}M0 450h${W}" stroke="#111" stroke-width="3"/></svg>`;
      }
      case 'versus': {
        const H = 460;
        return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="${bg}"/>
          ${block(t[0], W / 2, 18, { size: 34, max: 26, valign: 'top' })}
          <clipPath id="v${m.seed}"><rect y="120" width="${W}" height="${H - 120}"/></clipPath>
          <g clip-path="url(#v${m.seed})">${face(160, 270, 95, 'smug', skin, shirt)}${face(440, 270, 95, 'shock', skin2, shirt2)}</g>
          <text x="300" y="290" text-anchor="middle" font-family="Impact, 'Arial Black', sans-serif" font-size="56" fill="#fff" stroke="${ink}" stroke-width="6" paint-order="stroke">VS</text>
          ${block(t[1], 160, 430, { size: 28, max: 14 })}${block(t[2] || '', 440, 430, { size: 28, max: 14 })}</svg>`;
      }
      default: { // react
        const H = 600, expr = ['shock', 'smug', 'think', 'laugh', 'no'][Math.floor(r() * 5)];
        return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="${bg}"/>
          <circle cx="300" cy="320" r="250" fill="#fff" opacity=".18"/><clipPath id="r${m.seed}"><rect width="${W}" height="${H}"/></clipPath><g clip-path="url(#r${m.seed})">${face(300, 330, 175, expr, skin, shirt)}</g>
          ${block(t[0], W / 2, 18, { size: 46, max: 20, valign: 'top' })}${block(t[1] || '', W / 2, H - 22, { size: 46, max: 20, valign: 'bottom' })}</svg>`;
      }
    }
  };

  const when = ts => { const h = Math.max(1, Math.round((Date.now() - ts) / 36e5)); return h < 24 ? h + 'h' : Math.round(h / 24) + 'd'; };
  const kfmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n);
  window.shotHtml = function (s) {
    const face = window.avatarSvg ? avatarSvg(s.handle || s.name || 'x') : '';
    if (s.style === 'texts') {
      return `<div class="shot texts"><div class="tx-head"><span class="tx-av">${face}</span><b>${e(s.name || 'Contact')}</b></div>
        <div class="tx-log">${(s.lines || []).map(l => `<div class="tx ${l.from === 'me' ? 'me' : ''}"><span>${e(l.text)}</span></div>`).join('')}</div></div>`;
    }
    if (s.style === 'notes') {
      return `<div class="shot notes"><div class="nt-bar"><span>‹ Notes</span><span>Done</span></div><h4>${e(s.name || 'Note')}</h4><div class="nt-body">${e(s.text).replace(/\n/g, '<br>')}</div></div>`;
    }
    const n = s.likes || 100;
    return `<div class="shot chirp"><div class="ch-head"><span class="ch-av">${face}</span><div><b>${e(s.name || 'someone')}</b><span>@${e(s.handle || 'someone')} · ${when(s.at || Date.now())}</span></div></div>
      <div class="ch-text">${e(s.text).replace(/\n/g, '<br>')}</div>
      <div class="ch-acts"><span>↩ ${kfmt(Math.round(n * 0.04))}</span><span>⟲ ${kfmt(Math.round(n * 0.12))}</span><span>♡ ${kfmt(n)}</span></div></div>`;
  };

  // the big media block under a post title (feed and thread page)
  window.mediaHtml = function (p, href) {
    let inner = '';
    if (p.image) inner = `<img src="${e(p.image)}" alt="" loading="lazy">`;
    else if (p.meme) inner = `<div class="meme">${memeSvg(p.meme)}</div>`;
    else if (p.shot) inner = shotHtml(p.shot);
    if (!inner) return '';
    const cls = p.image ? 'photo' : p.meme ? 'memeframe' : 'shotframe';
    return href ? `<a class="media-frame ${cls}" href="${href}">${inner}</a>` : `<div class="media-frame ${cls}">${inner}</div>`;
  };
})();
