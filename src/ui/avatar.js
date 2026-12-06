// Little generated characters for avatars: every username always gets the same face.
// Round head, a face, maybe a hat or headphones; all drawn as inline SVG from a hash of the name.
(function () {
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { let x = seed || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 10000) / 10000; }; }
  const SKIN = ['#ffffff', '#fff4e6', '#ffe8cc', '#f3d9c2', '#e8c39e', '#d9a679', '#b97f55', '#8d5a3b', '#e7f5ff', '#f3f0ff', '#ebfbee'];
  const HAT = ['#212529', '#e03131', '#1971c2', '#2f9e44', '#f08c00', '#7048e8', '#c2255c', '#0c8599', '#f8f9fa', '#5c940d'];
  const ink = '#1d1f21';

  function eyes(r, y) {
    const k = Math.floor(r() * 8), l = 15.5, rr = 24.5;
    switch (k) {
      case 0: return `<circle cx="${l}" cy="${y}" r="1.9" fill="${ink}"/><circle cx="${rr}" cy="${y}" r="1.9" fill="${ink}"/>`;
      case 1: return `<ellipse cx="${l}" cy="${y}" rx="1.6" ry="2.4" fill="${ink}"/><ellipse cx="${rr}" cy="${y}" rx="1.6" ry="2.4" fill="${ink}"/><circle cx="${l + .5}" cy="${y - .9}" r=".6" fill="#fff"/><circle cx="${rr + .5}" cy="${y - .9}" r=".6" fill="#fff"/>`;
      case 2: return `<path d="M${l - 2} ${y}q2 -2 4 0M${rr - 2} ${y}q2 -2 4 0" stroke="${ink}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
      case 3: return `<path d="M${l - 2} ${y - .5}h4M${rr - 2} ${y - .5}h4" stroke="${ink}" stroke-width="1.5" stroke-linecap="round"/>`;
      case 4: return `<rect x="${l - 4}" y="${y - 2.6}" width="7.5" height="5" rx="2" fill="${ink}"/><rect x="${rr - 3.5}" y="${y - 2.6}" width="7.5" height="5" rx="2" fill="${ink}"/><path d="M${l + 3.5} ${y - 1}h${rr - l - 7}" stroke="${ink}" stroke-width="1.2"/>`;
      case 5: return `<circle cx="${l}" cy="${y}" r="1.9" fill="${ink}"/><path d="M${rr - 2} ${y}q2 2 4 0" stroke="${ink}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
      case 6: return `<circle cx="${l}" cy="${y}" r="3.3" fill="none" stroke="${ink}" stroke-width="1.1"/><circle cx="${rr}" cy="${y}" r="3.3" fill="none" stroke="${ink}" stroke-width="1.1"/><path d="M${l + 3.3} ${y}h${rr - l - 6.6}" stroke="${ink}" stroke-width="1.1"/><circle cx="${l}" cy="${y}" r="1.2" fill="${ink}"/><circle cx="${rr}" cy="${y}" r="1.2" fill="${ink}"/>`;
      default: return `<circle cx="${l}" cy="${y}" r="2.6" fill="#fff" stroke="${ink}" stroke-width=".8"/><circle cx="${rr}" cy="${y}" r="2.6" fill="#fff" stroke="${ink}" stroke-width=".8"/><circle cx="${l + .6}" cy="${y + .3}" r="1.2" fill="${ink}"/><circle cx="${rr + .6}" cy="${y + .3}" r="1.2" fill="${ink}"/>`;
    }
  }
  function mouth(r, y) {
    const k = Math.floor(r() * 7);
    switch (k) {
      case 0: return `<path d="M17 ${y}q3 3 6 0" stroke="${ink}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
      case 1: return `<path d="M17.5 ${y + 1}h5" stroke="${ink}" stroke-width="1.4" stroke-linecap="round"/>`;
      case 2: return `<path d="M16.5 ${y}q3.5 4.5 7 0z" fill="${ink}"/><path d="M18.5 ${y + 1.7}q1.5 1.2 3 0" fill="#ff8787"/>`;
      case 3: return `<ellipse cx="20" cy="${y + 1}" rx="1.6" ry="1.9" fill="${ink}"/>`;
      case 4: return `<path d="M17 ${y + 1.5}q3 -2.5 6 0" stroke="${ink}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
      case 5: return `<path d="M17 ${y}q1.5 1.5 3 0q1.5 1.5 3 0" stroke="${ink}" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
      default: return `<path d="M17 ${y}q3 3 6 0" stroke="${ink}" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M21 ${y + 1.4}q1 2 2 .2" fill="#ff6b6b"/>`;
    }
  }
  function top(r, skin) {
    const c = HAT[Math.floor(r() * HAT.length)], k = Math.floor(r() * 10);
    switch (k) {
      case 0: return `<path d="M9 15.5a11 11 0 0 1 22 0z" fill="${c}"/><rect x="8" y="14" width="24" height="3.2" rx="1.6" fill="${c}" opacity=".85"/><circle cx="20" cy="4.2" r="2" fill="${c}"/>`; // beanie
      case 1: return `<path d="M9.5 15a10.5 9 0 0 1 21 0z" fill="${c}"/><path d="M28 14.2h8.5a1.5 1.5 0 0 1 0 3H28z" fill="${c}"/>`; // cap
      case 2: return `<path d="M7.5 21a12.5 12.5 0 0 1 25 0" stroke="${ink}" stroke-width="2" fill="none"/><rect x="5" y="18" width="5" height="8" rx="2.5" fill="${c}"/><rect x="30" y="18" width="5" height="8" rx="2.5" fill="${c}"/>`; // headphones
      case 3: return `<path d="M20 9V4" stroke="${ink}" stroke-width="1.3"/><circle cx="20" cy="3.5" r="2" fill="${c}"/>`; // antenna
      case 4: return `<path d="M11 9l4 4 5-6 5 6 4-4-1.5 7h-15z" fill="#fcc419" stroke="#e67700" stroke-width=".8" stroke-linejoin="round"/>`; // crown
      case 5: return `<path d="M20 9.5l-5-3v6zM20 9.5l5-3v6z" fill="${c}"/><circle cx="20" cy="9.5" r="1.5" fill="${c}"/>`; // bow
      case 6: return `<path d="M9.5 15.5c1-6 5.5-8.5 10.5-8.5s9.5 2.5 10.5 8.5c-3-2-6-3-10.5-3s-7.5 1-10.5 3z" fill="${c}"/>`; // hair
      case 7: return `<path d="M10 14c2-5 6-6.5 10-6.5 1.5-2.5 4-3 6-2-1 1-1.5 2-1.4 3 3 1.5 5 3.5 5.4 5.5-3-1.5-6.5-2.2-10-2.2s-7 .8-10 2.2z" fill="${c}"/>`; // swoop
      default: return '';
    }
  }
  const cache = new Map();
  window.avatarSvg = function (name) {
    if (cache.has(name)) return cache.get(name);
    let svg;
    if (name === 'AutoModerator') {
      svg = `<svg viewBox="4 3 32 32" aria-hidden="true"><rect x="9" y="12" width="22" height="19" rx="5" fill="#e9ecef"/><path d="M20 12V7" stroke="${ink}" stroke-width="1.4"/><circle cx="20" cy="6" r="2" fill="#51cf66"/><rect x="13" y="18" width="5" height="4" rx="1" fill="${ink}"/><rect x="22" y="18" width="5" height="4" rx="1" fill="${ink}"/><path d="M15 26.5h10" stroke="${ink}" stroke-width="1.5" stroke-linecap="round"/><path d="M6 40c1-6 6-8.5 14-8.5s13 2.5 14 8.5z" fill="#adb5bd"/></svg>`;
    } else {
      const r = rng(hash(name));
      const skin = SKIN[Math.floor(r() * SKIN.length)];
      const shirt = HAT[Math.floor(r() * HAT.length)];
      const blush = r() < 0.35 ? `<ellipse cx="12.5" cy="25" rx="2" ry="1.2" fill="#ff8787" opacity=".55"/><ellipse cx="27.5" cy="25" rx="2" ry="1.2" fill="#ff8787" opacity=".55"/>` : '';
      const e = eyes(r, 20.5), m = mouth(r, 26), t = top(r, skin);
      svg = `<svg viewBox="4 3 32 32" aria-hidden="true"><path d="M5 40c1.5-6 7-8 15-8s13.5 2 15 8z" fill="${shirt}"/><ellipse cx="20" cy="21" rx="11.5" ry="11" fill="${skin}" stroke="rgba(0,0,0,.12)" stroke-width=".6"/>${blush}${e}${m}${t}</svg>`;
    }
    cache.set(name, svg);
    return svg;
  };
})();
