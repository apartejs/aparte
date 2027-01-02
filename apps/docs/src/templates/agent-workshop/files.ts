/**
 * Files: the tree of the repository, and one file. Open as many as you compare. What the agent does
 * shows in the tree at once, and never turns the page under the reader.
 */
import { aparteGlobalConfig, type AparteViewType } from '@aparte/core';
import { el } from './dom';
import type { Project } from './project';
import { languageOf } from './repo';

/** What Files opens on. */
const FIRST_FILE = 'src/parse.js';

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export function filesKind(project: Project): AparteViewType<{ path?: string }> {
    const { files } = project;
    return {
        id: 'files', label: 'Files', icon: 'file', keys: 'Ctrl+Shift+F',
        // A file the agent read opens on it, in a tab of its own.
        opens: {
            read_file: (call) => {
                const path = call.toolCall.input['path'];
                return typeof path === 'string' && files.has(path) ? { id: `file:${path}`, label: nameOf(path), data: { path } } : null;
            },
        },
        mount(host, view) {
            const root = el('div', 'agent-workshop__files');
            const viewer = el('div', 'agent-workshop__viewer');
            const title = el('p', 'agent-workshop__path');
            const code = el('div', 'agent-workshop__code');
            code.setAttribute('role', 'region');
            code.tabIndex = 0;
            viewer.append(title, code);

            let current = view.data?.path ?? FIRST_FILE;
            const tree = createTree([...files.keys()], (path) => {
                go(path);
                view.update({ label: nameOf(path), data: { path } });
            });
            root.append(tree.element, viewer);
            host.append(root);

            /** The text on screen: another file's change leaves it alone. */
            let shown: string | null = null;
            // Colouring is async: a file opened while the one before was still being coloured wins.
            let turn = 0;
            async function draw(): Promise<void> {
                const changed = new Set(project.changes().map((change) => change.path));
                tree.mark(current, (path) => (project.proposal?.path === path ? 'P' : changed.has(path) ? 'M' : ''));
                const text = files.get(current) ?? '';
                const key = `${current}\n${text}`;
                if (key === shown) return;
                shown = key;
                title.textContent = current;
                code.setAttribute('aria-label', `The text of ${current}`);
                const mine = ++turn;
                const html = await aparteGlobalConfig.highlightCode(text, languageOf(current));
                if (mine !== turn) return;
                // Where the reader was: the text is another one, and the place is the same.
                const { scrollTop, scrollLeft } = code;
                code.innerHTML = html;
                code.scrollTo(scrollLeft, scrollTop);
            }
            function go(path: string): void {
                if (path !== current) code.scrollTo(0, 0);
                current = path;
                void draw();
            }

            const unwatch = project.watch((what) => { if (what === 'files') void draw(); });
            void draw();
            return {
                update(next) { if (next.data?.path && next.data.path !== current) go(next.data.path); },
                destroy: unwatch,
                focus: () => tree.focus(),
            };
        },
    };
}

/** What a letter at the end of a line says: to everybody, and to a screen reader. */
const MARKS = { M: 'changed on this branch', P: 'a change waits for your yes' } as const;

interface Tree {
    element: HTMLElement;
    /** Say which file is open, and the letter each one carries. */
    mark(current: string, of: (path: string) => keyof typeof MARKS | ''): void;
    focus(): void;
}

/**
 * The tree, as the keyboard expects one: one tab stop, the arrows along it, right and left to unfold
 * and fold a folder, a letter to go to the next name that starts with it.
 */
