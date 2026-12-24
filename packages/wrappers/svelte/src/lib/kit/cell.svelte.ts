/** What `defineKit()` and the component that draws a role share. */
import type { Role, RoleProps } from '@aparte/core/kit';
import { createRawSnippet, type Component, type Snippet } from 'svelte';

type Props = RoleProps<HTMLElement>[Role];
/** Any role's component: which one it is, is known where the kit is written. */
export type AnyRole = Component<Record<string, unknown>>;
export const SLOT = Symbol('aparte-role-slot');

/** The props of one role, as state: what core says replaces them whole. */
export class Cell {
    props: Props = $state.raw()!;
    constructor(props: Props) { this.props = props; }
    readonly drawn: Record<string, unknown> = $derived.by(() => {
        const props = this.props as Props & { content?: HTMLElement | null };
        return props.content ? { ...props, content: this.contentOf(props.content) } : { ...props };
    });
    private readonly placed = new WeakMap<HTMLElement, Snippet>();
    /** A dialog's content, an element of core, as a snippet to render. Core takes it back each time the dialog closes. */
    private contentOf(node: HTMLElement): Snippet {
        let snippet = this.placed.get(node);
        if (!snippet) {
            snippet = createRawSnippet(() => ({
                render: () => '<div style="display: contents"></div>',
                setup: (el) => {
                    $effect(() => { if ((this.props as RoleProps<HTMLElement>['dialog']).open && node.parentNode !== el) el.append(node); });
                },
            }));
            this.placed.set(node, snippet);
        }
        return snippet;
    }
}
