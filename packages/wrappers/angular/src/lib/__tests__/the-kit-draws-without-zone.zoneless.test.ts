/**
 * A page without zone.js, and a chat no wrapper holds: the kit draws in an application of its own,
 * which has to draw again by itself. Angular 19 and 20 schedule nothing without zone.js unless told.
 */
import { expect, it, vi } from 'vitest';
import '@angular/compiler';
import { Component, input, signal } from '@angular/core';
import { aparteGlobalConfig, mountButton } from '@aparte/core';
import type { RoleProps } from '@aparte/core/kit';
import { defineKit, type RoleView } from '../../../kit/src/index';

const count = signal(0);
@Component({ selector: 'kit-counter', standalone: true, template: `<button data-aparte-part="root" (click)="more()">{{ props().label }} {{ count() }}</button>` })
class Counter implements RoleView<'button'> {
    readonly props = input.required<RoleProps<HTMLElement>['button']>();
    readonly count = count;
    more(): void { count.update((n) => n + 1); }
}

it('says it is ready, takes the focus, and shows what a click changed', async () => {
    expect('Zone' in globalThis, 'this project loads no zone.js').toBe(false);
    aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'counter', roles: { button: { component: Counter } } }));
    const chat = document.body.appendChild(document.createElement('div'));
    chat.setAttribute('data-aparte-chat', '');
    const box = chat.appendChild(document.createElement('div'));
    const handle = mountButton(box, { label: 'Count', onAct() {} }, { owner: box });
    handle.focus('root');
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Count 0'));
    box.querySelector('button')!.click();
    await vi.waitFor(() => expect(box.textContent).toBe('Count 1'));
    handle.destroy();
    aparteGlobalConfig.setKit(null);
});
