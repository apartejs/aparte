// The chat as an app that chose aparté's look has it. Core's own setup calls this, and so does every
// package that takes core's setup. Asked for only where there is a page: an element is an `HTMLElement`.
if (typeof document !== 'undefined') (await import('./src/setup.js')).setupAparteKit();

export {};
