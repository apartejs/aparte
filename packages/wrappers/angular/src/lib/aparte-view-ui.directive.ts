import {
    ApplicationRef,
    DestroyRef,
    Directive,
    PLATFORM_ID,
    TemplateRef,
    booleanAttribute,
    effect,
    inject,
    input,
    untracked,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { registerView, type AparteConfig, type AparteView, type AparteViewMounted, type AparteViewType } from '@aparte/core';

/**
 * Your own template as a view beside the chat, a tab each.
 *
 * ```html
 * <ng-template aparteViewUI="map" label="Map" icon="globe" let-view>
 *   <app-city-map [view]="view" />
 * </ng-template>
 * ```
 *
 * It tells every `<aparte-views>` of the page of that kind, for as long as the template is in the page.
 * The person opens as many as they like. Each is created with what your app provides where you declare
 * the template, and keeps its state while its tab is out of sight.
 *
 * `let-view` is an `AparteView`: what it was opened on (`data`), and what to say of it (`update`,
 * `close`). Underneath it is core's `registerView`; nothing is declared in a server render.
 */
@Directive({
    selector: 'ng-template[aparteViewUI]',
    standalone: true,
})
export class AparteViewUIDirective {
    /** The kind, a name of yours: `'map'`. What `open()` takes. */
    readonly type = input.required<string>({ alias: 'aparteViewUI' });
    /** What the list and its tabs say. */
    readonly label = input.required<string>();
    /** A name of the icon set, or an SVG of yours. */
    readonly icon = input<string | undefined>(undefined);
    /** Its shortcut, shown in the list and heard on the page: `'Ctrl+Shift+M'`. */
    readonly keys = input<string | undefined>(undefined);
    /** One tab at most. */
    readonly unique = input(false, { transform: booleanAttribute });
    /** `false`: left out of the `+`, for a kind your own code opens. */
    readonly listed = input(true, { transform: booleanAttribute });
    /** A word after its name in the list. */
    readonly hint = input<string | undefined>(undefined);
    /** The tools it goes with: its tab joins the row, marked, when the agent runs one. */
    readonly follows = input<readonly string[]>([]);
    /** The tools whose lines in the chat open it, by name. */
    readonly opens = input<AparteViewType['opens']>(undefined);
    /** What a conversation has of this kind, listed by name at the end of the `+`. */
    readonly items = input<AparteViewType['items']>(undefined);
    /** The config to declare it on. Defaults to the global one. */
    readonly config = input<AparteConfig | undefined>(undefined, { alias: 'aparteViewUIConfig' });

    private readonly template = inject<TemplateRef<{ $implicit: AparteView }>>(TemplateRef);
    private readonly app = inject(ApplicationRef);
    private back: (() => void) | null = null;

    constructor() {
        const browser = isPlatformBrowser(inject(PLATFORM_ID));
        effect(() => {
            const kind = {
                id: this.type(), label: this.label(), icon: this.icon(), keys: this.keys(), unique: this.unique(), listed: this.listed(),
                hint: this.hint(), follows: this.follows(), opens: this.opens(), items: this.items(),
            };
            const config = this.config();
            if (!browser) return;
            untracked(() => {
                const before = this.back;
                // The new one first: the views open on a kind stay when a word of it changes.
                this.back = registerView({ ...kind, mount: (host, view) => this.mount(host, view) }, config);
                before?.();
            });
        });
        inject(DestroyRef).onDestroy(() => {
            this.back?.();
            this.back = null;
        });
    }

    /** Drawn in its box from the first: a frame that is put elsewhere, then moved, loads twice. */
    private mount(host: HTMLElement, view: AparteView): AparteViewMounted {
        const ref = this.template.createEmbeddedView({ $implicit: view });
        for (const node of ref.rootNodes as Node[]) host.appendChild(node);
        try {
            this.app.attachView(ref);
            ref.detectChanges();
        } catch (error) {
            // Left half drawn, it throws again at every check of the app.
            ref.destroy();
            throw error;
        }
        return {
            update: (next) => {
                ref.context.$implicit = next;
                ref.detectChanges();
            },
            destroy: () => { ref.destroy(); },
        };
    }

    /** Types `let-view` in a strict template. */
    static ngTemplateContextGuard(_dir: AparteViewUIDirective, _ctx: unknown): _ctx is { $implicit: AparteView } {
        return true;
    }
}
