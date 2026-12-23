/** The signature object: a streetcar transfer slip with the farebox die punched through it. */
const NS = 'http://www.w3.org/2000/svg';
/** The die: a four-petal flower, the same hole on every ticket, because one key signs them all. */
export const DIE = 'M-2.97,-3.75C-5.8,-6.58 -6.2,-12.5 0,-12.5S5.8,-6.58 2.97,-3.75A0.55,0.55 0 0 0 3.75,-2.97C6.58,-5.8 12.5,-6.2 12.5,0S6.58,5.8 3.75,2.97A0.55,0.55 0 0 0 2.97,3.75C5.8,6.58 6.2,12.5 0,12.5S-5.8,6.58 -2.97,3.75A0.55,0.55 0 0 0 -3.75,2.97C-6.58,5.8 -12.5,6.2 -12.5,0S-6.58,-5.8 -3.75,-2.97A0.55,0.55 0 0 0 -2.97,-3.75Z';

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

/** Where the die hits, in the slip's own 300 x 620 coordinates. The envelope's hole lies over it. */
const HOLE = { x: 196, y: 381, s: 2.75 };
const flower = (s: number, attrs = '') => `<path d="${DIE}" transform="translate(${HOLE.x},${HOLE.y}) scale(${s}) rotate(45)" ${attrs}/>`;
/** The thickness of the paper at a cut: shadow under the near edge, light on the far one. */
const rim = (id: string, s: number) =>
  `<clipPath id="${id}">${flower(s)}</clipPath><g class="hole" clip-path="url(#${id})"><g transform="translate(1.3,1.9)">${flower(s, 'fill="none" stroke="#14231D" stroke-opacity=".5" stroke-width=".9"')}</g>${flower(s, 'fill="none" stroke="#fff" stroke-opacity=".6" stroke-width=".4"')}</g>`;

function slipMarkup(serial: string, epochKey: string, punched: boolean, paper = '', ink = '', foot = true): string {
  const [w, h] = [300, 620];
  const id = `slip${ids++}`;
  const s = safe(serial).toUpperCase();
  const body = `${torn(w, random(serial), 7)}L${w},${h} L0,${h}Z`;
  let numbers = '';
  // The number columns stay unpunched: a day or an hour on a ticket would be a mark.
  for (let i = 0; i < 31; i++) numbers += `<text x="15" y="${64 + i * 17.4}">${i + 1}</text><path d="M4,${69 + i * 17.4}H26"/>`;
  for (let i = 0; i < 24; i++) numbers += `<text x="${w - 17}" y="${64 + i * 22.6}" font-size="9.5">${(i % 12) + 1} ${i >= 11 && i < 23 ? 'PM' : 'AM'}</text><path d="M${w - 32},${71 + i * 22.6}H${w - 3}"/>`;
  const key = safe(epochKey).slice(0, 8);
  return `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="-4" y="-4" width="${w + 8}" height="${h + 8}"><rect x="-4" y="-4" width="${w + 8}" height="${h + 8}" fill="#fff"/><g class="hole" opacity="${punched ? 1 : 0}">${flower(HOLE.s, 'fill="#000"')}</g></mask></defs>
  <g mask="url(#${id})"><path d="${body}" class="stock" ${paper}/><g ${ink}>
  <g class="numbers" font-size="11" text-anchor="middle">${numbers}</g>
  <path class="line" d="M30,30V${h - 8}M${w - 35},30V${h - 8}"/>
  <g class="gothic" text-anchor="middle"><text x="148" y="88" font-size="66" textLength="${w - 84}" lengthAdjust="spacingAndGlyphs">FAREBOX</text><text x="148" y="116" font-size="20" letter-spacing="1.2">GOOD FOR</text></g>
  <rect x="38" y="126" width="${w - 81}" height="118" class="block"/>
  <g class="gothic reversed" text-anchor="middle"><text x="148" y="180" font-size="60">ONE</text><text x="148" y="234" font-size="60">REQUEST</text></g>
  <g class="small" text-anchor="middle"><text x="148" y="266">Pays for one request to a BNB node.</text><text x="148" y="281">Void after one use. No name taken.</text></g>
  <path class="line" d="M38,294H${w - 43}M38,440H${w - 43}"/>
  <g class="gothic"><text x="42" y="322" font-size="22">${key ? 'EPOCH KEY' : 'SAME HOLE'}</text>${key ? `<text x="42" y="350" font-size="20" class="mono">${key}</text>` : '<text x="42" y="350" font-size="16" class="mono">ON EVERY</text><text x="42" y="370" font-size="16" class="mono">TICKET</text>'}<text x="42" y="424" font-size="22">PUNCH</text></g>
  <circle cx="${HOLE.x}" cy="${HOLE.y}" r="40" class="target"/>
  ${foot ? `<g class="mono"><text x="42" y="466" font-size="13">SERIAL  BSC 97</text>${[0, 1, 2, 3].map((i) => `<text x="42" y="${492 + i * 22}" font-size="21" letter-spacing="1.1">${s.slice(i * 16, i * 16 + 16)}</text>`).join('')}</g>
  <text x="42" y="${h - 16}" class="small">Keep this half. The number is yours.</text>` : ''}</g></g>${punched ? rim(`${id}r`, HOLE.s) : ''}`;
}
export function slip({ serial, epochKey = '', punched = false }: { serial: string; epochKey?: string; punched?: boolean }): SVGSVGElement {
  return svg(`class="slip" viewBox="0 0 300 620" role="img" aria-label="Ticket ${safe(serial).toUpperCase().slice(0, 16)}">${slipMarkup(serial, epochKey, punched)}</svg>`);
}

