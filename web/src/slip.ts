/** The paper props as elements. */
import * as paper from './paper.ts';

/** Markup of our own (`paper.ts` strips whatever comes from outside), so nothing in it runs. */
export function drawn(markup: string): SVGSVGElement {
  return document.importNode(new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement, true) as unknown as SVGSVGElement;
}
export const slip = (s: Parameters<typeof paper.slip>[0]) => drawn(paper.slip(s));
export const press = () => paper.press().map(drawn);
export const envelopeFront = () => drawn(paper.envelopeFront());
export const emptied = () => paper.emptied().map(drawn);
export const stub = (s: paper.Stub, mine = false) => drawn(paper.stub(s, mine));
