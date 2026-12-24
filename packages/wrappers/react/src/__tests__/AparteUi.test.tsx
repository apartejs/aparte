import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { AparteUi, type AparteUiHandle } from '../components/AparteUi';
import { registerAllComponents } from '@aparte/core';

// Real aparté elements — the whole point is that they are attribute-driven.
registerAllComponents();

/** Records what it is told: each attribute change it hears, and each assignment of `items`. */
class FxProbe extends HTMLElement {
    static get observedAttributes(): string[] { return ['mode']; }
    heard: string[] = [];
    sets = 0;
    private _items: unknown = null;
    get items(): unknown { return this._items; }
    set items(value: unknown) { this._items = value; this.sets++; }
    attributeChangedCallback(name: string): void { this.heard.push(name); }
    say(...words: unknown[]): string { return `${this.localName}: ${words.join(' ')}`; }
}
if (!customElements.get('fx-probe')) customElements.define('fx-probe', FxProbe);

describe('AparteUi', () => {
    beforeEach(() => cleanup());

    it('mounts the named element and applies props as ATTRIBUTES', () => {
        // Regression: applyProps used to assign DOM *properties*. aparté elements are
        // attribute-driven (observedAttributes), so that was a silent no-op — and on
        // <aparte-composer>, whose `placeholder`/`disabled` are getter-only accessors,
        // it threw outright.
        const { container } = render(
            <AparteUi name="aparte-composer" props={{ placeholder: 'Ask…', '--glow-speed': '4s' }} />,
        );
        const el = container.querySelector('aparte-composer') as HTMLElement;
        expect(el).not.toBeNull();
        expect(el.getAttribute('placeholder')).toBe('Ask…');
        // The element's own getter reads the attribute back — i.e. it really took effect.
        expect((el as unknown as { placeholder: string }).placeholder).toBe('Ask…');
        // `--` keys stay CSS custom properties.
        expect(el.style.getPropertyValue('--glow-speed')).toBe('4s');
    });

    it('gives its element through the ref, and calls its methods', () => {
        const ref = React.createRef<AparteUiHandle>();
        const { container } = render(<AparteUi ref={ref} name="fx-probe" props={{}} />);
        expect(ref.current!.getElement()).toBe(container.querySelector('fx-probe'));
        expect(ref.current!.callMethod('say', 'one', 2)).toBe('fx-probe: one 2');
        // One the element does not have is no crash.
        expect(ref.current!.callMethod('nothing')).toBeUndefined();
    });

    it('maps true to a bare attribute and false/null to removal', () => {
        const { container, rerender } = render(<AparteUi name="aparte-composer" props={{ disabled: true }} />);
        const el = container.querySelector('aparte-composer') as HTMLElement;
        expect(el.hasAttribute('disabled')).toBe(true);
        expect((el as unknown as { disabled: boolean }).disabled).toBe(true);

        rerender(<AparteUi name="aparte-composer" props={{ disabled: false }} />);
        expect(el.hasAttribute('disabled')).toBe(false);
    });

    // A key that leaves the bag (`{ ...(busy && { disabled: true }) }` once busy ends) is cleared:
    // the wrapper hands the WHOLE bag (`replace`). Written key by key, the attribute stayed.
    it('clears a key that leaves the props bag', () => {
        const { container, rerender } = render(<AparteUi name="aparte-composer" props={{ disabled: true }} />);
        const el = container.querySelector('aparte-composer') as HTMLElement;
        expect(el.hasAttribute('disabled')).toBe(true);
        rerender(<AparteUi name="aparte-composer" props={{}} />);
        expect(el.hasAttribute('disabled')).toBe(false);
    });

    it('hands objects over as properties (an attribute cannot carry them)', () => {
        const payload = { a: 1 };
        const { container } = render(<AparteUi name="aparte-chat-bubble" props={{ someData: payload }} />);
        const el = container.querySelector('aparte-chat-bubble') as HTMLElement;
        expect((el as unknown as { someData: unknown }).someData).toBe(payload);
        expect(el.hasAttribute('someData')).toBe(false);
    });

    // An inline `props={{ … }}` is a new object on every render. The element hears an attribute
    // only when its value changes, and gets an object property again every time — it may have
    // been mutated in place — so its setter can keep what the person was doing.
    it('re-rendered with an equal prop bag, writes no attribute again and hands the object again', () => {
        const items = ['a'];
        const { container, rerender } = render(<AparteUi name="fx-probe" props={{ mode: 'ask', items }} />);
        const el = container.querySelector('fx-probe') as FxProbe;
        expect(el.heard).toEqual(['mode']);
        const sets = el.sets;
        rerender(<AparteUi name="fx-probe" props={{ mode: 'ask', items }} />);
        expect(el.heard).toEqual(['mode']);
        expect(el.sets).toBe(sets + 1);
        rerender(<AparteUi name="fx-probe" props={{ mode: 'auto', items }} />);
        expect(el.heard).toEqual(['mode', 'mode']);
    });

    it('exposes the element and forwards a DEFAULT_EVENTS event', () => {
        const seen: CustomEvent[] = [];
        const { container } = render(
            <AparteUi name="aparte-composer" onElementEvent={(e) => seen.push(e)} />,
        );
        const el = container.querySelector('aparte-composer') as HTMLElement;
        el.dispatchEvent(new CustomEvent('aparte-send', { detail: { content: 'hi' } }));
        expect(seen).toHaveLength(1);
        expect(seen[0].type).toBe('aparte-send');
    });
});
