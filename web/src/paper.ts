/**
 * The paper props, as plain markup: a streetcar transfer slip with the farebox die punched through it, its stub, its envelope,
 * and the operator's card. No DOM here: the build writes them into the pages, `slip.ts` makes elements of them in the browser.
 */
export const NS = 'http://www.w3.org/2000/svg';
/** The die: a four-petal flower, the same hole on every ticket, because one key signs them all. */
export const DIE = 'M-2.97,-3.75C-5.8,-6.58 -6.2,-12.5 0,-12.5S5.8,-6.58 2.97,-3.75A0.55,0.55 0 0 0 3.75,-2.97C6.58,-5.8 12.5,-6.2 12.5,0S6.58,5.8 3.75,2.97A0.55,0.55 0 0 0 2.97,3.75C5.8,6.58 6.2,12.5 0,12.5S-5.8,6.58 -2.97,3.75A0.55,0.55 0 0 0 -3.75,2.97C-6.58,5.8 -12.5,6.2 -12.5,0S-6.58,-5.8 -3.75,-2.97A0.55,0.55 0 0 0 -2.97,-3.75Z';

/** An address as people read it. */
export const short = (hex: string, n = 4): string => `${hex.slice(0, 2 + n)}…${hex.slice(-n)}`;

let count = 0;
/** Masks need names. Those written at build time and those made in the tab must not share one. */
const id = (what: string) => `${what}-${typeof document === 'undefined' ? 'b' : 't'}${count++}`;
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
const svg = (markup: string): string => `<svg xmlns="${NS}" ${markup}`;
const safe = (s: string) => s.replace(/[^\w .,:…+×/-]/g, '');

/** Where the die hits, in the slip's own 300 x 620 coordinates. The envelope's hole lies over it. */
const HOLE = { x: 196, y: 381, s: 2.75 };
const flower = (s: number, attrs = '') => `<path d="${DIE}" transform="translate(${HOLE.x},${HOLE.y}) scale(${s}) rotate(45)" ${attrs}/>`;
/** The thickness of the paper at a cut: shadow under the near edge, light on the far one. */
const rim = (id: string, s: number) =>
  `<clipPath id="${id}">${flower(s)}</clipPath><g class="hole" clip-path="url(#${id})"><g transform="translate(1.3,1.9)">${flower(s, 'fill="none" stroke="#14231D" stroke-opacity=".5" stroke-width=".9"')}</g>${flower(s, 'fill="none" stroke="#fff" stroke-opacity=".6" stroke-width=".4"')}</g>`;

