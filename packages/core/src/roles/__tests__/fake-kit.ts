/** A kit whose components are what the test wants a library to do. */
import { defineKit } from '../../kit.js';
import type { AparteKit, RoleMount, RoleSlot } from '../index.js';

export type Any = Record<string, any>;
export interface Seen { props: Any; slot: RoleSlot; box: HTMLElement; updates: number; gone: boolean }

/** What each role's last component was told. Emptied by {@link forget}. */
export const seen: Record<string, Seen> = {};
export const forget = (): void => { for (const role of Object.keys(seen)) delete seen[role]; };

/** A component of `role`; `ready: false` leaves the test to say when it is drawn. */
export const component = (role: string, ready = true): RoleMount<never> => ((box: HTMLElement, props: Any, slot: RoleSlot) => {
    const me: Seen = (seen[role] = { props, slot, box, updates: 0, gone: false });
    const el = document.createElement('div');
    const draw = (): void => {
        const parts = role === 'actions' ? (me.props['items'] as { id: string }[]).map((i) => i.id) : [{ menu: 'trigger', field: 'input', dialog: 'safe' }[role] ?? 'root'];
        el.replaceChildren(...parts.map((p) => { const b = document.createElement(p === 'input' ? 'input' : 'button'); b.setAttribute('data-aparte-part', p); return b; }));
        if (role === 'dialog' && me.props['open'] && me.props['content']) el.append(me.props['content'] as HTMLElement);
        if (ready) slot.ready();
    };
    box.append(el);
    draw();
    return { update(next: Any) { me.props = next; me.updates++; draw(); }, destroy() { me.gone = true; el.remove(); } };
}) as never;

export const kit = (more: Partial<AparteKit> = {}): AparteKit => defineKit({
    contract: 1, name: 'test',
    roles: Object.fromEntries(['button', 'actions', 'menu', 'dialog', 'field', 'select'].map((r) => [r, component(r)])) as AparteKit['roles'],
    ...more,
});

export const turn = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** The part the focus is on, whatever drew it. */
export const part = (): string | null => document.activeElement?.closest('[data-aparte-part]')?.getAttribute('data-aparte-part') ?? null;
