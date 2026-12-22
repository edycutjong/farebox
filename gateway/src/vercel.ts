/** Entry point on Vercel. */
import { createGateway } from './app.ts';
import { envFromProcess } from './env.ts';
import { toNode } from './server.ts';

export default toNode(createGateway(envFromProcess()));
