// The elements, defined as `setupAparteKit()` defines them: a class file defines nothing on import.
import { expect } from 'vitest';

/** It checks what the call does, so nothing may be done before it. */
const file = expect.getState().testPath ?? '';
if (typeof HTMLElement !== 'undefined' && !/[\\/]setup\.test\.ts$/.test(file)) (await import('./src/index.js')).setupAparteKit();
