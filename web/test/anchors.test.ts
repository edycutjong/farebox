import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const web = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(web, p), 'utf8');
const pages = readdirSync(web).filter((f) => f.endsWith('.html'));
const sources = [...pages, ...readdirSync(join(web, 'src')).map((f) => `src/${f}`)];
// Targets on the front page: `/#x` from anywhere, `#x` from the front page itself or from a skip link.
const home = read('index.html');

describe('same-site anchors', () => {
  it('every /#name link has its id on the front page', () => {
    const wanted = sources.flatMap((f) => [...read(f).matchAll(/['"]\/#([a-z-]+)['"]/g)].map((m) => m[1]!));
    expect(wanted).toContain('lever');
    for (const id of wanted) expect(home, `/#${id}`).toContain(`id="${id}"`);
  });
  it('every /page#name link has its id on that page', () => {
    const wanted = pages.flatMap((f) => [...read(f).matchAll(/href="\/([a-z]+)#([a-z-]+)"/g)].map((m) => [m[1]!, m[2]!] as const));
    expect(wanted.length).toBeGreaterThan(0);
    for (const [page, id] of wanted) expect(read(`${page}.html`), `/${page}#${id}`).toContain(`id="${id}"`);
  });
  it('every #name link in a page has its id on that page', () => {
    for (const page of pages) {
      const html = read(page);
      for (const [, id] of html.matchAll(/href="#([a-z-]+)"/g)) expect(html, `${page} #${id}`).toContain(`id="${id}"`);
    }
  });
});
