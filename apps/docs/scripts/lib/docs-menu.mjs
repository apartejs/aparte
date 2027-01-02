/**
 * The menu of the Docs, whole: what a reader came to do, some twenty links, and everything else folded under "Go further".
 *
 * Written here rather than gathered from the pages: which page is one of them is a choice made for the whole
 * list, and each has a name short enough to scan. A page of the Docs that is in no group stops the build, and so does a
 * link here with no page.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = resolve(here, '../../src/content/docs');
/** The folders whose pages are the Docs. */
const FOLDERS = ['guides', 'frameworks', 'providers', 'other-plugins'];

const guide = (slug) => `/guides/${slug}/`;

export const DOCS_MENU = [
    { label: 'Start', items: [
        ['What do you want to do?', '/guides/'],
        ['Your first chat', guide('getting-started')],
        ['Connect your model', '/providers/'],
    ] },
    { label: 'Make it yours', items: [
        ['Compose your chat', '/compose/'],
        ['Skins', guide('skins')],
        ['Your colours', guide('theming')],
        ['Your components', guide('kits')],
    ] },
    { label: 'Conversations', items: [
        ['Save them', guide('conversation-persistence')],
        ['Edit, retry, compare', guide('conversations-branching')],
        ['Files', guide('attachments')],
    ] },
    { label: 'Agents', items: [
        ['Build an agent', guide('build-an-agent')],
        ['Tools and approval', guide('tools')],
        ['Ask the person', guide('elicitation')],
        ['Sub-agents', guide('sub-agents')],
        ['On your server', guide('server-loop')],
    ] },
    { label: 'More than text', items: [
        ['Cards', guide('cards')],
        ['Charts', guide('charts')],
        ['Sources', guide('citations')],
        ['Your own plugin', guide('your-own-plugin')],
    ] },
    { label: 'Go further', collapsed: true, items: [
        { label: 'About aparté', items: [
            ['What aparté is', guide('introduction')],
            ['How it fits', guide('how-it-fits')],
        ] },
        { label: 'Frameworks', items: [
            ['Overview', '/frameworks/'],
            ['React', '/frameworks/react/'],
            ['Vue', '/frameworks/vue/'],
            ['Svelte', '/frameworks/svelte/'],
            ['Angular', '/frameworks/angular/'],
            ['React Native (experimental)', '/frameworks/react-native/'],
            ['Laravel', '/frameworks/laravel/'],
            ['Elements, typed', '/frameworks/elements/'],
        ] },
        { label: 'Kits', items: [
            ['With shadcn/ui', guide('kit-shadcn')],
            ['With Angular Material', guide('kit-material')],
            ['Your own kit', guide('your-own-kit')],
        ] },
        { label: 'The message and its box', items: [
            ['Overview', guide('customization')],
            ['Render hooks', guide('customization/render-hooks')],
            ['The message', guide('customization/bubble')],
            ['Buttons', guide('customization/actions')],
            ['The composer toolbar', guide('customization/composer-toolbar')],
            ['Commands and mentions', guide('commands-and-mentions')],
            ['Icons and avatars', guide('customization/icons-and-avatars')],
            ['Layouts', guide('layout')],
            ['Translation', guide('localization')],
            ['Accessibility', guide('accessibility')],
        ] },
        { label: 'What a reply shows', items: [
            ['Markdown and code', guide('markdown')],
            ['Maths', guide('math')],
            ['Diagrams', guide('diagrams')],
            ['Blocks in a text answer', guide('blocks')],
            ['Your own content', guide('customization/segments')],
            ['Durations', guide('customization/segment-timing')],
            ['A2UI', guide('a2ui')],
        ] },
        { label: 'How a tool shows', items: [
            ['Showing tool calls', guide('tool-display')],
            ['Your components in tool calls', guide('tool-ui')],
            ['Activity', guide('activity')],
        ] },
        { label: 'Models and agents', items: [
            ['Key on your server', guide('backend-transport')],
            ['OpenAI-compatible', '/providers/ai/openai-compat/'],
            ['Vercel AI SDK', '/providers/ai/ai-sdk/'],
            ['Local models', guide('local-models')],
            ['In the browser', '/providers/ai/transformers/'],
            ['Scripted (scenario)', '/providers/ai/scenario/'],
            ['AG-UI agents', '/providers/agent/ag-ui/'],
            ['TanStack AI', '/providers/agent/tanstack-ai/'],
            ['n8n', '/providers/agent/n8n/'],
        ] },
        { label: 'Larger chats', items: [
            ['Long conversations', guide('long-conversations')],
            ['Conversation titles', guide('titles')],
            ['Several live chats', guide('several-live-chats')],
            ['Humans in the conversation', guide('humans-in-the-conversation')],
        ] },
        { label: 'Without our parts', items: [
            ['A chat as an object', guide('chat-session')],
            ['Your own loop', guide('bring-your-own-loop')],
            ['The agent engine', guide('engine')],
        ] },
        { label: 'Plugins elsewhere', items: [
            ['Overview', '/other-plugins/'],
            ['n8n chat widget', '/other-plugins/n8n-chat/'],
        ] },
    ] },
    { label: 'Help', items: [
        ['Something is wrong', guide('troubleshooting')],
        ['Security', guide('security')],
        ['Upgrading', guide('upgrading')],
    ] },
    { label: 'More help', collapsed: true, items: [
        ['Testing your chat', guide('testing')],
        ['Docs for AI agents', guide('docs-for-agents')],
        ['From chatscope', guide('migrate-from-chatscope')],
    ] },
];

/** Every link of a list, whatever holds it. */
export const linksOf = (items) => items.flatMap((item) => (Array.isArray(item) ? [item[1]] : linksOf(item.items)));

function routes(dir, base) {
    return readdirSync(join(DOCS_DIR, dir)).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(join(DOCS_DIR, path)).isDirectory()) return routes(path, `${base}${name}/`);
        if (!/\.mdx?$/.test(name)) return [];
        const slug = name.replace(/\.mdx?$/, '');
        return [slug === 'index' ? base : `${base}${slug}/`];
    });
}

/** The groups as Starlight's `sidebar` takes them, once every page is found in them. */
export function docsSidebar(menu = DOCS_MENU) {
    const listed = linksOf(menu), pages = FOLDERS.flatMap((folder) => (existsSync(join(DOCS_DIR, folder)) ? routes(folder, `/${folder}/`) : []));
    const missing = pages.filter((route) => !listed.includes(route)), empty = listed.filter((route) => FOLDERS.includes(route.split('/')[1]) && !pages.includes(route));
    const twice = listed.filter((route, i) => listed.indexOf(route) !== i);
    if (missing.length || empty.length || twice.length) {
        throw new Error(`apps/docs/scripts/lib/docs-menu.mjs: ${[
            missing.length && `not in the menu: ${missing.join(', ')}`,
            empty.length && `no such page: ${empty.join(', ')}`,
            twice.length && `listed twice: ${twice.join(', ')}`,
        ].filter(Boolean).join('; ')}`);
    }
    const entry = (item) => (Array.isArray(item) ? { label: item[0], link: item[1] } : { label: item.label, collapsed: true, items: item.items.map(entry) });
    return menu.map(({ label, collapsed = false, items }) => ({ label, collapsed, items: items.map(entry) }));
}
