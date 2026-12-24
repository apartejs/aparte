/**
 * `@aparte/svelte/kit`: a kit made of Svelte 5 components.
 *
 *     aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'mine', roles: { button: MyButton } }));
 *
 * Core mounts a role in a box anywhere under the chat; Svelte draws it there with the contexts of
 * the nearest `<AparteChat>` or `<AparteUi>` of `@aparte/svelte/runes`. Its own entry: an app
 * without such a kit does not load it.
 */
import type { AparteKit, Role, RoleMount, RoleProps, RoleSlot } from '@aparte/core/kit';
import { defineKit as defineMountedKit } from '@aparte/core/kit';
import { flushSync, getContext, mount, tick, unmount, type Component, type Snippet } from 'svelte';
import { OUTLET } from '../outlet.js';
import { Cell, SLOT, type AnyRole } from './cell.svelte.js';
import MountedRole from './MountedRole.svelte';

/** What a component of the kit receives; a dialog's `content` is a snippet to render. */
export type KitProps<R extends Role> = RoleProps<Snippet>[R];

interface SvelteKit {
    /** The contract this file was written for: write the number, do not import it. */
    contract: number;
    /** For the warnings of development. */
    name: string;
    /** One component a role. A role left out is the browser's element. */
    roles: { [R in Role]?: Component<KitProps<R>> };
    /** The classes of the few buttons, menus and dialogs core keeps drawing itself. */
    classes?: AparteKit['classes'];
}

/** What core gives the role being drawn: `layer` to float in, `dir`, `icon(name)`. In any component of the kit. */
export function useRoleSlot(): RoleSlot {
    const slot = getContext<RoleSlot | undefined>(SLOT);
    if (!slot) throw new Error('[aparte] useRoleSlot() is for a component of a kit, drawn by the chat');
    return slot;
}

/** The kit `config.setKit()` takes, made of Svelte components. */
export function defineKit(kit: SvelteKit): AparteKit {
    const drawnBy = (component: AnyRole): RoleMount<Role> => (box, props, slot) => {
        const cell = new Cell(props);
        let app: object | null = null;
        let here = true;
        // A turn later: a wrapper leaves its contexts in an effect, after its elements came to the
        // page, and drawing while the app is mounting stops it half way.
        void tick().then(() => {
            if (!here) return;
            app = mount(MountedRole, {
                target: box, context: (slot.outlet as Map<unknown, unknown> | null) ?? undefined, props: { component, cell, slot },
            });
            flushSync(); // one batch a box: the cost of a common one grows with its square
        });
        return {
            // A choice acts right after this call, and the focus trap of the menu must be down by then.
            // Any other time it is drawn with the rest: a library places its menu in a later turn.
            update(next) {
                cell.props = next;
                if (app && slot.picked) flushSync();
            },
            destroy() {
                here = false;
                if (app) void unmount(app);
            },
        };
    };
    const roles = Object.fromEntries(Object.entries(kit.roles).map(([role, component]) => [role, drawnBy(component as unknown as AnyRole)])) as AparteKit['roles'];
    return defineMountedKit({
        contract: kit.contract, name: kit.name, roles, outlet: OUTLET, ...(kit.classes ? { classes: kit.classes } : {}),
    });
}
