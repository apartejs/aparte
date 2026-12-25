// @vitest-environment jsdom
/**
 * A library of web components keeps the input of its field in a shadow root: seen from the panel, a
 * key typed there comes from the component, not from a field. Escape in it must refuse nothing and
 * lose nothing of what is written, and Enter must send it, as with a field drawn in the page.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../../index.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import { requestUserInput } from '../../../elicitation/index.js';
import type { AparteElicitationRequest } from '../../../elicitation/types.js';
import { defineKit } from '../../../kit.js';
import { aparteKit } from '../../../../../../packages/plugins/kit/src/kit.js';
import type { RoleMount } from '../../../roles/index.js';
import { byName } from '../../../__tests__/role-hooks.js';

/** `<acme-field>`: a host in the page, its input inside. */
class AcmeField extends HTMLElement {
    readonly input: HTMLInputElement | HTMLTextAreaElement;
    constructor(multiline = false) {
        super();
        this.input = document.createElement(multiline ? 'textarea' : 'input');
        // As a field that grows with what is written starts.
        if (this.input instanceof HTMLTextAreaElement) this.input.rows = 1;
        this.attachShadow({ mode: 'open' }).append(this.input);
    }
}
customElements.define('acme-field', AcmeField);
const field: RoleMount<'field'> = (box, props, slot) => {
    const el = new AcmeField(props.multiline);
    el.setAttribute('data-aparte-part', 'input');
    el.input.addEventListener('input', () => props.onValue(el.input.value));
    box.append(el);
    slot.ready();
    return { update: () => slot.ready(), destroy: () => el.remove() };
};

let end: AbortController;
beforeEach(() => {
    aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'acme', roles: { field } }));
    document.body.innerHTML = '<aparte-chat></aparte-chat>';
});
afterEach(() => { end.abort(); document.body.innerHTML = ''; aparteGlobalConfig.setKit(aparteKit); });

/** A request, what is written in its field, and what a key there comes to. */
function asked(request: Partial<AparteElicitationRequest>, prepare?: (panel: HTMLElement) => void) {
    end = new AbortController();
    let answer: unknown = 'open';
    requestUserInput({ message: 'Allow it?', signal: end.signal, ...request } as AparteElicitationRequest).then((a) => { answer = a; }, () => { /* taken away */ });
    const panel = document.querySelector<HTMLElement>('.aparte-elic-panel')!;
    prepare?.(panel);
    const { input } = panel.querySelector<AcmeField>('acme-field')!;
    input.value = 'not this one';
    input.dispatchEvent(new Event('input'));
    return async (key: string, more: KeyboardEventInit = {}): Promise<unknown> => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...more }));
        await new Promise((r) => { setTimeout(r, 0); });
        return answer;
    };
}
const APPROVAL = { kind: 'approval' as const, options: [{ value: 'yes', label: 'Allow' }, { value: 'no', label: 'Deny', tone: 'deny' as const }] };
const CHOICE = { schema: { type: 'enum' as const, options: [{ value: 'a' }, { value: 'b' }] } };
const other = (panel: HTMLElement): void => byName(panel, 'button', 'Other…').click();

describe.each<[string, Partial<AparteElicitationRequest>, ((panel: HTMLElement) => void) | undefined, unknown]>([
    ['what is written instead of an approval', APPROVAL, undefined, { instruction: 'not this one' }],
    ['the text a question asks for', { schema: { type: 'string' } }, undefined, 'not this one'],
    ['the free answer among several', CHOICE, other, 'not this one'],
])('%s', (_, request, prepare, content) => {
    it('is not lost to Escape, nor cut by a digit', async () => {
        const press = asked(request, prepare);
        expect(await press('Escape')).toBe('open');
        expect(await press('1')).toBe('open');
    });

    it('is sent by Enter', async () => {
        expect(await asked(request, prepare)('Enter')).toEqual({ action: 'accept', content });
    });
});

it('an answer of several lines keeps its Enter', async () => {
    expect(await asked({ schema: { type: 'string', multiline: true } })('Enter')).toBe('open');
});
