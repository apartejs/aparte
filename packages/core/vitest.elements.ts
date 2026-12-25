// The elements, defined for core's tests the way `/all` defines them for a page: a class file
// defines nothing on import, and most tests import one class and draw it with the others.
// Core only: the other packages import core's root, which does it itself.
import { expect } from 'vitest';

/** They put a tag nothing has defined on the page on purpose, and define what they test. */
const DEFINES_ITS_OWN = [
    'context.test.ts',
    'launcher.test.ts',
    'scroll-rail.test.ts',
    'drawer-a11y.test.ts',
    'chat-events.test.ts',
    'the-root-defines-the-chat.test.ts',
    'an-undefined-element-is-named.test.ts',
    'the-elements-entry-defines-nothing.test.ts',
    'node-entry-under-a-dom.test.ts',
];

const file = expect.getState().testPath ?? '';
if (typeof HTMLElement !== 'undefined' && !DEFINES_ITS_OWN.some((name) => file.endsWith(`/${name}`))) {
    const { defineRoot } = await import('./src/define-root.js');
    const { defineAllElements } = await import('./src/elements.js');
    defineRoot();
    defineAllElements();
}
