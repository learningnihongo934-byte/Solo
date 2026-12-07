// output that ran out of tokens mid-way: cut back to the last complete object and close the brackets
function repairJson(text) {
  for (let pos = text.lastIndexOf('}'), tries = 0; pos > 0 && tries < 60; pos = text.lastIndexOf('}', pos - 1), tries++) {
    const cut = text.slice(0, pos + 1);
    const stack = [];
    let inStr = false, esc = false;
    for (const ch of cut) {
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') stack.push(ch);
      else if (ch === '}' || ch === ']') stack.pop();
    }
    if (inStr) continue;
    const closed = cut + stack.reverse().map(c => (c === '{' ? '}' : ']')).join('');
    try { return JSON.parse(closed); } catch { /* try an earlier cut */ }
  }
  return null;
}

module.exports = { repairJson };
