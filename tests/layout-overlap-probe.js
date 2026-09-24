/* Text that is DRAWN on top of other text, counted honestly.
 *
 * A rect alone is not enough: content scrolled out of a panel still reports its
 * full box, so an unclipped check calls clipped content an overlap. Each rect is
 * therefore intersected with every scrolling ancestor's visible box first, and
 * anything with nothing left is not on screen and cannot overlap anything. */
window.__mcmOverlaps = (rootSelector) => {
  const clipped = (el) => {
    let r = el.getBoundingClientRect();
    let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    let p = el.parentElement;
    while (p) {
      const s = getComputedStyle(p);
      if (s.overflow !== 'visible' || s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const pr = p.getBoundingClientRect();
        box = {
          left: Math.max(box.left, pr.left),
          top: Math.max(box.top, pr.top),
          right: Math.min(box.right, pr.right),
          bottom: Math.min(box.bottom, pr.bottom),
        };
      }
      p = p.parentElement;
    }
    return box;
  };
  const leaves = [...document.querySelectorAll(`${rootSelector} *`)].filter((el) => {
    const t = (el.textContent || '').trim();
    if (!t || t.length > 80) return false;
    if ([...el.children].some((c) => (c.textContent || '').trim())) return false;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
    const b = clipped(el);
    return b.right - b.left > 4 && b.bottom - b.top > 4;
  });
  const pairs = [];
  for (let i = 0; i < leaves.length; i += 1) {
    for (let j = i + 1; j < leaves.length; j += 1) {
      const x = leaves[i], y = leaves[j];
      if (x.contains(y) || y.contains(x)) continue;
      const a = clipped(x), b = clipped(y);
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 3 && h > 3) {
        pairs.push({
          a: (x.textContent || '').trim().slice(0, 40),
          b: (y.textContent || '').trim().slice(0, 40),
          overlap: `${Math.round(w)}x${Math.round(h)}`,
        });
      }
    }
  }
  return pairs;
};
