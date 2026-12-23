import { PANEL_NAMES, type Catch, type Design } from '../core/index.ts';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

/** A plan of one groove with its pin. Columns are the groove board's notches, rows the pin board's. */
export function catchMap(design: Design, c: Catch, without: number): HTMLElement {
  const cols = design.notches[c.groove]!;
  const rows = c.rows.length;
  const svg = el('svg', { viewBox: `-1 -1 ${cols * 10 + 2} ${rows * 10 + 2}`, width: cols * 13 + 3, height: rows * 13 + 3, 'aria-hidden': 'true' });
  svg.append(el('rect', { class: 'wood', x: -1, y: -1, width: cols * 10 + 2, height: rows * 10 + 2, rx: 1.5 }));
  const carved = (p: number, q: number): boolean => ((c.rows[p] ?? 0) >> q & 1) === 1;
  for (let p = 0; p < rows; p++) for (let q = 0; q < cols; q++) {
    if (!carved(p, q)) continue;
    svg.append(el('rect', {
      class: 'cut', x: q * 10 + 1, y: p * 10 + 1, width: carved(p, q + 1) ? 12 : 8, height: 8, rx: 1,
    }));
    if (carved(p + 1, q)) svg.append(el('rect', { class: 'cut', x: q * 10 + 1, y: p * 10 + 1, width: 8, height: 12, rx: 1 }));
    if (carved(p, q + 1) && carved(p + 1, q) && carved(p + 1, q + 1)) {
      svg.append(el('rect', { class: 'cut', x: q * 10 + 5, y: p * 10 + 5, width: 10, height: 10 }));
    }
  }
  svg.append(el('circle', { cx: 5, cy: 5, r: 2.9 }));
  const item = document.createElement('li');
  const text = document.createElement('p');
  const pin = PANEL_NAMES[c.pin]!;
  const groove = PANEL_NAMES[c.groove]!;
  text.append(`${pin.charAt(0).toUpperCase()}${pin.slice(1)} pin, ${groove} groove`);
  const small = document.createElement('small');
  small.textContent = `${without} ${without === 1 ? 'move' : 'moves'} without it`;
  text.append(small);
  item.append(svg, text);
  return item;
}
