/* Shared drawing helpers for the course. Chapters call these when a step is drawn. */
window.CH = window.CH || [];
window.L = (() => {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const T = (x, y, s, o = {}) =>
    `<text x="${x}" y="${y}" font-size="${o.size || 13}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}` +
    `${o.bold ? ' font-weight="700"' : ''} fill="${o.fill || 'currentColor'}"${o.op != null ? ` opacity="${o.op}"` : ''}>${o.raw ? s : esc(s)}</text>`;
  const box = (x, y, w, h, o = {}) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 8}" fill="${o.fill || 'var(--panel)'}"` +
    ` stroke="${o.stroke || 'currentColor'}" stroke-width="${o.sw ?? 2}"${o.dash ? ' stroke-dasharray="6 5"' : ''}` +
    ` opacity="${o.op ?? 1}"/>`;
  const line = (x1, y1, x2, y2, o = {}) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c || 'currentColor'}" stroke-width="${o.w || 2}"` +
    `${o.dash ? ' stroke-dasharray="6 5"' : ''}${o.arrow ? ' marker-end="url(#ar)"' : ''}${o.op != null ? ` opacity="${o.op}"` : ''}/>`;
  const arrow = (x1, y1, x2, y2, o = {}) => line(x1, y1, x2, y2, Object.assign({c: 'var(--acc)', w: 2.5, arrow: true}, o));
  const curve = (x1, y1, x2, y2, o = {}) => {
    const mx = (x1 + x2) / 2;
    return `<path d="M${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${o.c || 'var(--acc)'}"` +
      ` stroke-width="${o.w || 2.5}" marker-end="url(#ar)"${o.dash ? ' stroke-dasharray="6 5"' : ''}/>`;
  };
  const chip = (x, y, w, s, o = {}) =>
    `<rect x="${x}" y="${y}" width="${w}" height="26" rx="13" fill="${o.fill || 'var(--accbg)'}" stroke="${o.stroke || 'var(--acc)'}"/>` +
    T(x + w / 2, y + 18, s, {anchor: 'middle', size: o.size || 12});
  const g = (cls, inner, delay = 0) => `<g class="${cls}" style="animation-delay:${delay}s">${inner}</g>`;
  const defs = `<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">` +
    `<path d="M0 0L10 5L0 10z" fill="var(--acc)"/></marker></defs>`;
  const fmt = n => Number(n).toLocaleString('vi-VN');
  return {esc, T, box, line, arrow, curve, chip, g, defs, fmt};
})();
