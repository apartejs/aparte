/**
 * `@aparte/core/all`: the root, which defines the chat, and every element that goes around one: the
 * list of conversations, the suggestions, the context gauge, the scroll rail, the sidebar, the split, the views, the browser, the launcher.
 *
 * `@aparte/core/browser`, the address the docs give to a test runner, is this file too: a runner
 * takes the server's entry of the root, and a test of a list or a launcher needs them defined.
 *
 * @packageDocumentation
 */
import { defineAllElements } from './elements.js';

export * from './index.js';

defineAllElements();
