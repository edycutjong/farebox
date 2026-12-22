/** The signature object: a streetcar transfer slip with the farebox die punched through it. */
const NS = 'http://www.w3.org/2000/svg';
/** The die: a four-petal flower, the same hole on every ticket, because one key signs them all. */
export const DIE = 'M0,-2.2C-7.5,-7 -5.5,-12.5 0,-12.5S7.5,-7 2.2,0C7,-7.5 12.5,-5.5 12.5,0S7,7.5 0,2.2C7.5,7 5.5,12.5 0,12.5S-7.5,7 -2.2,0C-7,7.5 -12.5,5.5 -12.5,0S-7,-7.5 0,-2.2Z';

let ids = 0;
function random(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
function torn(w: number, r: () => number, amp: number): string {
  const n = Math.round(w / 7);
  let d = '';
  for (let i = 0; i <= n; i++) d += `${i ? 'L' : 'M'}${((i * w) / n).toFixed(1)},${(r() * amp).toFixed(1)} `;
  return d;
}
function svg(markup: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(`<svg xmlns="${NS}" ${markup}`, 'image/svg+xml');
  return document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
}
const safe = (s: string) => s.replace(/[^\w .:…+×/-]/g, '');

export function slip({ serial, epochKey = '', punched = false }: { serial: string; epochKey?: string; punched?: boolean }): SVGSVGElement {
  const [w, h] = [300, 620];
  const id = `slip${ids++}`;
  const s = safe(serial).toUpperCase();
  const body = `${torn(w, random(serial), 7)}L${w},${h} L0,${h}Z`;
  let numbers = '';
  // The number columns stay unpunched: a day or an hour on a ticket would be a mark.
  for (let i = 0; i < 31; i++) numbers += `<text x="15" y="${64 + i * 17.4}">${i + 1}</text><path d="M4,${69 + i * 17.4}H26"/>`;
  for (let i = 0; i < 24; i++) numbers += `<text x="${w - 17}" y="${64 + i * 22.6}" font-size="9.5">${(i % 12) + 1} ${i >= 11 && i < 23 ? 'PM' : 'AM'}</text><path d="M${w - 32},${71 + i * 22.6}H${w - 3}"/>`;
  const hole = `<path d="${DIE}" transform="translate(${w / 2 + 58},404) scale(1.85) rotate(45)"/>`;
  return svg(`class="slip" viewBox="0 0 ${w} ${h}" role="img" aria-label="Ticket ${s.slice(0, 16)}">
  <defs><mask id="${id}"><rect width="${w}" height="${h}" fill="#fff"/><g class="hole" fill="#000" opacity="${punched ? 1 : 0}">${hole}</g></mask></defs>
  <g mask="url(#${id})"><path d="${body}" class="stock"/>
  <g class="numbers" font-size="11" text-anchor="middle">${numbers}</g>
  <path class="line" d="M30,30V${h - 8}M${w - 35},30V${h - 8}"/>
  <g class="gothic" text-anchor="middle"><text x="148" y="88" font-size="66" textLength="${w - 84}" lengthAdjust="spacingAndGlyphs">FAREBOX</text><text x="148" y="116" font-size="20" letter-spacing="1.2">GOOD FOR</text></g>
  <rect x="38" y="126" width="${w - 81}" height="118" class="block"/>
  <g class="gothic reversed" text-anchor="middle"><text x="148" y="180" font-size="60">ONE</text><text x="148" y="234" font-size="60">REQUEST</text></g>
  <g class="small" text-anchor="middle"><text x="148" y="266">Pays for one call to a BNB node.</text><text x="148" y="281">Void after one use. No name taken.</text></g>
  <path class="line" d="M38,294H${w - 43}M38,440H${w - 43}"/>
  <g class="gothic"><text x="42" y="322" font-size="22">EPOCH KEY</text><text x="42" y="352" font-size="22" class="mono">${safe(epochKey).slice(0, 8) || 'ONE FOR ALL'}</text><text x="${w - 46}" y="322" font-size="22" text-anchor="end">PUNCH</text></g>
  <circle cx="${w / 2 + 58}" cy="404" r="27" class="target"/>
  <g class="mono"><text x="42" y="466" font-size="13">SERIAL  BSC 97</text>${[0, 1, 2, 3].map((i) => `<text x="42" y="${492 + i * 22}" font-size="21" letter-spacing="1.1">${s.slice(i * 16, i * 16 + 16)}</text>`).join('')}</g>
  <text x="42" y="${h - 16}" class="small">Keep this half. The number stays with you.</text></g></svg>`);
}

/** A torn-off stub: what drops into the glass box. It shows the wallet asked about, which the node does see. */
export function stub({ serial, wallet, method, mine = false }: { serial: string; wallet: string; method: string; mine?: boolean }): SVGSVGElement {
  const [w, h] = [260, 150];
  const id = `stub${ids++}`;
  return svg(`class="stub${mine ? ' mine' : ''}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Spent ticket, wallet ${safe(wallet)}">
  <defs><mask id="${id}"><rect width="${w}" height="${h}" fill="#fff"/><path d="${DIE}" transform="translate(${w - 34},42) scale(1.1) rotate(45)" fill="#000"/></mask></defs>
  <g mask="url(#${id})"><path d="${torn(w, random(serial), 7)}L${w},${h} L0,${h}Z" class="stock"/>
  <text x="16" y="50" class="gothic" font-size="40">PAID</text><path class="line" d="M12,62H${w - 12}"/>
  <g class="mono"><text x="16" y="88" font-size="20">${safe(wallet)}</text><text x="16" y="111" font-size="15">${safe(method)}</text><text x="16" y="134" font-size="13">no. ${safe(serial).slice(0, 16).toUpperCase()}…</text></g></g></svg>`);
}
