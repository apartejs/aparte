/**
 * A directive defines the element it types: a template that shows a list imports the list's
 * directive, and nothing else has to be called. Core's root defines them all for now, so it is kept
 * quiet here.
 */
import { Component, Directive, ElementRef, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { AparteComposerSendDirective, AparteConversationListDirective, AparteLauncherDirective, AparteSidebarDirective } from '../../generated/element.directives';

vi.mock('../../../../../core/src/define-all.js', () => ({ defineAll: () => { /* the root, defining nothing */ } }));

@Component({
    standalone: true,
    imports: [AparteConversationListDirective],
    template: '<aparte-conversation-list [activeId]="\'b\'" [conversations]="rows"></aparte-conversation-list>',
})
class ListComponent {
    rows = [{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }] as never;
}

it('the first list a page shows has its rows, though its tag was made before its directive', () => {
    expect(AparteLauncherDirective).toBeDefined();
    expect(customElements.get('aparte-conversation-list')).toBeUndefined();
    const fixture = TestBed.createComponent(ListComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-select-id]')];
    expect(rows.map((row) => row.getAttribute('data-select-id'))).toEqual(['a', 'b']);
    expect(customElements.get('aparte-launcher')).toBeUndefined();
    fixture.destroy();
});

it("an app's own directive on the tag finds the element ready", () => {
    const seen: boolean[] = [];
    @Directive({ selector: 'aparte-sidebar, aparte-composer-send', standalone: true })
    class OfTheApp {
        constructor() {
            const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
            seen.push(el instanceof (customElements.get(el.localName) ?? Map));
        }
    }
    @Component({
        standalone: true,
        imports: [AparteSidebarDirective, AparteComposerSendDirective, OfTheApp],
        // In a block, whose elements are made before they are in the page.
        template: '@if (on) { <aparte-sidebar></aparte-sidebar><aparte-composer-send></aparte-composer-send> }',
    })
    class PageComponent { on = true; }
    TestBed.createComponent(PageComponent).detectChanges();
    expect(seen).toEqual([true, true]);
});
