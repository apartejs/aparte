/**
 * What opens beside the chat, a kind each (`registerView`): Changes, Browser, Files, Terminal, the
 * agent's own terminal, and a sub-agent. The element draws the tabs, the + and the empty pane, and
 * keeps the views of each conversation; a kind only fills a box.
 *
 * They all look at one project (project.ts): the agent's edit is in Changes, in Files, in what
 * `cat` prints and on the page of the browser at once.
 */
import { aparteGlobalConfig, type AparteBrowserStart, type AparteViews, type AparteViewType } from '@aparte/core';
import { botIcon, globeIcon } from '@aparte/core/icons';
import type { AparteDiff, AparteDiffComment } from '@aparte/plugin-diff';
import '@aparte/plugin-diff';
import type { AparteTerminal } from '@aparte/plugin-terminal';
import type { AparteSubagentOpenEventDetail } from '@aparte/plugin-subagents';
import { createRun, GREETING } from './commands';
import { HOME, type Project } from './project';
import { languageOf } from './repo';

/** How a review message starts: the scripted agent knows one by it (scenario.ts). */
export const REVIEW_HEADING = 'Review of your changes';

export interface ViewsOptions {
    project: Project;
    chat: HTMLElement;
    /** Send a review to the agent as the person's message; `false` when it cannot go now. */
    sendReview(text: string): boolean;
}

