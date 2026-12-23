/**
 * The leak guard. The tunnel lives in workers of its own, so the page's main thread never needs a network call: everything that
 * could make one is replaced by a function that records the attempt and throws. A check of our own code, not a wall against
 * hostile code. It must be the first import of every page except /baseline.
 */
export const attempts: string[] = [];

/** The untouched functions, for two things only: the planted request in planted.ts, and the local test build. */
export const untouched = { fetch: globalThis.fetch.bind(globalThis) };

const note = (name: string) => {
  attempts.push(name);
  document.dispatchEvent(new Event('farebox:attempt'));
};
function refuse(name: string) {
  return function blocked(): never {
    note(name);
    throw new Error(`blocked by the leak guard: ${name}`);
  };
}
for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'RTCPeerConnection'] as const)
  Object.defineProperty(globalThis, name, { value: refuse(name), writable: false, configurable: false });
// What gets past the functions above and is stopped by the browser counts too.
document.addEventListener('securitypolicyviolation', (e) => e.effectiveDirective.startsWith('connect-src') && note('a request the browser refused'));
Navigator.prototype.sendBeacon = () => {
  note('sendBeacon');
  return false;
};