function createTree(paths: readonly string[], open: (path: string) => void): Tree {
    const tree = el('ul', 'agent-workshop__tree');
    tree.setAttribute('role', 'tree');
    tree.setAttribute('aria-label', 'Repository files');

    const item = (name: string, level: number): HTMLElement => {
        const node = el('li');
        node.setAttribute('role', 'treeitem');
        node.setAttribute('aria-level', String(level));
        node.tabIndex = -1;
        const row = el('span', 'agent-workshop__row');
        row.append(el('span', 'agent-workshop__file-name', name));
        node.append(row);
        return node;
    };
    const folders = new Map<string, HTMLElement>();
    for (const path of paths) {
        const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        let list: HTMLElement = tree;
        if (folder) {
            let group = folders.get(folder);
            if (!group) {
                const parent = item(folder, 1);
                parent.setAttribute('aria-expanded', 'true');
                group = el('ul');
                group.setAttribute('role', 'group');
                parent.append(group);
                tree.append(parent);
                folders.set(folder, group);
            }
            list = group;
        }
        const file = item(nameOf(path), folder ? 2 : 1);
        file.dataset['path'] = path;
        file.firstElementChild!.append(el('span', 'agent-workshop__letter'), el('span', 'aparte-sr-only'));
        list.append(file);
    }

    const all = (): HTMLElement[] => [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter((node) => !node.parentElement!.closest('[aria-expanded="false"]'));
    const stop = (to: HTMLElement, focus = true): void => {
        for (const node of tree.querySelectorAll<HTMLElement>('[role="treeitem"]')) node.tabIndex = node === to ? 0 : -1;
        if (focus) to.focus();
    };
    const fold = (node: HTMLElement, unfolded: boolean): void => { node.setAttribute('aria-expanded', String(unfolded)); };
    const act = (node: HTMLElement): void => {
        if (node.dataset['path']) open(node.dataset['path']);
        else fold(node, node.getAttribute('aria-expanded') === 'false');
    };

    tree.addEventListener('click', (event) => {
        const node = (event.target as Element).closest<HTMLElement>('[role="treeitem"]');
        if (!node) return;
        stop(node);
        act(node);
    });
    tree.addEventListener('keydown', (event) => {
        const node = (event.target as Element).closest<HTMLElement>('[role="treeitem"]');
        if (!node || event.ctrlKey || event.metaKey || event.altKey) return;
        const nodes = all();
        const at = nodes.indexOf(node);
        const folded = node.getAttribute('aria-expanded');
        const starts = (name: string): boolean => name.toLowerCase().startsWith(event.key.toLowerCase());
        let to: HTMLElement | null | undefined;
        switch (event.key) {
            case 'ArrowDown': to = nodes[at + 1]; break;
            case 'ArrowUp': to = nodes[at - 1]; break;
            case 'Home': to = nodes[0]; break;
            case 'End': to = nodes.at(-1); break;
            case 'ArrowRight':
                if (folded === 'false') fold(node, true);
                else if (folded === 'true') to = nodes[at + 1];
                break;
            case 'ArrowLeft':
                if (folded === 'true') fold(node, false);
                else to = node.parentElement!.closest<HTMLElement>('[role="treeitem"]');
                break;
            case 'Enter':
            case ' ': act(node); break;
            default:
                if (event.key.length !== 1) return;
                to = [...nodes.slice(at + 1), ...nodes.slice(0, at)].find((one) => starts(one.querySelector('.agent-workshop__file-name')!.textContent!));
        }
        event.preventDefault();
        if (to) stop(to);
    });

    return {
        element: tree,
        mark(current, of) {
            for (const node of tree.querySelectorAll<HTMLElement>('[data-path]')) {
                const path = node.dataset['path']!;
                node.setAttribute('aria-selected', String(path === current));
                // Where a Tab key arrives: the file that is open, until somebody moves along the tree.
                if (path === current && !tree.contains(document.activeElement)) stop(node, false);
                const letter = of(path);
                const [shown, said] = node.querySelectorAll<HTMLElement>('.agent-workshop__letter, .aparte-sr-only');
                shown!.textContent = letter;
                shown!.title = letter ? MARKS[letter] : '';
                shown!.setAttribute('aria-hidden', 'true');
                said!.textContent = letter ? `, ${MARKS[letter]}` : '';
            }
        },
        focus: () => tree.querySelector<HTMLElement>('[tabindex="0"]')?.focus(),
    };
}
