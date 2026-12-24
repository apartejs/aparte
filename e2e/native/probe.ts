/** What `play.mjs` runs: the same turn as the app's, with no screen. */
import { proof } from './turn';

(globalThis as { __PROOF?: typeof proof }).__PROOF = proof;
