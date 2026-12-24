/**
 * An element made before its tag is defined, and out of the page: the browser upgrades it when it
 * comes in, and not before. A property written meanwhile became the element's own, which hides the
 * setter of the class for good. Angular makes the element first and its directive after, which is
 * what defines the tag.
 */
import { expect, it } from 'vitest';
import { applyElementProps } from '../element-props.js';

it('a property written before the element is in the page reaches its setter', () => {
    const el = document.createElement('x-made-first');
    const seen: unknown[] = [];
    customElements.define('x-made-first', class extends HTMLElement {
        set items(value: unknown) { seen.push(value); }
    });
    applyElementProps(el, { items: ['a'] });
    expect(seen).toEqual([['a']]);
    expect(Object.hasOwn(el, 'items')).toBe(false);
});

it('a value given once the tag is defined is not replaced by the one that waited for it', async () => {
    const el = document.body.appendChild(document.createElement('x-defined-late'));
    applyElementProps(el, { items: ['old'], rows: ['waited'] });
    const seen: Record<string, unknown> = {};
    customElements.define('x-defined-late', class extends HTMLElement {
        set items(value: unknown) { seen['items'] = value; }
        set rows(value: unknown) { seen['rows'] = value; }
    });
    applyElementProps(el, { items: ['new'], rows: ['waited'] });
    await customElements.whenDefined('x-defined-late');
    await Promise.resolve();
    expect(seen).toEqual({ items: ['new'], rows: ['waited'] });
});
