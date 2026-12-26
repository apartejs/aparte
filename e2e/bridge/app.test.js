/* global customElements, document */
// The tests of an app that wrote the lines, with the two aliases of the page ("Get ready for 2.0").
import { expect, it } from 'vitest';
import { AparteClient } from '@aparte/core/all';
import { AparteSelect, setupAparteKit } from '@aparte/kit';

setupAparteKit();

it('has its elements, and their classes', () => {
    for (const tag of ['aparte-chat', 'aparte-sidebar', 'aparte-select']) expect(customElements.get(tag), tag).toBeDefined();
    expect(document.createElement('aparte-select')).toBeInstanceOf(AparteSelect);
    expect(AparteClient).toBeTypeOf('function');
});
