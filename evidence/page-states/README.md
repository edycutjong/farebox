Screenshots of page states, made by `npm run web:e2e` in the local test build: a local fork of BSC testnet, no mixnet, the failure made on purpose.

- `07-state-slow`, `07-state-retry`, `07-state-down`: a slow way in, a second attempt, no mixnet.
- `07-state-exit-died`: the exit stops answering before the order leaves.
- `07-state-used-up`, `07-state-relay-empty`: no books this hour, no test money.
- `04-ride`: "It found you". `08-wrong-guess`: "It picked another buyer".

`live-mixnet-down` is the exception: the live site, with the browser cut off from the mixnet (also in ../clean-browser.json).

Not photographed: the same exit twice, a book that is paid but not issued, the page without JavaScript.