/** Paper: grain, soft creases and worn ink. Only for the one still picture at the top of the front page. */
const PAPER = `<filter id="paper-slip" x="-4%" y="-4%" width="108%" height="108%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.011 0.016" numOctaves="3" seed="11" result="fold"/>
    <feDiffuseLighting in="fold" surfaceScale="5" diffuseConstant="1.12" lighting-color="#fffaf2" result="lit"><feDistantLight azimuth="232" elevation="62"/></feDiffuseLighting>
    <feTurbulence type="fractalNoise" baseFrequency="0.75 0.55" numOctaves="2" seed="4" result="grain"/>
    <feColorMatrix in="grain" type="matrix" values="0 0 0 0 .16  0 0 0 0 .12  0 0 0 0 .08  0 0 0 -1.7 1.02" result="specks"/>
    <feBlend in="SourceGraphic" in2="lit" mode="multiply" result="a"/>
    <feComponentTransfer in="specks" result="soft"><feFuncA type="linear" slope=".2"/></feComponentTransfer>
    <feMerge result="b"><feMergeNode in="a"/><feMergeNode in="soft"/></feMerge>
    <feComposite in="b" in2="SourceAlpha" operator="in"/></filter>
    <filter id="paper-envelope" x="-4%" y="-4%" width="108%" height="108%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="2" seed="31" result="fold"/>
    <feDiffuseLighting in="fold" surfaceScale="4" diffuseConstant="1.13" lighting-color="#fffcf4" result="lit"><feDistantLight azimuth="232" elevation="63"/></feDiffuseLighting>
    <feTurbulence type="fractalNoise" baseFrequency="0.35 0.8" numOctaves="3" seed="9" result="grain"/>
    <feColorMatrix in="grain" type="matrix" values="0 0 0 0 .3  0 0 0 0 .24  0 0 0 0 .14  0 0 0 -1.9 1.08" result="specks"/>
    <feBlend in="SourceGraphic" in2="lit" mode="multiply" result="a"/><feComponentTransfer in="specks" result="soft"><feFuncA type="linear" slope=".2"/></feComponentTransfer>
    <feMerge result="b"><feMergeNode in="a"/><feMergeNode in="soft"/></feMerge><feComposite in="b" in2="SourceAlpha" operator="in"/></filter>
    <filter id="paper-ink" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency="0.62" numOctaves="2" seed="23" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.75" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter>`;
