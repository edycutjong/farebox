/// <reference types="vite/client" />
/** Made at build time from the recorded logs (`vite.config.ts`, `riders.ts`). */
declare module 'virtual:riders' {
  const riders: import('./riders.ts').Riders;
  export default riders;
}
