/**
 * An app with a chat drawn by its own Material components. `?dialog` puts the chat in a `MatDialog`
 * of the app, `?kit=native|aparte` takes the kit away or puts aparté's own, `?dark` is the dark theme.
 */
import {
    ChangeDetectionStrategy, Component, ElementRef, InjectionToken, ViewContainerRef, afterNextRender, inject, input,
    provideZonelessChangeDetection, signal, viewChild, type TemplateRef,
} from '@angular/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { bootstrapApplication } from '@angular/platform-browser';
import { AparteChatComponent, AparteConversationListDirective, AparteUiComponent } from '@aparte/angular';
import { defineKit, type RoleView } from '@aparte/angular/kit';
import { aparteGlobalConfig, mountButton, type AparteConversationList, type AparteMessage } from '@aparte/core';
import type { RoleProps } from '@aparte/core/kit';
import { setupAparteKit } from '@aparte/kit';
import { draws, startRealChat } from '../../../../e2e/kit/realchat';
import { ButtonRole, materialProviders, materialRoles } from '@aparte/kit-material';

const query = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', query.has('dark'));

/** Something the app provides above the chat: the buttons of the kit read it, which no kit could without the wrapper. */
const WORKSPACE = new InjectionToken<string>('workspace', { factory: () => 'nowhere' });

@Component({
    selector: 'app-button',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonRole],
    template: `<span [attr.data-workspace]="workspace" style="display: contents"><aparte-mat-button [props]="counted(props())" /></span>`,
})
class WorkspaceButton implements RoleView<'button'> {
    readonly props = input.required<RoleProps<HTMLElement>['button']>();
    protected readonly workspace = inject(WORKSPACE);
    protected counted(props: RoleProps<HTMLElement>['button']): RoleProps<HTMLElement>['button'] {
        draws.count++;
        return props;
    }
}
if (query.get('kit') === 'aparte') setupAparteKit();
const own = aparteGlobalConfig.getKit() ?? null;
const material = defineKit({
    contract: 1, name: 'angular-material', providers: materialProviders, roles: { ...materialRoles, button: { component: WorkspaceButton } },
});
const kit = query.has('kit') ? (query.get('kit') === 'aparte' ? own : null) : material;

/** The chat and its list, written with the wrapper's components: what an app writes. */
@Component({
    selector: 'app-chat',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AparteChatComponent, AparteConversationListDirective, AparteUiComponent],
    template: `
      <div class="chat-page" [style.height]="height()">
        <div class="chat-side"><aparte-conversation-list #list></aparte-conversation-list></div>
        <aparte-chat #chat [(messages)]="messages" style="min-width: 0; height: 100%">
          <aparte-ui slot="toolbar" name="aparte-model-selector" [props]="picker" />
        </aparte-chat>
      </div>`,
})
class Chat {
    readonly height = input.required<string>();
    protected readonly messages = signal<AparteMessage[]>([]);
    protected readonly picker = { 'auto-select': true, searchable: true };
    private readonly list = viewChild.required<string, ElementRef<AparteConversationList>>('list', { read: ElementRef });
    private readonly chat = viewChild.required<string, ElementRef<HTMLElement>>('chat', { read: ElementRef });

    constructor() {
        const page = inject(Page);
        afterNextRender(() => {
            const real = startRealChat(kit, {
                drawn: { list: this.list().nativeElement, chat: this.chat().nativeElement, setMessages: (m) => this.messages.set(m) },
            });
            real.navigate = (every) => page.navigate(real.chat, every);
        });
    }
}

/** Four hundred milliseconds of work: a page of the app that is slow to come. */
@Component({ selector: 'app-heavy', changeDetection: ChangeDetectionStrategy.OnPush, template: '' })
class Heavy {
    constructor() {
        const until = performance.now() + 400;
        while (performance.now() < until) { /* a page */ }
    }
}

@Component({
    selector: 'app-root',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [Chat, Heavy, MatDialogModule],
    providers: [{ provide: WORKSPACE, useValue: 'acme' }],
    template: `
      @for (n of heavy(); track n) { <app-heavy [attr.data-page]="n" /> }
      <ng-template #inside>
        <h2 mat-dialog-title>The app's window</h2>
        <mat-dialog-content style="max-height: none"><app-chat height="540px" /></mat-dialog-content>
      </ng-template>
      @if (!dialog) { <app-chat height="100dvh" /> }`,
})
class Page {
    protected readonly dialog = query.has('dialog');
    protected readonly heavy = signal<number[]>([]);
    private readonly inside = viewChild.required<TemplateRef<unknown>>('inside');

    constructor() {
        const [windows, viewContainerRef] = [inject(MatDialog), inject(ViewContainerRef)];
        const { dataset } = document.documentElement;
        dataset['appDialog'] = this.dialog ? 'true' : 'none';
        afterNextRender(() => {
            if (!this.dialog) return;
            windows.open(this.inside(), { viewContainerRef, width: '900px', maxWidth: '95vw' }).afterClosed().subscribe(() => { dataset['appDialog'] = 'false'; });
        });
    }

    async navigate(chat: HTMLElement, every: number): Promise<number> {
        const box = chat.appendChild(document.createElement('div'));
        let n = 0;
        const ask = () => ({ label: `Count ${n}`, onAct() {} });
        const handle = mountButton(box, ask(), { owner: box });
        await new Promise((r) => { setTimeout(r, 100); });
        const next = this.heavy().length + 1;
        const since = performance.now();
        const timer = every ? setInterval(() => { n++; handle.update(ask()); }, every) : 0;
        this.heavy.update((pages) => [...pages, next]);
        while (!document.querySelector(`[data-page="${next}"]`) && performance.now() - since < 15_000) await new Promise((r) => { setTimeout(r, 5); });
        clearInterval(timer);
        const took = performance.now() - since;
        handle.destroy();
        box.remove();
        return took;
    }
}

export async function run(): Promise<void> {
    // aparté's own look is a sheet of its own (`aparte-look`, in angular.json): only `?kit=aparte` wears it.
    if (query.get('kit') === 'aparte') document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/aparte-look.css' }));
    document.body.append(document.createElement('app-root'));
    await bootstrapApplication(Page, { providers: [provideZonelessChangeDetection()] });
}