/** Tell the pane of every kind there is. */
export function registerViews(views: AparteViews, options: ViewsOptions): void {
    const { project, chat } = options;

    // The + says how much has changed, and the tab how many files: the kind is told again, and its view stays.
    const changes = changesKind(options);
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
    views.registerView(filesKind(views, project));
    views.registerView(terminalKind(views, project));
    views.registerView(logKind(chat));
    views.registerView(subagentKind(chat));

    // A sub-agent's line has an Open button of the plugin's (`open: 'event'`): one tab for each.
    const openSubagent = (event: Event): void => {
        const { detail } = event as CustomEvent<AparteSubagentOpenEventDetail>;
        views.open('subagent', { id: `subagent:${detail.messageId}:${detail.agentId}`, label: detail.name ?? 'Sub-agent', data: detail, by: 'person' });
    };
    chat.addEventListener('aparte-subagent-open', openSubagent);
    views.addEventListener('aparte-subagent-open', openSubagent);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const made = document.createElement(tag);
    if (className) made.className = className;
    if (text) made.textContent = text;
    return made;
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
            if (view.data?.run) void shell.execute(view.data.run);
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

function subagentKind(chat: HTMLElement): AparteViewType<AparteSubagentOpenEventDetail> {
    return {
        id: 'subagent', label: 'Sub-agent', icon: 'messageSquare', listed: false,
        mount(host, view) {
            const conversation = document.createElement('aparte-subagent-view');
            conversation.className = 'agent-workshop__agent';
            conversation.chat = chat;
            conversation.setAttribute('message-id', view.data?.messageId ?? '');
            conversation.setAttribute('agent-id', view.data?.agentId ?? '');
            host.append(conversation);
            return { update() {}, destroy: () => conversation.remove() };
        },
    };
}

// ─── Files ───────────────────────────────────────────────────────────────────

/** What Files opens on. */
const FIRST_FILE = 'src/parse.js';

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The tree, and one file: open as many as you compare. The agent's work never turns the page under the reader. */
function filesKind(views: AparteViews, project: Project): AparteViewType<{ path?: string }> {
    const { files } = project;
    return {
        id: 'files', label: 'Files', icon: 'file', keys: 'Ctrl+Shift+F',
        opens: { read_file: (call) => openFile(project, call.toolCall.input['path']) },
        mount(host, view) {
            const root = el('div', 'agent-workshop__files');
            const tree = el('nav', 'agent-workshop__tree');
            tree.setAttribute('aria-label', 'Repository files');
            const viewer = el('div', 'agent-workshop__viewer');
            const title = el('p', 'agent-workshop__path');
            const code = el('div', 'agent-workshop__code');
            code.setAttribute('role', 'region');
            code.tabIndex = 0;
            viewer.append(title, code);
            root.append(tree, viewer);
            host.append(root);

            let current = view.data?.path ?? FIRST_FILE;
            // Colouring is async: a file opened while the one before was still being coloured wins.
            let turn = 0;

            const folders = new Map<string, string[]>();
            for (const path of files.keys()) {
                const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
                folders.set(folder, [...(folders.get(folder) ?? []), path]);
            }
            for (const [folder, paths] of folders) {
                const group = el('div', 'agent-workshop__folder');
                const list = el('ul');
                if (folder) {
                    group.append(el('span', 'agent-workshop__folder-name', `${folder}/`));
                    list.setAttribute('aria-label', folder);
                }
                for (const path of paths) {
                    const button = el('button', 'aparte-btn aparte-btn--ghost aparte-btn--sm agent-workshop__file');
                    button.type = 'button';
                    button.dataset['path'] = path;
                    const mark = el('span', 'agent-workshop__changed', 'M');
                    mark.title = 'Changed on this branch';
                    button.append(el('span', 'agent-workshop__file-name', nameOf(path)), mark);
                    const item = el('li');
                    item.append(button);
                    list.append(item);
                }
                group.append(list);
                tree.append(group);
            }

            async function draw(): Promise<void> {
                const changed = new Set(project.changes().map((change) => change.path));
                for (const button of tree.querySelectorAll<HTMLElement>('[data-path]')) {
                    const path = button.dataset['path']!;
                    if (path === current) button.setAttribute('aria-current', 'true');
                    else button.removeAttribute('aria-current');
                    button.querySelector<HTMLElement>('.agent-workshop__changed')!.hidden = !changed.has(path);
                }
                title.textContent = current;
                code.setAttribute('aria-label', current);
                const mine = ++turn;
                const html = await aparteGlobalConfig.highlightCode(files.get(current) ?? '', languageOf(current));
                if (mine === turn) code.innerHTML = html;
            }

            function go(path: string): void {
                current = path;
                code.scrollTop = 0;
                void draw();
            }

            tree.addEventListener('click', (event) => {
                const path = (event.target as Element).closest<HTMLElement>('[data-path]')?.dataset['path'];
                if (!path) return;
                go(path);
                view.update({ label: nameOf(path), data: { path } });
            });
            const unwatch = project.watch((what) => { if (what === 'files') void draw(); });
            void draw();
            return {
                update(next) { if (next.data?.path && next.data.path !== current) go(next.data.path); },
                destroy: unwatch,
            };
        },
    };
}

/** A file the agent read opens on it, in a tab of its own. */
function openFile(project: Project, path: unknown): { id: string; label: string; data: { path: string } } | null {
    return typeof path === 'string' && project.files.has(path) ? { id: `file:${path}`, label: nameOf(path), data: { path } } : null;
}

// ─── Changes ─────────────────────────────────────────────────────────────────

/** `+1 −1`: the lines of every change, or nothing. */
function hintOf(project: Project): string | undefined {
    let [added, removed] = [0, 0];
    for (const { before, after } of project.changes()) {
        const [was, now] = [before.split('\n'), after.split('\n')];
        added += now.filter((line) => !was.includes(line)).length;
        removed += was.filter((line) => !now.includes(line)).length;
    }
    return added + removed > 0 ? `+${added} −${removed}` : undefined;
}

/** The diff of every edited file. A comment on a line waits there until the review is sent, all of it at once. */
function changesKind({ project, sendReview }: ViewsOptions): AparteViewType {
    return {
        id: 'changes', label: 'Changes', icon: 'edit', keys: 'Ctrl+Shift+D', unique: true,
        follows: ['write_file'],
        opens: { write_file: (call) => (call.status === 'resolved' ? {} : null) },
        mount(host) {
            const none = el('div', 'aparte-empty agent-workshop__empty');
            const icon = document.createElement('aparte-icon');
            icon.setAttribute('name', 'edit');
            none.append(icon, el('p', 'aparte-empty__title', 'No changes yet'), el('p', 'aparte-empty__text', 'What the agent edits shows here as a diff.'));
            const root = el('div', 'agent-workshop__changes');
            const bar = el('div', 'agent-workshop__review');
            const note = el('span', 'agent-workshop__review-note');
            note.setAttribute('aria-live', 'polite');
            const send = el('button', 'aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--sm', 'Send review');
            send.type = 'button';
            bar.append(note, send);
            const diff: AparteDiff = document.createElement('aparte-diff');
            diff.setAttribute('commentable', '');
            root.append(none, bar, diff);
            host.append(root);

            const comments: ReviewComment[] = [];
            const waiting = (): ReviewComment[] => comments.filter((comment) => comment.state === 'pending');
            const drawReview = (): void => {
                const count = waiting().length;
                send.disabled = count === 0;
                note.textContent = count === 0 ? 'Click a line number to comment on it.' : `${count} comment${count === 1 ? '' : 's'} to send.`;
            };
            const draw = (): void => {
                const changes = project.changes();
                none.hidden = changes.length > 0;
                bar.hidden = diff.hidden = changes.length === 0;
                diff.diff = changes;
                drawReview();
            };
            diff.addEventListener('aparte-diff-comment', (event) => {
                comments.push({ ...event.detail, id: `c${comments.length + 1}`, state: 'pending' });
                diff.comments = comments;
                drawReview();
            });
            send.addEventListener('click', () => {
                const pending = waiting();
                if (!pending.length || !sendReview(reviewMessage(pending))) return;
                for (const comment of pending) comment.state = 'sent';
                diff.comments = comments;
                drawReview();
            });
            const unwatch = project.watch((what) => { if (what === 'files') draw(); });
            draw();
            return { update() {}, destroy: unwatch };
        },
    };
}

/** A comment on the diff, with the lines it is about (the event's `code`), as the review quotes it. */
export type ReviewComment = AparteDiffComment & { code: string };

/**
 * The comments as ONE message to the agent, one line each: where it is, the first line it is
 * about, and what the reader said. The agent reads the whole review at once, as a reviewer
 * sends one.
 */
export function reviewMessage(comments: readonly ReviewComment[]): string {
    const lines = comments.map((comment) => {
        const where = comment.startLine === comment.endLine ? `line ${comment.startLine}` : `lines ${comment.startLine}–${comment.endLine}`;
        const first = comment.code.split('\n')[0]!.trim();
        const more = comment.code.includes('\n') ? ' …' : '';
        const quote = first ? `, \`${first.replace(/`/g, "'")}\`${more}` : '';
        return `- ${comment.path}, ${comment.side === 'old' ? 'removed ' : ''}${where}${quote} — ${comment.text.replace(/\s+/g, ' ')}`;
    });
    return `${REVIEW_HEADING}, ${comments.length} comment${comments.length === 1 ? '' : 's'}:\n\n${lines.join('\n')}`;
}
