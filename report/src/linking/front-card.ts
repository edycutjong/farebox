/**
 * node report/src/linking/front-card.ts
 * What is left to the node about each customer with four wallets once they paid with tickets: the frozen attacker on trace 1,
 * counted the way the front page's empty card counts it. Writes evidence/linking/front-card.json. The page computes the same
 * numbers in the visitor's tab (web/src/machine.ts); this file is their copy on disk.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readRiders } from '../../../web/src/riders.ts';
import { guess, pairs, view, type Trained } from './attacker.ts';
import { parseLog, type Tags } from './log.ts';
import { parseTruth } from './score.ts';

const dir = fileURLToPath(new URL('../../../evidence/linking/', import.meta.url));
const read = (name: string) => readFileSync(dir + name, 'utf8');
const mode = 'tickets-own-clock';
const strongest = (JSON.parse(read('scores.json')) as { results: { mode: string; hour: string; strongest: 'regression' | 'ratios' }[] }).results.find((r) => r.mode === mode && r.hour === 'busy')!.strongest;
const model = (JSON.parse(read('freeze.json')) as { models: Record<string, Trained> }).models[`${mode} busy`]!;
const log = read(`final-1/node-log-${mode}.jsonl`);
const tags = Object.fromEntries(read(`final-1/lane0-tags-${mode}.jsonl`).split('\n').filter(Boolean).map((l) => JSON.parse(l) as { ref: string; client: string }).map((t) => [t.ref, t.client])) as Tags; // prettier-ignore
const truth = parseTruth(read('final-1/truth.csv'));
const named = guess(pairs(view(parseLog(log), tags)), model)[strongest].filter((g) => g.named);
const same = (p: { a: string; b: string }) => truth.get(p.a as never) === truth.get(p.b as never);

const { riders } = readRiders(read('final-1/node-log-key-mixnet.jsonl'), log, read('final-1/truth.csv'));
const customers = riders.map((r) => {
  const wallets = new Set(r.keyed.map((k) => k.wallet));
  const about = named.filter((p) => wallets.has(p.a) || wallets.has(p.b));
  const right = about.filter(same).length;
  return { key: r.key, wallets: [...wallets], pairs: 6, found: right, wrongGuesses: about.length - right, tickets: r.paid, exits: r.exits };
});
const note = 'Trace 1 of 3, 48 wallets, frozen attacker. For each customer with four wallets: how many of the 6 pairs it named, and how many wrong pairs it named that touch one of the four. The front page and the demo video show the first customer.';
writeFileSync(`${dir}front-card.json`, JSON.stringify({ note, mode, attacker: strongest, customers }, null, 1) + '\n');
for (const c of customers) console.log(`${c.key}: ${c.found} of ${c.pairs} pairs, among ${c.wrongGuesses} wrong guesses; ${c.tickets} tickets from ${c.exits} exits`);
