/** The content security policy of every page. The deploy script and the local browser test read it from here, so that a page is tested under what it ships with. */
const REACH = 'connect-src wss: https://validator.nymtech.net';
/** `wss:` has to stay open: gateway names come from the network at run time. No `'self'`: the page's own code cannot call our host. */
export const PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  REACH,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
export const BASELINE_POLICY = PAGE_POLICY.replace(REACH, 'connect-src https://api.ipify.org');
/** The architecture page is one file with its own styles and fonts inside, and no script at all. */
export const DRAWING_POLICY = ["default-src 'none'", "style-src 'unsafe-inline'", 'font-src data:', "img-src 'self' data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');
/** For the local test build only: the same policy, and the two local addresses that stand in for the mixnet. */
export const localPolicy = (origins: readonly string[]) => PAGE_POLICY.replace(REACH, `${REACH} ${origins.join(' ')}`);
