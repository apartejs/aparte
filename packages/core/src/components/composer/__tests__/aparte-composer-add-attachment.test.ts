// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '../aparte-composer.js';
import '../aparte-composer-add-attachment.js';
import { nothingLeft, reachable } from '../../../__tests__/role-hooks.js';
import { turn } from '../../../roles/__tests__/fake-kit.js';

function mount(disabled = false) {
    const composer = document.createElement('aparte-composer');
    if (disabled) composer.setAttribute('disabled', '');
    document.body.appendChild(composer);
    const btn = document.createElement('aparte-composer-add-attachment');
    composer.appendChild(btn); // connectedCallback wires drag-drop on the root
    const add = vi.spyOn(composer as unknown as { addAttachments: (f: FileList) => void }, 'addAttachments')
        .mockImplementation(() => {});
    return { composer, add };
}

function dropFile(target: HTMLElement) {
    const e = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
    e.dataTransfer = { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] };
    target.dispatchEvent(e);
}

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('aparte-composer-add-attachment — drag-drop respects disabled', () => {
    it('attaches a dropped file when enabled', () => {
        const { composer, add } = mount(false);
        dropFile(composer);
        expect(add).toHaveBeenCalledTimes(1);
    });

    it('does NOT attach a dropped file while the composer is disabled', () => {
        const { composer, add } = mount(true);
        dropFile(composer);
        expect(add).not.toHaveBeenCalled();
    });
});

describe('aparte-composer-add-attachment — its button', () => {
    const button = (composer: Element): HTMLButtonElement => reachable(composer, 'button')[0] as HTMLButtonElement;

    it('opens the picker of files', () => {
        const { composer } = mount();
        const opened = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
        button(composer).click();
        expect(opened).toHaveBeenCalledTimes(1);
        expect((opened.mock.contexts[0] as HTMLInputElement).type).toBe('file');
    });

    it('leaves nothing on the page once the picker is closed, a file chosen or not', () => {
        const { composer, add } = mount();
        vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
        for (const closed of ['cancel', 'change']) {
            button(composer).click();
            document.querySelector('input[type="file"]')!.dispatchEvent(new Event(closed));
            expect(document.querySelector('input[type="file"]'), closed).toBeNull();
        }
        expect(add).not.toHaveBeenCalled();
    });

    it('is off while the composer is, or while it is itself, and stays on during a reply', () => {
        const { composer } = mount(true);
        const picker = composer.querySelector('aparte-composer-add-attachment')!;
        expect(button(composer).disabled).toBe(true);
        composer.removeAttribute('disabled');
        expect(button(composer).disabled).toBe(false);
        window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'm1', role: 'assistant' } }));
        expect(button(composer).disabled).toBe(false);
        window.dispatchEvent(new CustomEvent('aparte-message-done', { detail: { messageId: 'm1', role: 'assistant' } }));

        picker.setAttribute('disabled', '');
        composer.setAttribute('disabled', '');
        composer.removeAttribute('disabled');
        expect(button(composer).disabled, 'its own `disabled` holds when the composer is back').toBe(true);
    });

    it('leaves alone a button the app wrote', () => {
        const composer = document.createElement('aparte-composer');
        composer.innerHTML = '<aparte-composer-add-attachment><button class="aparte-caa-button">Mine</button></aparte-composer-add-attachment>';
        document.body.append(composer);
        composer.setAttribute('disabled', '');
        expect(composer.innerHTML).toContain('<button class="aparte-caa-button">Mine</button>');
        expect(composer.querySelector('[data-aparte-role]')).toBeNull();
    });

    it('gives its role back when it leaves the page', async () => {
        const { composer } = mount();
        composer.querySelector('aparte-composer-add-attachment')!.remove();
        await turn();
        nothingLeft();
    });
});

it('emptied by the page, then moved, it has its button again', async () => {
    const composer = document.body.appendChild(document.createElement('aparte-composer'));
    const el = composer.appendChild(document.createElement('aparte-composer-add-attachment'));
    el.replaceChildren();
    composer.prepend(el);
    expect(el.querySelectorAll('button')).toHaveLength(1);
    await turn(150);
    nothingLeft();
});
