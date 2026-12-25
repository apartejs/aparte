/**
 * `composerLayout`, the order of the parts of the message box, and `messageLayout`, how the messages
 * stand. The same test in the four wrappers.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import '@angular/compiler';
import { Component, CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents, type AparteComposerLayout } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';

registerAllComponents();

@Component({
    standalone: true,
    imports: [AparteChatComponent],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `<aparte-chat attachments><i slot="toolbar"></i><p slot="above-composer">notice</p></aparte-chat>`,
})
class ToolbarHost {}

/** The parts of the box in the order the DOM has them, those of the row in brackets, what is under the box after a slash. */
const order = (container: Element): string => {
    const name = (el: Element) => el.tagName.toLowerCase().replace('aparte-composer-', '') + (el.hasAttribute('data-empty') ? '(empty)' : '');
    const shell = container.querySelector('.aparte-composer-shell')!;
    const inside = [...shell.children].map((el) => (el.classList.contains('aparte-composer-row') ? `[${[...el.children].map(name).join(' ')}]` : name(el)));
    // What stands under the box, after it.
    return [...inside, ...[...shell.parentElement!.querySelectorAll(':scope > .aparte-composer-shell ~ *')].map((el) => `/ ${name(el)}`)].join(' ');
};
const editor = (container: Element) => container.querySelector<HTMLElement>('.aparte-ci-editor')!;

@Component({
    standalone: true,
    imports: [AparteChatComponent],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `<aparte-chat attachments [composerLayout]="layout()"><i slot="toolbar">mine</i></aparte-chat>`,
})
class LaidOutHost { readonly layout = signal<AparteComposerLayout>('inline'); }

describe('the messages', () => {
    it('are laid out by the word on the shell, and by none when nothing is said', async () => {
        await TestBed.configureTestingModule({ imports: [AparteChatComponent] }).compileComponents();
        const fixture = TestBed.createComponent(AparteChatComponent);
        fixture.detectChanges();
        const shell = (fixture.nativeElement as HTMLElement).querySelector('.aparte-chat-container')!;
        expect(shell.hasAttribute('message-layout')).toBe(false);
        for (const word of ['log', 'bubbles'] as const) {
            fixture.componentRef.setInput('messageLayout', word);
            fixture.detectChanges();
            expect(shell.getAttribute('message-layout')).toBe(word);
        }
    });
});

describe('the message box', () => {
    beforeEach(async () => { await TestBed.configureTestingModule({ imports: [AparteChatComponent, ToolbarHost, LaidOutHost] }).compileComponents(); });

    it('is one line unless it is told: Angular cannot say whether a toolbar is projected', async () => {
        const fixture = TestBed.createComponent(ToolbarHost);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(order(fixture.nativeElement)).toBe('attachments [add-attachment input toolbar send]');
        expect(fixture.nativeElement.querySelector('.aparte-above-composer > p')?.textContent, 'what is above it is in a box on its edges').toBe('notice');
    });

    it('has the toolbar that is projected, wherever the layout puts it, and as many times as it moves', async () => {
        const fixture = TestBed.createComponent(LaidOutHost);
        for (const [layout, parts] of [
            ['inline', 'attachments [add-attachment input toolbar send]'], ['under', 'attachments [add-attachment input send] / toolbar'],
            ['dock', 'attachments input [add-attachment toolbar send]'], ['under', 'attachments [add-attachment input send] / toolbar'], ['stacked', 'attachments input [add-attachment toolbar send]'],
        ] as const) {
            fixture.componentInstance.layout.set(layout);
            fixture.detectChanges();
            await fixture.whenStable();
            expect(order(fixture.nativeElement), layout).toBe(parts);
            expect(fixture.nativeElement.querySelector('aparte-composer-toolbar').textContent.trim(), layout).toBe('mine');
        }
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
