import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AparteConfig } from '@aparte/core';
import { setupMarkedProvider, type MarkedProviderOptions } from '../../../marked/src/index.js';
import { setupStreamingMarkdownProvider } from '../index.js';

/** One reply, or a piece of one, that both engines draw. */
export interface Sample {
    id: string;
    md: string;
}

/** The replies of `markdown-corpus.txt`: `=== id | family`, then the Markdown. */
export function samples(): Sample[] {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), 'markdown-corpus.txt');
    const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    return text.split(/^=== /m).filter(Boolean).map((block) => {
        const end = block.indexOf('\n');
        const id = block.slice(0, end).split(' | ')[0]!;
        const md = block.slice(end + 1).replace(/\n$/, '');
        // A line ending on two spaces is a hard break, and an editor strips them from a file.
        return { id, md: id === 'r02' ? md.replace('espaces\n', 'espaces  \n') : md };
    });
}

const ours = new AparteConfig();
setupStreamingMarkdownProvider(ours);

/*
 * marked, with the three readings this plugin chooses: a single newline is a line break, HTML
 * is text (but for `<br>`), and a bare e-mail address is not a link.
 */
const theirs = new AparteConfig();
setupMarkedProvider({
    breaks: true,
    tokenizer: {
        html: () => undefined,
        tag: (src: string) => (/^<br/i.test(src) ? false : undefined),
        url: (src: string) => (/^(https?:|www\.)/i.test(src) ? false : undefined),
    },
} as MarkedProviderOptions, theirs);

/** What this plugin leaves once the reply has ended, written `size` characters at a time (0: whole). */
export function streamed(md: string, size = 0): string {
    const target = document.createElement('div');
    const renderer = ours.createStreamingMarkdownRenderer(target)!;
    const step = size || md.length || 1;
    for (let i = 0; i < md.length; i += step) renderer.write(md.slice(i, i + step));
    renderer.end();
    return ours.sanitizeHtml(target.innerHTML);
}

/** The same Markdown drawn by marked. */
export function reference(md: string): string {
    return theirs.sanitizeHtml(theirs.renderMarkdown(md));
}

const BLOCK = /^(P|DIV|UL|OL|LI|H[1-6]|BLOCKQUOTE|PRE|TABLE|THEAD|TBODY|TR|TD|TH|HR|BR)$/;

/** Nothing a reader sees stands before `node` in its parent; a task's box does not count. */
function comesFirst(node: Element): boolean {
    for (let prev = node.previousSibling; prev; prev = prev.previousSibling) {
        if (prev.nodeName !== 'INPUT' && prev.textContent!.trim() !== '' || prev.nodeType === 1 && prev.nodeName !== 'INPUT') return false;
    }
    return true;
}

/**
 * A string two renderings share when they read the same: whitespace a browser collapses,
 * `<s>` for `<del>`, the `<p>` a loose list puts first in an item, and a link's tooltip do not count.
 */
export function canonical(html: string): string {
    const template = document.createElement('template');
    template.innerHTML = html;
    const root = template.content;
    for (const strike of root.querySelectorAll('s')) {
        const del = document.createElement('del');
        del.append(...strike.childNodes);
        strike.replaceWith(del);
    }
    for (const p of root.querySelectorAll('li > p')) if (comesFirst(p)) p.replaceWith(...p.childNodes);
    for (const link of root.querySelectorAll('a[title]')) link.removeAttribute('title');
    root.normalize();
    const write = (node: Node, pre: boolean): string => {
        if (node.nodeType === 3) {
            let text = node.nodeValue!;
            if (pre) return JSON.stringify(text.replace(/\n$/, ''));
            text = text.replace(/[ \t\r\n]+/g, ' ');
            const { previousSibling: prev, nextSibling: next, parentNode: parent } = node;
            const atEdge = parent === root || BLOCK.test(parent!.nodeName);
            if (prev ? BLOCK.test(prev.nodeName) : atEdge) text = text.replace(/^ /, '');
            if (next ? BLOCK.test(next.nodeName) : atEdge) text = text.replace(/ $/, '');
            return text && JSON.stringify(text);
        }
        if (node.nodeType !== 1) return '';
        const attrs = [...(node as Element).attributes].map((a) => `${a.name}=${a.value}`).sort().join(' ');
        return `${node.nodeName.toLowerCase()}${attrs && `[${attrs}]`}(${children(node, pre || node.nodeName === 'PRE')})`;
    };
    const children = (node: Node, pre: boolean): string =>
        [...node.childNodes].map((child) => write(child, pre)).filter(Boolean).join(',');
    return children(root, false);
}
