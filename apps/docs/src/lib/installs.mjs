/**
 * The commands the docs give, in the archive of a past major: `npm install @aparte/core` there
 * would install the current major, which is not what the page describes.
 *
 * Pure functions, apart from the last two, which know what this build is.
 */
import { resolve } from 'node:path';
import { publishable } from '../../../../scripts/publishable.mjs';
import { THIS_BUILD } from './site.mjs';

/** A package manager that installs or runs a package, to the end of its command: a `\` carries it over the line. */
const COMMAND = /\b(?:(?:npm|pnpm|yarn|bun) (?:install|i|add|dlx|create)|npx|bunx)\b(?:\\\r?\n|[^\n])*/g;
/** A package named without a version. */
const BARE = /(@aparte\/[\w-]+)(?=[\s"'`,]|$)/g;

/** @typedef {{ name: string, version: string }} Package a package of this repository, as its manifest says */

/** `npm install @aparte/core` → `npm install @aparte/core@1`, for each of `packages`, at its own major. */
export function pinInstalls(code, packages) {
    const majors = new Map(packages.map(({ name, version }) => [name, version.split('.')[0]]));
    return code.replace(COMMAND, (command) => command.replace(BARE, (name) => (majors.has(name) ? `${name}@${majors.get(name)}` : name)));
}

/** The commands of a text that name one of `packages`, with a version or without. */
export function installCommands(text, packages) {
    const names = new Set(packages.map(({ name }) => name));
    return (text.match(COMMAND) ?? []).filter((command) => (command.match(/@aparte\/[\w-]+/g) ?? []).some((name) => names.has(name)));
}

/** Those that name one without a version. */
export function unpinnedInstalls(text, packages) {
    const names = new Set(packages.map(({ name }) => name));
    return installCommands(text, packages).filter((command) => (command.match(BARE) ?? []).some((name) => names.has(name)));
}

/** What a built page reads as. Only a tag that sits inside a line joins what it separates; any other ends the line. */
export function textOf(html) {
    return html
        .replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, '')
        .replace(/<\/?(?:a|abbr|b|code|em|i|kbd|mark|small|strong|sub|sup)\b[^>]*>|<\/?span(?: style="[^"]*"| class="line")?>/g, '')
        .replace(/<[^>]*>/g, '\n')
        .replace(/&quot;|&#34;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** A rehype plugin: the same for a command written inside a sentence, in `inline code`. */
export const rehypeInstalls = (packages) => () => (tree) => {
    const walk = (node) => {
        for (const child of node.children ?? []) {
            if (child.tagName === 'code') for (const text of child.children) {
                if (text.type === 'text') text.value = pinInstalls(text.value, packages);
            }
            walk(child);
        }
    };
    walk(tree);
};

const ARCHIVE = THIS_BUILD.channel === 'archive';
/** Read from the repository's root, and only by a build that needs them. */
const published = ARCHIVE ? publishable(resolve('../..')) : [];

/** A command as this build's reader should copy it. */
export const installs = (code) => (ARCHIVE ? pinInstalls(code, published) : code);
/** What the Markdown pipeline adds for it. */
export const installPlugins = ARCHIVE ? [rehypeInstalls(published)] : [];
