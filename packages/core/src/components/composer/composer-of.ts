import type { AparteComposer } from './aparte-composer.js';

/** The message box a part of it sits in. */
export const composerOf = (part: Element): AparteComposer | null => part.closest<AparteComposer>('aparte-composer');
