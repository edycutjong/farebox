/** The one page that may talk directly, and only to show the visitor their own address. No leak guard here, by design. */
import './styles.css';
import { $ } from './dom.ts';

$('#show').addEventListener('click', async () => {
  const out = $('#address');
  out.textContent = 'Asking…';
  try {
    const res = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(15_000) });
    out.textContent = `A server you call directly sees ${(await res.text()).trim()}. Through the mixnet it sees an exit's address instead.`;
  } catch {
    out.textContent = 'The echo service did not answer. Nothing else was sent.';
  }
});
