/**
 * `@aparte/core/all`: the root, with every element of core defined.
 *
 * `@aparte/core/browser`, the address the docs give to a test runner, is this file too: a runner
 * takes the server's entry of the root, and a test of a list or a launcher needs them defined.
 *
 * @packageDocumentation
 */
import { defineAllElements } from './elements.js';

export * from './index.js';

defineAllElements();
