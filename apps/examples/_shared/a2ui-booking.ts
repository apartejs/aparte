/**
 * An interface the model composes: a booking form in A2UI, drawn by this site.
 *
 * The scripted model answers "Book a table" with a ```a2ui block. `@aparte/plugin-a2ui` reads it
 * into a surface; the render below is this site's: the seven components the form uses, each drawn
 * with the kit's recipes, the way an app draws A2UI's catalog in its own design. What the person
 * types goes into the surface's data model, and the button sends it as their next message.
 */
import { setupA2ui, type A2uiComponent, type A2uiRenderContext, type A2uiSurface } from '@aparte/plugin-a2ui';
import type { Scenario } from '@aparte/provider-scenario';

/** What the path is asked with: the browser suite's prompt. */
export const A2UI_PROMPT = 'Book a table for dinner.';

const FORM = [
    {
        version: '1.0',
        createSurface: {
            surfaceId: 'booking',
            components: [
                { id: 'root', component: 'Card', child: 'body' },
                { id: 'body', component: 'Column', children: ['place', 'name', 'guests', 'line', 'actions'] },
                { id: 'place', component: 'Text', variant: 'h3', text: { '@path': '/restaurant' } },
                { id: 'name', component: 'TextField', label: 'Name', value: { '@path': '/booking/name' } },
                { id: 'guests', component: 'TextField', label: 'Guests', value: { '@path': '/booking/guests' } },
                { id: 'line', component: 'Divider' },
                { id: 'actions', component: 'Row', children: ['book'] },
                {
                    id: 'book', component: 'Button', variant: 'primary', child: 'book-label',
                    action: { event: {
                        name: 'book_table',
                        userMessage: 'Book the table',
                        context: { name: { '@path': '/booking/name' }, guests: { '@path': '/booking/guests' } },
                    } },
                },
                { id: 'book-label', component: 'Text', text: 'Book' },
            ],
            dataModel: { restaurant: 'Le Petit Zinc, 8 pm', booking: { name: '', guests: '2' } },
        },
    },
].map((message) => JSON.stringify(message)).join('\n');

export const A2UI_SCENARIOS: Record<string, Scenario> = {
    bookingForm: { when: /\bbook a table\b/i, turn: `Here is the booking form:\n\n\`\`\`a2ui\n${FORM}\n\`\`\`` },
    booked: { when: /^Book the table:/, turn: 'Booked: your table is waiting at 8 pm.' },
};

/** One component, drawn with the kit's recipes; a type this site does not draw is skipped. */
function draw(component: A2uiComponent, scope: string, ctx: A2uiRenderContext): HTMLElement | null {
    const inside = () => ctx.children(component, scope).flatMap((child) => draw(child.component, child.scope, ctx) ?? []);
    const el = (tag: string, className: string, children: Node[] = []) => {
        const node = document.createElement(tag);
        node.className = className;
        node.append(...children);
        return node;
    };
    switch (component.component) {
        case 'Card':
            return el('div', 'aparte-card', [el('div', 'aparte-card__body', inside())]);
        case 'Column':
            return el('div', 'site-a2ui-column', inside());
        case 'Row':
            return el('div', 'site-a2ui-row', inside());
        case 'Divider':
            return el('hr', 'aparte-divider');
        case 'Text': {
            const heading = /^h\d$/.test(String(component['variant']));
            const text = el(heading ? 'strong' : 'span', heading ? 'site-a2ui-heading' : '');
            text.textContent = String(ctx.value(component['text'], scope) ?? '');
            return text;
        }
        case 'TextField': {
            const input = el('input', 'aparte-field') as HTMLInputElement;
            input.value = String(ctx.value(component['value'], scope) ?? '');
            input.addEventListener('input', () => ctx.write(component['value'], input.value, scope));
            const label = el('span', 'aparte-field-label');
            label.textContent = String(ctx.value(component['label'], scope) ?? '');
            return el('label', 'site-a2ui-field', [label, input]);
        }
        case 'Button': {
            const primary = component['variant'] === 'primary';
            const button = el('button', `aparte-btn ${primary ? 'aparte-btn--solid' : 'aparte-btn--outline'}`, inside()) as HTMLButtonElement;
            button.type = 'button';
            // A button the site cannot act on is drawn as one: disabled.
            if (ctx.act) button.addEventListener('click', () => ctx.act!(component, scope));
            else button.disabled = true;
            return button;
        }
        default:
            return null;
    }
}

/** The ```a2ui blocks drawn by this site, and a pressed button sent as the person's next message. */
export function setupA2uiBooking(): void {
    setupA2ui({
        render: (surface: A2uiSurface, ctx) => draw(surface.components.get('root')!, '', ctx) ?? document.createElement('div'),
        onAction: ({ action }, { element }) => {
            const chat = element.closest('aparte-chat-bubble')?.parentElement?.closest('aparte-chat, [data-aparte-chat]');
            type Composer = HTMLElement & { streaming: boolean; panelActive: boolean; setValue(value: string): void; submit(): void };
            const composer = chat?.querySelector<Composer>('aparte-composer');
            if (!composer || composer.streaming || composer.panelActive) return;
            const said = Object.entries(action.context).map(([key, value]) => `${key} ${String(value)}`).join(', ');
            composer.setValue(`${action.userMessage ?? action.name}: ${said}`);
            composer.submit();
        },
    });
}
