import { expect, test } from 'vitest';
import { ask, firstOrSecond, MixnetDown } from '../src/ask.ts';

test('no answer through the mixnet is always a MixnetDown, so the page goes on through another exit', async () => {
  // The package gives up on its own, with a plain Error. On the live site that once stopped the counter for good.
  const quiet: unknown = await ask(() => Promise.reject(new Error('operation timed out')), 1000).catch((e: unknown) => e);
  expect(quiet).toBeInstanceOf(MixnetDown);
  expect((quiet as Error).message).toBe('the exit stopped answering: operation timed out');
  // Our own clock: before the answer starts, and while it is being read.
  await expect(ask(() => new Promise<never>(() => {}), 20)).rejects.toThrow(MixnetDown);
  const half = new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{')) }));
  await expect(ask(async () => half, 20)).rejects.toThrow(MixnetDown);
});

test('a refusal is an answer', async () => {
  expect(await ask(async () => new Response('already used', { status: 402 }), 1000)).toMatchObject({ status: 402, body: 'already used' });
});

test('the second address service is asked only when the first is slow or fails', async () => {
  const says = (ms: number, x: string) => () => new Promise<string>((ok) => setTimeout(() => ok(x), ms));
  const dies = (ms: number) => () => new Promise<string>((_, no) => setTimeout(() => no(new Error('dead')), ms));
  const run = async (first: () => Promise<string>, second: () => Promise<string>) => {
    let asked = false;
    const got = await firstOrSecond(first, () => ((asked = true), second()), 40).catch(() => 'nobody');
    await new Promise((r) => setTimeout(r, 80));
    return [got, asked];
  };
  expect(await run(says(5, 'a'), says(5, 'b'))).toEqual(['a', false]);
  expect(await run(says(500, 'a'), says(5, 'b'))).toEqual(['b', true]);
  expect(await run(says(60, 'a'), says(500, 'b'))).toEqual(['a', true]);
  expect(await run(dies(5), says(5, 'b'))).toEqual(['b', true]);
  expect(await run(dies(5), dies(5))).toEqual(['nobody', true]);
});
