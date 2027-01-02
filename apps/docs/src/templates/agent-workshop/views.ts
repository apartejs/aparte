/**
 * What opens beside the chat, a kind each (`registerView`): Changes, Browser, Files, Terminal, the
 * agent's own browser and terminal, and what the conversation holds (conversation.ts). The element draws the tabs, the + and the empty pane, and
 * keeps the views of each conversation; a kind only fills a box.
 *
 * Files and Changes have a file each (files.ts, changes.ts). They all look at one project (project.ts): the agent's edit is in Changes, in Files, in what
 * `cat` prints and on the page of the browser at once.
 */
import type { AparteBrowserStart, AparteViews, AparteViewType } from '@aparte/core';
import { botIcon, globeIcon } from '@aparte/core/icons';
import type { AparteTerminal } from '@aparte/plugin-terminal';
import { changesKind, hintOf } from './changes';
import { createRun, GREETING } from './commands';
import { registerConversationViews } from './conversation';
import { filesKind } from './files';
import type { Hand } from './hand';
import { HOME, type Project } from './project';

export interface ViewsOptions {
    project: Project;
    hand: Hand;
    chat: HTMLElement;
    /** Send a review to the agent as the person's message; `false` when it cannot go now. */
    sendReview(text: string): boolean;
}

/** Tell the pane of every kind there is. */
export function registerViews(views: AparteViews, options: ViewsOptions): void {
    const { project, hand, chat } = options;

    // The + says how much has changed, and the tab how many files: the kind is told again, and its view stays.
    const changes = changesKind(project, options.sendReview);
    const count = (): void => { views.update('changes', { badge: String(project.changes().length || '') || null }); };
    const tellChanges = (): void => {
        views.registerView({ ...changes, hint: hintOf(project) });
        count();
    };
    // Opened after the edit, or in another conversation: it says it there too.
    views.addEventListener('aparte-views-change', count);
    project.watch((what) => { if (what === 'files') tellChanges(); });

    // In the order the + lists them.
    tellChanges();
    views.registerView(browserKind(views, project));
    views.registerView(filesKind(project));
    views.registerView(terminalKind(views, project));
    views.registerView(agentBrowserKind(hand));
    views.registerView(logKind(chat));
    registerConversationViews(views, chat);
}

// ─── Browser ─────────────────────────────────────────────────────────────────

/** Show an address in a browser: the one that has it already, else a new one. */
function openPage(views: AparteViews, url: string): void {
    const there = views.state.open.find((view) => view.type === 'browser' && (view.data as { url?: string } | undefined)?.url === url);
    if (there) views.show(there.id);
    else views.open('browser', { data: { url }, by: 'person' });
}

function browserKind(views: AparteViews, project: Project): AparteViewType<{ url?: string }> {
    return {
        id: 'browser', label: 'Browser', icon: globeIcon, keys: 'Ctrl+Shift+B',
        mount(host, view) {
            const browser = document.createElement('aparte-browser');
            let url = view.data?.url;
            // An empty browser starts where the work is: the page, if it runs, or what runs it.
            const starts = (): AparteBrowserStart[] => {
                const running = [...project.ports];
                if (running.length > 0) return running.map((port) => ({ label: `localhost:${port}`, description: 'Open the page', icon: globeIcon, act: () => { browser.url = `localhost:${port}`; } }));
                return [{ label: 'pnpm dev', description: 'Start the page and open it here', icon: 'terminal', act: launch }];
            };
            const launch = (): void => {
                const before = new Set(project.ports);
                const done = project.watch(() => {
                    const port = [...project.ports].find((one) => !before.has(one));
                    if (port === undefined) return;
                    done();
                    browser.url = `localhost:${port}`;
                });
                // In a terminal of its own, behind this view: it is there to be stopped.
                views.open('terminal', { data: { run: 'pnpm dev' }, by: 'agent' });
            };
            browser.resolve = (asked) => project.page(asked);
            browser.starts = starts();
            browser.addEventListener('aparte-browser-navigate', (event) => {
                url = event.detail.url;
                view.update({ label: event.detail.title ?? new URL(url).host, data: { url } });
            });
            const unwatch = project.watch(() => {
                browser.starts = starts();
                browser.reload();
            });
            host.append(browser);
            if (url) browser.url = url;
            return {
                update(next) {
                    if (next.data?.url && next.data.url !== url) browser.url = next.data.url;
                },
                destroy: unwatch,
                focus: () => { if (!url) browser.focus(); },
            };
        },
    };
}

/** The agent's own browser, to watch: its tab joins the row when it tries the page, and the person's are left alone. */
function agentBrowserKind(hand: Hand): AparteViewType {
    return {
        id: 'agent-browser', label: 'Agent’s browser', icon: botIcon, unique: true, listed: false,
        follows: ['try_page'],
        opens: { try_page: () => ({}) },
        mount(host) {
            const browser = document.createElement('aparte-browser');
            host.append(browser);
            const leave = hand.show(browser);
            return { update() {}, destroy: () => { leave(); browser.remove(); } };
        },
    };
}

// ─── Terminal ────────────────────────────────────────────────────────────────

function terminalKind(views: AparteViews, project: Project): AparteViewType<{ run?: string }> {
    return {
        id: 'terminal', label: 'Terminal', icon: 'terminal', keys: 'Ctrl+`',
        mount(host, view) {
            const shell = document.createElement('aparte-shell');
            shell.cwd = HOME;
            shell.run = createRun(project);
            shell.write(GREETING);
            // The address `pnpm dev` prints opens beside the chat; any other, in a tab of the person's browser.
            shell.addEventListener('aparte-shell-link', (event) => {
                if (new URL(event.detail.url).hostname !== 'localhost') return;
                event.preventDefault();
                openPage(views, event.detail.url);
            });
            host.append(shell);
            // Once: kept with the tab, it would run again the day the tab is given back.
            if (view.data?.run) {
                void shell.execute(view.data.run);
                view.update({ data: {} });
            }
            return { update() {}, destroy: () => shell.remove(), focus: () => shell.focus() };
        },
    };
}

/**
 * The agent's own terminal, to watch: what it runs shows under its line in the chat, and goes neither
 * here nor in the person's terminals by itself. The button of that line opens it.
 */
function logKind(chat: HTMLElement): AparteViewType<{ call?: string }> {
    return {
        id: 'log', label: 'Agent’s terminal', icon: botIcon, unique: true, listed: false,
        // One that waits for a yes, or was refused, wrote nothing to go to.
        opens: { run_command: (call) => (call.status === 'awaiting-approval' || call.status === 'rejected' ? null : { data: { call: call.toolCall.id } }) },
        mount(host, view) {
            const log: AparteTerminal = document.createElement('aparte-terminal');
            log.chat = chat;
            host.append(log);
            let call = view.data?.call;
            const go = (): void => { if (call) log.reveal(call); };
            go();
            return {
                update(next) {
                    if (next.data?.call === call && next.shown) return;
                    call = next.data?.call;
                    if (next.shown) go();
                },
                destroy: () => log.remove(),
            };
        },
    };
}
