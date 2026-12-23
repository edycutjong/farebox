/** One request and the one way it can fail. Nothing of the browser is used here, so a plain test can run it. */

/** No answer came back through the mixnet. The pages go on through another way in; any other error stops them. */
export class MixnetDown extends Error {
  override name = 'MixnetDown';
}

export const within = <T>(work: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new MixnetDown(what)), ms))]);

/** The second is asked only when the first has not answered in time, or fails. Then the first good answer counts. */
export async function firstOrSecond<T>(first: () => Promise<T>, second: () => Promise<T>, waitMs: number): Promise<T> {
  let answered = false;
  const a = first().then((x) => ((answered = true), x));
  const b = Promise.race([new Promise((r) => setTimeout(r, waitMs)), a.catch(() => {})]).then(() => {
    if (answered) throw new Error('not needed');
    return second();
  });
  return Promise.any([a, b]);
}

/**
 * Sends, and reads the whole answer, both inside the time limit. No answer is always a MixnetDown, whoever notices first: our
 * clock, or the package, which gives up on its own with a plain Error. The request may still arrive: its ticket counts as spent.
 */
export async function ask(send: () => Promise<Response>, ms: number): Promise<{ status: number; body: string; ms: number }> {
  const t = performance.now();
  const work = async () => {
    const res = await send();
    return { status: res.status, body: await res.text() };
  };
  try {
    const answer = await within(work(), ms, 'the exit stopped answering');
    return { ...answer, ms: Math.round(performance.now() - t) };
  } catch (e) {
    throw e instanceof MixnetDown ? e : new MixnetDown(`the exit stopped answering: ${e instanceof Error ? e.message : String(e)}`);
  }
}