function slipMarkup(serial: string, epochKey: string, punched: boolean, paper = '', ink = '', foot = true): string {
  const [w, h] = [300, 620];
  const mask = id('slip');
  const s = safe(serial).toUpperCase();
  const body = `${torn(w, random(serial), 7)}L${w},${h} L0,${h}Z`;
  let numbers = '';
  // The number columns stay unpunched: a day or an hour on a ticket would be a mark.
  for (let i = 0; i < 31; i++) numbers += `<text x="15" y="${64 + i * 17.4}">${i + 1}</text><path d="M4,${69 + i * 17.4}H26"/>`;
  for (let i = 0; i < 24; i++) numbers += `<text x="${w - 17}" y="${64 + i * 22.6}" font-size="9.5">${(i % 12) + 1} ${i >= 11 && i < 23 ? 'PM' : 'AM'}</text><path d="M${w - 32},${71 + i * 22.6}H${w - 3}"/>`;
  const key = safe(epochKey).slice(0, 8);
  return `<defs><mask id="${mask}" maskUnits="userSpaceOnUse" x="-4" y="-4" width="${w + 8}" height="${h + 8}"><rect x="-4" y="-4" width="${w + 8}" height="${h + 8}" fill="#fff"/><g class="hole" opacity="${punched ? 1 : 0}">${flower(HOLE.s, 'fill="#000"')}</g></mask></defs>
  <g mask="url(#${mask})"><path d="${body}" class="stock" ${paper}/><g ${ink}>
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
  <text x="42" y="${h - 16}" class="small">Keep this half. The number is yours.</text>` : ''}</g></g>${punched ? rim(`${mask}r`, HOLE.s) : ''}`;
}
export function slip({ serial, epochKey = '', punched = false }: { serial: string; epochKey?: string; punched?: boolean }): string {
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
/** An envelope torn open along its top after the punch, in the slip's coordinates: the half behind the ticket and the half before it. `flat` leaves the paper grain out. */
function tornEnvelope(flat: boolean): [back: string, front: string] {
  const [x, y, w, h] = [-56, 291, 412, 452];
  const paper = flat ? '' : 'filter="url(#paper-envelope)"';
  const shift = (d: string, dx: number, dy: number) => d.replace(/([ML])([\d.]+),([\d.]+)/g, (_, c, a, b) => `${c}${(Number(a) + dx).toFixed(1)},${(Number(b) + dy).toFixed(1)}`);
  const [back, front] = [shift(torn(w - 6, random('back'), 9), x + 3, y - 26), shift(torn(w, random('front'), 11), x, y - 4)];
  const punched = (s: number, art: string) => {
    const mask = id('env');
    return `<mask id="${mask}" maskUnits="userSpaceOnUse" x="${x - 20}" y="${y - 60}" width="${w + 40}" height="${h + 90}"><rect x="${x - 20}" y="${y - 60}" width="${w + 40}" height="${h + 90}" fill="#fff"/>${flower(s, 'fill="#000"')}</mask><g mask="url(#${mask})">${art}</g>`;
  };
  const folds = `M${x},${y + h}L${x + w * 0.4},${y + h * 0.82}Q${x + w / 2},${y + h * 0.77} ${x + w * 0.6},${y + h * 0.82}L${x + w},${y + h}M${x},${y + 8}L${x + w * 0.25},${y + h * 0.36}M${x + w},${y + 8}L${x + w * 0.75},${y + h * 0.36}`;
  return [
    punched(HOLE.s * 1.15, `<path d="${back}L${x + w - 3},${y + h - 4}L${x + 3},${y + h - 4}Z" fill="#BDA672" ${paper}/>`),
    `${punched(HOLE.s * 1.2, `<path d="${front}L${x + w},${y + h}L${x},${y + h}Z" fill="#E9D6A9" ${paper}/><path d="${folds}" fill="none" stroke="#B59A60" stroke-width="1.5"/>`)}${rim(id('env-rim'), HOLE.s * 1.2)}`,
  ];
}
/** The key picture: the ticket lifted out of the torn envelope: the same hole in both, one above the other. */
export function opened({ serial }: { serial: string }, flat = false): string {
  const [back, front] = tornEnvelope(flat);
  const ticket = flat ? slipMarkup(serial, '', true, '', '', false) : slipMarkup(serial, '', true, 'filter="url(#paper-slip)"', 'filter="url(#paper-ink)"', false);
  return svg(`class="slip opened" viewBox="-78 -162 456 926" role="img" aria-label="A ticket halfway out of a torn-open envelope. The same flower-shaped hole is in the envelope and in the ticket."><defs>${flat ? '' : PAPER}</defs>
  <g class="lift">${back}</g><g class="lift" transform="translate(0,-150)">${ticket}</g><g class="lift">${front}</g></svg>`);
}
/** The torn envelope as two drawings, for a ticket that moves between them. */
export const emptied = (): string[] => tornEnvelope(true).map((art) => svg(`viewBox="-62 258 424 490" aria-hidden="true">${art}</svg>`));

/**
 * The operator's punch: a conductor's pliers in nickel, two levers on one pivot. The jaw is long, so that the pivot stays outside the paper,
 * and the paper goes between the levers: one drawing belongs under the envelope, one over it. The hole they leave is at 0,0 (pixels of the
 * stage). Each lever turns about its own origin, the pivot, so the stylesheet can squeeze it.
 */
const JAW = 194;
const LEVER = `M-${JAW},-36A36,36 0 0 0 -${JAW},36C-134,36 -62,25 -14,20C12,22 24,45 62,50C108,56 156,53 196,43A10,10 0 0 0 192,23.4C156,31 112,34 76,30C46,26 36,4 16,-18C-8,-24 -90,-36 -${JAW},-36Z`;
export const press = (): [under: string, over: string] => {
  const metal = (name: string, stops: string[]) => `<linearGradient id="${name}" x1="0" y1="0" x2="0" y2="1">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  const twice = (d: string, w: number) => `<path d="${d}" fill="none" stroke="#1B2B24" stroke-width="${w}"/><path d="${d}" fill="none" stroke="#B9CAC0" stroke-width="${w - 3.2}"/>`;
  const tool = (part: string, defs: string, inside: string) => svg(`class="die ${part}" viewBox="-60 -320 360 380" aria-hidden="true"><defs>${defs}</defs>
  <g transform="rotate(-48) scale(.92) translate(${JAW},0)" stroke="#1B2B24" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${inside}</g></svg>`);
  return [
    tool('under', metal('nickel-low', ['#8DA498', '#A7BAB0', '#C6D3CB']), `<g class="lev low"><g transform="scale(1,-1)"><path d="${LEVER}" fill="url(#nickel-low)"/></g></g>`),
    tool('over', metal('nickel', ['#FFFFFF', '#D9E4DD', '#A9BCB1']), `${twice('M54,-32L70,-23L54,-14L70,-5L54,4L70,13L54,22L70,31', 7)}
  <g class="lev up">${twice('M203,31a9,9 0 1 1 -.1,.1', 6.6)}<path d="${LEVER}" fill="url(#nickel)"/><path d="M66,44.5C108,50 154,47.5 190,39" fill="none" stroke="#fff" stroke-width="3.2" opacity=".9"/>
  <circle cx="-${JAW}" cy="0" r="28.5" fill="#EEF4F0" stroke-width="1.3"/><path d="${DIE}" transform="translate(-${JAW},0) rotate(3) scale(2.05)" fill="#14231D" stroke="none"/></g>
  <circle r="12" fill="#F4F8F5"/><path d="M-6.6,-4L6.6,4" stroke-width="3.2"/>`),
  ];
};
/** An envelope with its flap up, and the ticket on its way in. Two drawings, because the ticket goes between them. */
export const envelopeOpen = (): [back: string, front: string] => [
  svg(`viewBox="0 0 314 590" aria-hidden="true"><path d="M0,140L138,14Q157,-3 176,14L314,140V560H0Z" fill="#C9B27B" stroke="#B59A60" stroke-width="2" stroke-linejoin="round"/></svg>`),
  svg(`viewBox="0 0 314 450" aria-hidden="true"><path d="M0,0L112,103Q157,140 202,103L314,0V450H0Z" fill="#E9D6A9"/><path d="M0,0L112,103Q157,140 202,103L314,0M0,450L112,322M314,450L202,322" fill="none" stroke="#B59A60" stroke-width="2"/></svg>`),
];
/** The sealed envelope at the counter, drawn over the slip: the die leaves its hole here too. */
export function envelopeFront(): string {
  // The slip is 208 px wide in a stage of 330; sealed, it lies at 52 and the envelope at 8,40.
  const [k, mask] = [208 / 300, id('counter')];
  const at = `translate(${(330 / 2 - 104 + HOLE.x * k - 8).toFixed(1)},${(52 + HOLE.y * k - 40).toFixed(1)}) scale(${(HOLE.s * k * 1.17).toFixed(2)}) rotate(45)`;
  return svg(`viewBox="0 0 314 450" aria-hidden="true"><defs><mask id="${mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="314" height="450"><rect width="314" height="450" fill="#fff"/><path class="hole" d="${DIE}" transform="${at}" fill="#000" opacity="0"/></mask></defs>
  <g mask="url(#${mask})"><rect width="314" height="450" fill="#E9D6A9"/><path d="M0,0L138,126Q157,143 176,126L314,0" fill="#F2E3BD" stroke="#B59A60" stroke-width="2"/></g></svg>`);
}