/** The key picture: the envelope torn open after the punch, the ticket lifted out: the same hole in both, one above the other. */
export function opened({ serial }: { serial: string }): SVGSVGElement {
  const [x, y, w, h] = [-56, 291, 412, 452];
  const mask = (id: string, s: number) => `<mask id="${id}" maskUnits="userSpaceOnUse" x="${x - 20}" y="${y - 60}" width="${w + 40}" height="${h + 90}"><rect x="${x - 20}" y="${y - 60}" width="${w + 40}" height="${h + 90}" fill="#fff"/>${flower(s, 'fill="#000"')}</mask>`;
  const [back, front] = [torn(w - 6, random('back'), 9), torn(w, random('front'), 11)];
  const shift = (d: string, dx: number, dy: number) => d.replace(/([ML])([\d.]+),([\d.]+)/g, (_, c, a, b) => `${c}${(Number(a) + dx).toFixed(1)},${(Number(b) + dy).toFixed(1)}`);
  return svg(`class="slip opened" viewBox="-78 -162 456 926" role="img" aria-label="A ticket halfway out of a torn-open envelope. The same flower-shaped hole is in the envelope and in the ticket.">
  <defs>${PAPER}${mask('env-back', HOLE.s * 1.15)}${mask('env-front', HOLE.s * 1.2)}</defs>
  <g class="lift"><path mask="url(#env-back)" d="${shift(back, x + 3, y - 26)}L${x + w - 3},${y + h - 4}L${x + 3},${y + h - 4}Z" fill="#BDA672" filter="url(#paper-envelope)"/></g>
  <g class="lift" transform="translate(0,-150)">${slipMarkup(serial, '', true, 'filter="url(#paper-slip)"', 'filter="url(#paper-ink)"', false)}</g>
  <g class="lift"><g mask="url(#env-front)"><path d="${shift(front, x, y - 4)}L${x + w},${y + h}L${x},${y + h}Z" fill="#E9D6A9" filter="url(#paper-envelope)"/>
  <path d="M${x},${y + h}L${x + w * 0.4},${y + h * 0.82}Q${x + w / 2},${y + h * 0.77} ${x + w * 0.6},${y + h * 0.82}L${x + w},${y + h}M${x},${y + 8}L${x + w * 0.25},${y + h * 0.36}M${x + w},${y + 8}L${x + w * 0.75},${y + h * 0.36}" fill="none" stroke="#B59A60" stroke-width="1.5"/></g></g>${rim('env-rim', HOLE.s * 1.2)}</svg>`);
}
/** The operator's press: a steel flower die on a cast ram. Drawn by the same code as the pictures (pixels of the stage, the die's face at 0,0). */
export const press = (): SVGSVGElement => svg(`class="die" viewBox="-40 -260 150 290" aria-hidden="true"><g><defs><linearGradient id="dies" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#2B3E36"/><stop offset="0.3" stop-color="#EFF4F0"/><stop offset="0.55" stop-color="#93A69C"/><stop offset="1" stop-color="#2B3E36"/></linearGradient><linearGradient id="diei" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#062F25"/><stop offset="0.32" stop-color="#2A8A72"/><stop offset="0.6" stop-color="#0E5A48"/><stop offset="1" stop-color="#05281F"/></linearGradient><linearGradient id="dieb" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#8A6A12"/><stop offset="0.32" stop-color="#FFF0B8"/><stop offset="0.6" stop-color="#F4CF63"/><stop offset="1" stop-color="#8A6A12"/></linearGradient><path id="died" d="M-2.97,-3.75C-5.8,-6.58 -6.2,-12.5 0,-12.5S5.8,-6.58 2.97,-3.75A0.55,0.55 0 0 0 3.75,-2.97C6.58,-5.8 12.5,-6.2 12.5,0S6.58,5.8 3.75,2.97A0.55,0.55 0 0 0 2.97,3.75C5.8,6.58 6.2,12.5 0,12.5S-5.8,6.58 -2.97,3.75A0.55,0.55 0 0 0 -3.75,2.97C-6.58,5.8 -12.5,6.2 -12.5,0S-6.58,-5.8 -3.75,-2.97A0.55,0.55 0 0 0 -2.97,-3.75Z" transform="scale(1.8) rotate(45)" fill="url(#dies)"/></defs><path d="M-2.97,-3.75C-5.8,-6.58 -6.2,-12.5 0,-12.5S5.8,-6.58 2.97,-3.75A0.55,0.55 0 0 0 3.75,-2.97C6.58,-5.8 12.5,-6.2 12.5,0S6.58,5.8 3.75,2.97A0.55,0.55 0 0 0 2.97,3.75C5.8,6.58 6.2,12.5 0,12.5S-5.8,6.58 -2.97,3.75A0.55,0.55 0 0 0 -3.75,2.97C-6.58,5.8 -12.5,6.2 -12.5,0S-6.58,-5.8 -3.75,-2.97A0.55,0.55 0 0 0 -2.97,-3.75Z" transform="translate(0,0) scale(1.8) rotate(45)" fill="none" stroke="#1B2B24" stroke-width=".9"/><use href="#died" transform="translate(0,0)"/><use href="#died" transform="translate(0.7,-2.2)"/><use href="#died" transform="translate(1.4,-4.4)"/><use href="#died" transform="translate(2.1,-6.6)"/><use href="#died" transform="translate(2.8,-8.8)"/><use href="#died" transform="translate(3.5,-11)"/><use href="#died" transform="translate(4.2,-13.2)"/><use href="#died" transform="translate(4.9,-15.5)"/><use href="#died" transform="translate(5.6,-17.7)"/><use href="#died" transform="translate(6.2,-19.9)"/><use href="#died" transform="translate(6.9,-22.1)"/><use href="#died" transform="translate(7.6,-24.3)"/><use href="#died" transform="translate(8.3,-26.5)"/><use href="#died" transform="translate(9,-28.7)"/><use href="#died" transform="translate(9.7,-30.9)"/><g transform="translate(9.7,-30.9) rotate(17.5)"><rect x="-27.6" y="-37.2" width="55.3" height="64.8" rx="27.6" fill="url(#dies)"/><path d="M-27.6,0A27.6,27.6 0 0 0 27.6,0" fill="none" stroke="#22342C" stroke-width="1.3"/></g><g transform="translate(13.7,-43.6) rotate(17.5)"><rect x="-22.9" y="-30.5" width="45.7" height="53.4" rx="22.9" fill="url(#dieb)"/></g><g transform="translate(17.2,-54.5) rotate(17.5)"><rect x="-24.8" y="-192.5" width="49.6" height="217.3" rx="24.8" fill="url(#diei)"/><path d="M-24.8,0A24.8,24.8 0 0 0 24.8,0" fill="none" stroke="#3E9079" stroke-width="1.3"/></g></g></svg>`);
/** The sealed envelope at the counter, drawn over the slip: the die leaves its hole here too. */
export function envelopeFront(): SVGSVGElement {
  // The slip is 208 px wide in a stage of 330; sealed, it lies at 52 and the envelope at 8,40.
  const k = 208 / 300;
  const at = `translate(${(330 / 2 - 104 + HOLE.x * k - 8).toFixed(1)},${(52 + HOLE.y * k - 40).toFixed(1)}) scale(${(HOLE.s * k * 1.17).toFixed(2)}) rotate(45)`;
  return svg(`viewBox="0 0 314 450" aria-hidden="true"><defs><mask id="counter-hole" maskUnits="userSpaceOnUse" x="0" y="0" width="314" height="450"><rect width="314" height="450" fill="#fff"/><path class="hole" d="${DIE}" transform="${at}" fill="#000" opacity="0"/></mask></defs>
  <g mask="url(#counter-hole)"><rect width="314" height="450" fill="#E9D6A9"/><path d="M0,0L138,126Q157,143 176,126L314,0" fill="#F2E3BD" stroke="#B59A60" stroke-width="2"/></g></svg>`);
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
