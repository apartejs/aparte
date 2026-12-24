/**
 * `composerLayout`: the order of the parts of the message box. The same test in the four wrappers.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import '@angular/compiler';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';

registerAllComponents();

@Component({
    standalone: true,
    imports: [AparteChatComponent],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `<aparte-chat attachments><i slot="toolbar"></i><p slot="above-composer">notice</p></aparte-chat>`,
})
class ToolbarHost {}

/** The parts of the box in the order the DOM has them, those of the row in brackets. */
const order = (container: Element): string => {
    const name = (el: Element) => el.tagName.toLowerCase().replace('aparte-composer-', '') + (el.hasAttribute('data-empty') ? '(empty)' : '');
    return [...container.querySelector('.aparte-composer-shell')!.children]
        .map((el) => (el.classList.contains('aparte-composer-row') ? `[${[...el.children].map(name).join(' ')}]` : name(el))).join(' ');
};
const editor = (container: Element) => container.querySelector<HTMLElement>('.aparte-ci-editor')!;

describe('the message box', () => {
    beforeEach(async () => { await TestBed.configureTestingModule({ imports: [AparteChatComponent, ToolbarHost] }).compileComponents(); });

    it('is one line unless it is told: Angular cannot say whether a toolbar is projected', async () => {
        const fixture = TestBed.createComponent(ToolbarHost);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(order(fixture.nativeElement)).toBe('attachments [add-attachment input toolbar send]');
        expect(fixture.nativeElement.querySelector('.aparte-above-composer > p')?.textContent, 'what is above it is in a box on its edges').toBe('notice');
    });

    it('takes the layout it is given, says it on its shell, and keeps what is typed and the focus', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        document.body.append(fixture.nativeElement);
        fixture.detectChanges();
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        editor(root).textContent = 'Two words';
        editor(root).dispatchEvent(new Event('input', { bubbles: true }));
        editor(root).focus();
        fixture.componentRef.setInput('composerLayout', 'stacked');
        fixture.detectChanges();
        expect(order(root)).toBe('input [toolbar(empty) send]');
        expect(root.querySelector('.aparte-chat-container')!.getAttribute('composer-layout')).toBe('stacked');
        expect(editor(root).textContent).toBe('Two words');
        expect(document.activeElement).toBe(editor(root));
        fixture.componentRef.setInput('composerLayout', 'inline');
        fixture.detectChanges();
        expect(editor(root).textContent).toBe('Two words');
        expect((root.querySelector('aparte-composer') as unknown as { value: string }).value).toBe('Two words');
        root.remove();
    });
});
