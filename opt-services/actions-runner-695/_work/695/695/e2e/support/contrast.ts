import type { Page } from '@playwright/test';

/* Text below the WCAG AA floor inside `root` (text nodes and empty fields' placeholders). The colour
   behind each one is the stack of backgrounds up to the first solid one, see-through layers blended. */
export const lowContrast = (page: Page, root: string) =>
  page.locator(root).first().evaluate((rootEl) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgba = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    /* canvas premultiplies; a fully transparent pixel reads 0,0,0,0 */
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const behind = (el: Element) => {
      const layers: number[][] = [];
      for (let n: Element | null = el; n; n = n.parentElement) {
        const c = rgba(getComputedStyle(n).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 0.99) break;
      }
      let base = [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
      return base;
    };
    const faded = (el: Element) => {
      let o = 1;
      for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
      return o < 0.5;
    };
    const out: string[] = [];
    const judge = (el: Element, colour: string, label: string, cs: CSSStyleDeclaration) => {
      const bg = behind(el);
      const fg = over(rgba(colour), bg);
      const a = lum(fg), b = lum(bg);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
      const need = size >= 18.66 || (bold && size >= 14) ? 3 : 4.5;
      const hex = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      const cls = String((el as HTMLElement).className || el.tagName.toLowerCase()).split(/\s+/).slice(0, 3).join('.');
      if (ratio < need - 0.01) out.push(`${label.slice(0, 24)} ${ratio.toFixed(2)}:1 ${hex(fg)} on ${hex(bg)} [${cls}]`);
    };
    rootEl.querySelectorAll('*').forEach((el) => {
      if (el.closest('svg, [aria-hidden="true"], [disabled], [aria-disabled="true"]')) return;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || faded(el)) return;
      if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.placeholder && !el.value)
        judge(el, getComputedStyle(el, '::placeholder').color, `placeholder "${el.placeholder}"`, cs);
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (own) judge(el, cs.color, el.textContent!.trim(), cs);
    });
    return out;
  });