/** A torn-off stub: what drops into the glass box. It shows the wallet asked about, which the node does see. */
export interface Stub {
  serial: string;
  wallet: string;
  /** What was asked, or which exit it came from. */
  note: string;
}
const [STUB_W, STUB_H] = [260, 150];
const stubBody = ({ serial, wallet, note }: Stub): string => {
  const mask = id('stub');
  return `<mask id="${mask}"><rect width="${STUB_W}" height="${STUB_H}" fill="#fff"/><path d="${DIE}" transform="translate(${STUB_W - 34},42) scale(1.1) rotate(45)" fill="#000"/></mask>
  <g mask="url(#${mask})"><path d="${torn(STUB_W, random(serial || note), 7)}L${STUB_W},${STUB_H} L0,${STUB_H}Z" class="stock"/>
  <text x="16" y="50" class="gothic" font-size="40">PAID</text><path class="line" d="M12,62H${STUB_W - 12}"/>
  <g class="mono"><text x="16" y="88" font-size="20">${safe(wallet)}</text><text x="16" y="111" font-size="15">${safe(note)}</text>${serial ? `<text x="16" y="134" font-size="13">no. ${safe(serial).slice(0, 16).toUpperCase()}…</text>` : ''}</g></g>`;
};
export const stub = (s: Stub, mine = false): string => svg(`class="stub${mine ? ' mine' : ''}" viewBox="0 0 ${STUB_W} ${STUB_H}" role="img" aria-label="Spent ticket, ${s.serial ? 'wallet ' : ''}${safe(s.wallet)}, ${safe(s.note)}">${stubBody(s)}</svg>`);

