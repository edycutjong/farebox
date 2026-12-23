/** The report itself is in the page already. This measures it again, from the tab that is looking at it. */
import './guard.ts';
import './styles.css';
import { offer, run } from './measure.ts';
import { tried } from './session.ts';

offer();
// Another way into the mixnet is another page load: go on where the last one stopped.
if (tried('tunnel') > 0) void run();
