// @vitest-environment jsdom
/**
 * Send is the one button a chat cannot do without. It is drawn in the turn the element comes to
 * the page, whatever the kit, and a component that fails leaves a button that sends.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../aparte-composer.js';
import '../aparte-composer-input.js';
import '../aparte-composer-send.js';
import type { AparteComposer } from '../aparte-composer.js';
import { aparteGlobalConfig } from '../../../config/aparte-config.js';
import { defineKit } from '../../../kit.js';
import { aparteKit } from '../../../../../../packages/plugins/kit/src/kit.js';
import { page } from '../../../roles/page.js';
import type { AparteKit, RoleMount, RoleProps, RoleSlot } from '../../../roles/index.js';

afterEach(() => { document.body.replaceChildren(); aparteGlobalConfig.setKit(aparteKit); page.warned.clear(); });

/** In the page and drawn, with no turn of the event loop between the two. */
function mount(kit: AparteKit | null): { composer: AparteComposer; button: HTMLButtonElement | null; sent: string[] } {
    aparteGlobalConfig.setKit(kit);
    document.body.innerHTML = '<aparte-composer><aparte-composer-input></aparte-composer-input><aparte-composer-send></aparte-composer-send></aparte-composer>';
    const composer = document.querySelector<AparteComposer>('aparte-composer')!;
    const sent: string[] = [];
    composer.addEventListener('aparte-send', (e) => sent.push(e.detail.content));
    return { composer, button: composer.querySelector('aparte-composer-send button'), sent };
}
const component = (fails: boolean): AparteKit => defineKit({ contract: 1, name: 'test', roles: { button: ((box: HTMLElement, props: RoleProps<HTMLElement>['button'], slot: RoleSlot) => {
    if (fails) throw new Error('no');
    const el = box.appendChild(document.createElement('button'));
    let now = props;
    const draw = (): void => { el.setAttribute('aria-label', now.label); el.disabled = now.disabled; el.dataset['apartePart'] = 'root'; slot.ready(); };
    el.addEventListener('click', () => now.onAct());
    draw();
    return { update(next: typeof props) { now = next; draw(); }, destroy: () => el.remove() };
}) as RoleMount<'button'> } });

describe('Send', () => {
    it.each([['our kit', (): AparteKit | null => aparteKit], ['the browser\'s elements', (): AparteKit | null => null], ['a component', (): AparteKit | null => component(false)]] as const)('is drawn at once by %s, and sends', (_name, kit) => {
        const { composer, button, sent } = mount(kit());
        expect(button?.getAttribute('aria-label')).toBe('Send');
        expect(button!.disabled).toBe(true);
        composer.setValue('Hello');
        const now = composer.querySelector<HTMLButtonElement>('aparte-composer-send button')!;
        expect(now.disabled).toBe(false);
        now.click();
        expect(sent).toEqual(['Hello']);
    });

    it('a component that fails leaves the browser\'s button, which sends', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { composer, button, sent } = mount(component(true));
        expect(button!.classList.contains('aparte-n-btn')).toBe(true);
        composer.setValue('Hello');
        composer.querySelector<HTMLButtonElement>('aparte-composer-send button')!.click();
        expect(sent).toEqual(['Hello']);
        vi.restoreAllMocks();
    });
});