/** The glass box holds one drawing, so that a heap needs no inline style: the page policy allows none. */
export const BOX = { w: 720, h: 330 };
const place = (x: number, y: number, turn: number, scale = 0.72) => `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)} ${(STUB_W * scale) / 2} ${(STUB_H * scale) / 2}) scale(${scale})`;
/** Where the n-th stub of the heap comes to rest: three numbers from its own serial, so that it falls the same way every time. */
export function inHeap(s: Stub, n: number): string {
  const [x, y, turn] = [0, 2, 4].map((k) => parseInt(s.serial.slice(k, k + 2), 16) / 255 - 0.5) as [number, number, number];
  const row = Math.floor(n / 5);
  return `<g class="stub" data-w="${safe(s.wallet)}" transform="${place(-34 + (n % 5) * 150 + x * 66 + (row % 2) * 34, BOX.h - 78 - row * 40 + y * 26, turn * 44)}">${stubBody(s)}</g>`;
}
/**
 * The visitor's own four stubs land side by side on a layer of their own that hangs from the lid, so that all four are whole whatever
 * the height of the window. The class lets the stylesheet place them two by two on a phone.
 */
export const onTop = (s: Stub, n: number): string => `<g class="stub mine m${n}" data-w="${safe(s.wallet)}" transform="${place([525, 352, 179, 6][n]!, [34, 50, 32, 46][n]!, [5, -4, 3, -4][n]!, 0.7)}"><g class="falls">${stubBody(s)}</g></g>`;
export const landing = (): string => svg(`class="landing" viewBox="0 0 ${BOX.w} ${BOX.h}" role="img" aria-label="The tickets you dropped"></svg>`);
export const heap = (others: Stub[]): string => svg(`class="heap" viewBox="0 0 ${BOX.w} ${BOX.h}" preserveAspectRatio="xMidYMax slice" role="img" aria-label="Paid stubs of other riders in a glass box">${others.map(inHeap).join('')}</svg>`);

/** The red pencil on the operator's card: one stroke for each wallet, and the line from one to the next. */
const TIES = ['M7 21c8 2 15 1 23-1', 'M6 65c8 2 14 1 24 0', 'M6 110c9 1 15 1 24-1', 'M9 154c8 2 14 1 22-2'];
const SPINE = ['M8 19C2 33 4 51 6 67', 'M6 64C3 81 4 95 6 112', 'M6 108C4 127 5 141 10 156'];
export const ties = (): string => svg(`class="ties" viewBox="0 0 34 176" preserveAspectRatio="none" aria-hidden="true">${SPINE.map((d, i) => `<path class="spine t${i}" pathLength="1" d="${d}"/>`).join('')}${TIES.map((d, i) => `<path class="tie t${i}" pathLength="1" d="${d}"/>`).join('')}</svg>`);
