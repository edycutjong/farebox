/** A tunnel for one purchase alone. On this network some tunnels never start and some go silent half way: both are replaced. */
import { LaneError, type Lane } from './lane.ts';

const TRIES = 4;
interface Options {
  spawn: () => Lane;
  /** The exits where your wallets ride at this moment. A purchase names its payer, so it must not leave there. */
  riding: () => Promise<string[]>;
  /** The exit is about to be used for the purchase. */
  using: (ids: string[]) => void;
  /** May the work start again on another tunnel? Only where doing it twice cannot pay twice. */
  again: boolean;
  say: (step: string) => void;
}

export async function withPurchaseLane<T>(o: Options, work: (lane: Lane) => Promise<T>): Promise<T> {
  o.say('opening a tunnel for the purchase alone');
  for (let attempt = 1; ; attempt++) {
    const lane = o.spawn();
    let started = false;
    try {
      const { exitIp, exitAddress } = await lane.ready;
      const ids = [exitIp, ...(exitAddress ? [exitAddress] : [])];
      const riding = await o.riding();
      if (ids.some((id) => riding.includes(id))) {
        if (attempt === TRIES) throw new Error('every tunnel for the purchase ended at an exit one of your wallets uses. Nothing was sent; try again');
        continue;
      }
      o.using(ids);
      started = true;
      return await work(lane);
    } catch (e) {
      if (!(e instanceof LaneError) || (started && !o.again)) throw e;
      if (attempt === TRIES)
        throw new Error(started ? `the tunnel stopped answering ${TRIES} times (${e.message}). Run the same command again: it goes on where it stopped and pays nothing twice` : `no tunnel started in ${TRIES} tries (${e.message}). Run the same command again`, { cause: e });
      o.say(started ? `the tunnel stopped answering (${e.message}). Going on through another one; nothing is paid twice` : `this tunnel did not start (${e.message}). Trying another way in`);
    } finally {
      lane.close();
    }
  }
}
