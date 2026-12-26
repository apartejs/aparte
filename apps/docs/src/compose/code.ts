/** The lines an app writes to have the chat of `/compose/`: only what differs from the start, in each framework's own words. */
import { kitOf, type Framework } from './kits';
import { actions, colourSheet, variables, type Settings } from './settings';

export interface File { name: string; lang: string; code: string }
export { FRAMEWORKS, SPEAKS, type Framework } from './kits';

/** What the page hands over, since this file also runs in the browser (`lib/kits.ts`). Two of them change the day 2.0 is out. */
export interface Kits {
    /** The command that installs a kit, a framework each. */
    install: Record<string, string>;
    /** `@next`, or nothing. */
    tag: string;
    /** Where the example apps are read, and the files to copy with them. */
    examples: string;
}

const indent = (code: string, by = 2): string => code.replace(/^(?=.)/gm, ' '.repeat(by));
const text = (words: string): string => words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');

function sheets(s: Settings): string[] {
    const own = kitOf(s.kit)?.sheet;
    return [s.kit === 'aparte' ? '@aparte/kit/styles.css' : '@aparte/core/styles.css', ...(own ? [own] : []), ...(s.kit === 'aparte' && s.skin ? [`@aparte/kit/skins/${s.skin}.css`] : []), ...(s.kit === 'aparte' && s.palette ? [`@aparte/kit/palettes/${s.palette}.css`] : []), ...(styles(s).length ? ['./chat.css'] : [])];
}

/** What is said once to aparté, whatever the framework. */
function configure(s: Settings): string {
    const buttons = actions(s), kit = kitOf(s.kit);
    return [
        kit ? `aparteGlobalConfig.setKit(${kit.exports});` : 'setupAparteKit();',
        kit?.also?.call ?? '',
        buttons.length ? `aparteGlobalConfig.setBubbleActions({ ${buttons.map((name) => `${name}: true`).join(', ')} });` : '',
        s.fold ? 'aparteGlobalConfig.setTurnSummary(true);' : '',
        s.terminal ? "// The tool of yours that runs a command, by its name.\nsetupTerminal({ tool: 'run_command' });" : '',
        s.avatar ? "aparteGlobalConfig.setAvatarProvider({\n  render: (role, host) => { host.textContent = role === 'assistant' ? 'A' : 'Y'; },\n});" : '',
    ].filter(Boolean).join('\n');
}

const VITE = `import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { isAparteElement } from '@aparte/vue';

export default defineConfig({
  plugins: [vue({ template: { compilerOptions: { isCustomElement: isAparteElement } } })],
});`;
const MODEL = "createScenarioProvider({ scenarios: showcase })";
/** Where the app takes its kit from: the place its command wrote it to, or the file that was copied beside. */
function kitImports(s: Settings, framework: Framework): string[] {
    const kit = kitOf(s.kit);
    return kit ? [`import { ${kit.exports} } from '${kit.installed?.[framework] ?? './aparte-kit'}';`, ...(kit.also ? [kit.also.import] : [])] : ["import { setupAparteKit } from '@aparte/kit';"];
}
const terminalImports = (s: Settings, more = ''): string[] => (s.terminal ? [`import { setupTerminal${more} } from '@aparte/plugin-terminal';`] : []);
/** The imports and the set-up of React, Vue, Svelte and plain HTML. The scripted model is there to try it: yours takes its place. */
function setup(s: Settings, framework: Framework, { client = false, css = true } = {}): string {
    return [
        // The root defines the chat alone: a split written by hand needs `/all`, and React's component brings its own.
        `import { ${client ? 'AparteClient, ' : ''}aparteGlobalConfig } from '@aparte/core${s.terminal && framework !== 'React' ? '/all' : ''}';`,
        "import { createScenarioProvider } from '@aparte/provider-scenario';",
        "import { showcase } from '@aparte/provider-scenario/showcase';",
        ...terminalImports(s, framework === 'React' ? ', terminalElement' : ''),
        ...kitImports(s, framework),
        ...(css ? sheets(s).map((sheet) => `import '${sheet}';`) : []),
        '',
        `aparteGlobalConfig.registerAIProvider(${MODEL});`,
        ...(configure(s) ? [configure(s)] : []),
        ...(s.terminal && framework === 'React' ? ['', 'const Terminal = createAparteElement(terminalElement);'] : []),
    ].join('\n');
}

/** The command of a kit brings the chat and the package of the framework with it. */
function install(s: Settings, framework: Framework, { install: commands, tag }: Kits): File {
    const kit = kitOf(s.kit), command = kit?.installed ? commands[framework] : undefined;
    const ours = [...(command ? [] : ['@aparte/core', ...(framework === 'Vanilla' ? [] : [`@aparte/${framework.toLowerCase()}`]), ...(kit ? [] : ['@aparte/kit'])]), '@aparte/provider-scenario', ...(s.terminal ? ['@aparte/plugin-terminal'] : [])];
    return { name: 'Terminal', lang: 'bash', code: `${command ? `${command}\n` : ''}npm install ${[...ours.map((name) => `${name}${tag}`), ...(kit?.needs ?? [])].join(' ')}` };
}

/**
 * The skin, the palette and the light are said on the page, so the chat, its menus and its dialogs wear them together. A kit hears its
 * library's own word: shadcn's class, and the `color-scheme` that Material's theme writes on the body.
 */
function page(s: Settings): File[] {
    const own = kitOf(s.kit), by = own ? own.theme : 'data-aparte-theme';
    if (by === 'color-scheme') return [{ name: 'index.html', lang: 'html', code: `<body style="color-scheme: ${s.theme === 'system' ? 'light dark' : s.theme}">` }];
    const look = own ? '' : `${s.skin ? ` data-aparte-skin="${s.skin}"` : ''}${s.palette ? ` data-aparte-palette="${s.palette}"` : ''}`;
    // An app that says dark with a class is light without it.
    const light = by === null || s.theme === 'system' || (by === 'class' && s.theme === 'light') ? '' : ` ${by}="${s.theme}"`;
    return look || light ? [{ name: 'index.html', lang: 'html', code: `<html${look}${light}>` }] : [];
}
function styles(s: Settings): File[] {
    const lines = Object.entries(variables(s)).map(([name, value]) => `  ${name}: ${value};`);
    const code = [...(lines.length ? [`aparte-chat,\n[data-aparte-chat] {\n${lines.join('\n')}\n}`] : []), ...(colourSheet(s) ? [colourSheet(s)] : [])].join('\n\n');
    return code ? [{ name: 'chat.css', lang: 'css', code }] : [];
}

/** How a framework spells an attribute. `size` is a box to start with: what is sized by nothing grows with its messages. */
interface Write { flag(name: string): string; value(name: string, words: string): string; size: string }
/** The attributes of the chat. The box is the split's when its commands stand beside it. */
function attributes(s: Settings, write: Write, names: { layout: string; messages: string; centre: string }): string {
    return [
        s.terminal ? write.value('id', 'chat') : '',
        s.messages === 'reply' ? '' : write.value(names.messages, s.messages),
        s.composer === 'inline' ? '' : write.value(names.layout, s.composer),
        s.centre ? write.flag(names.centre) : '',
        s.attach ? write.flag('attachments') : '',
        s.placeholder ? write.value('placeholder', s.placeholder) : '',
        s.terminal ? '' : write.size,
    ].filter(Boolean).map((one) => ` ${one}`).join('');
}
const welcome = (s: Settings, className = 'class', slot = ''): string => `<div${slot} ${className}="aparte-empty aparte-empty--welcome">\n  <h2 ${className}="aparte-empty__title">${text(s.welcome)}</h2>\n</div>`;

/** The chat, and its commands in the other pane when they are asked for. `split` and `terminal` are the tags of the framework. */
const beside = (s: Settings, chat: string, { size }: Write, split = 'aparte-split', terminal = '<aparte-terminal for="chat"></aparte-terminal>'): string => (s.terminal ? `<${split} ${size}>\n${indent(chat)}\n  ${terminal}\n</${split}>` : chat);

/** The file of a kit that is copied: where it is, and what it needs besides. */
function kit(s: Settings, { examples }: Kits): File[] {
    const { copy, note } = kitOf(s.kit) ?? {};
    return copy ? [{ name: copy.file, lang: 'ts', code: `// Your components, given to the chat. ${copy.what}:\n// ${examples}/${copy.from}${note ? `\n// ${note}` : ''}` }] : [];
}

export function files(framework: Framework, s: Settings, kits: Kits): File[] {
    const plain: Write = { flag: (name) => name, value: (name, words) => `${name}="${text(words)}"`, size: 'style="height: 32rem"' };
    const jsx: Write = { ...plain, size: "style={{ height: '32rem' }}" };
    const camel = { layout: 'composerLayout', messages: 'messageLayout', centre: 'centerWhenEmpty' }, kebab = { layout: 'composer-layout', messages: 'message-layout', centre: 'center-when-empty' };
    const says = s.welcome.trim() !== '';
    if (framework === 'React') return [
        install(s, framework, kits),
        { name: 'Chat.tsx', lang: 'tsx', code: `import { AparteChat, ${s.terminal ? 'AparteSplit, createAparteElement, ' : ''}useAparteClient } from '@aparte/react';\n${setup(s, framework)}\n\nexport function Chat() {\n  useAparteClient();\n  return ${says || s.terminal
            ? `(\n${indent(beside(s, says ? `<AparteChat${attributes(s, jsx, camel)} emptyState={\n${indent(welcome(s, 'className'))}\n} />` : `<AparteChat${attributes(s, jsx, camel)} />`, jsx, 'AparteSplit', '<Terminal for="chat" />'), 4)}\n  )`
            : `<AparteChat${attributes(s, jsx, camel)} />`};\n}` },
        ...kit(s, kits), ...styles(s), ...page(s),
    ];
    if (framework === 'Vue') return [
        install(s, framework, kits),
        { name: 'Chat.vue', lang: 'vue', code: `<script lang="ts">\n${setup(s, framework)}\n</script>\n\n<script setup lang="ts">\nimport { AparteChat, useAparteClient } from '@aparte/vue';\n\nuseAparteClient();\n</script>\n\n<template>\n${indent(beside(s, says
            ? `<AparteChat${attributes(s, plain, kebab)}>\n  <template #empty-state>\n${indent(welcome(s), 4)}\n  </template>\n</AparteChat>`
            : `<AparteChat${attributes(s, plain, kebab)} />`, plain))}\n</template>` },
        // Vue is told which tags are elements when one is written by hand, as the split and the terminal are.
        ...(s.terminal ? [{ name: 'vite.config.ts', lang: 'ts', code: VITE }] : []),
        ...kit(s, kits), ...styles(s), ...page(s),
    ];
    if (framework === 'Svelte') return [
        install(s, framework, kits),
        { name: 'Chat.svelte', lang: 'svelte', code: `<script lang="ts" module>\n${indent(setup(s, framework))}\n</script>\n\n<script lang="ts">\n  import { AparteChat, createAparteClient } from '@aparte/svelte';\n\n  createAparteClient();\n</script>\n\n${beside(s, says
            ? `<AparteChat${attributes(s, plain, camel)}>\n  {#snippet emptyState()}\n${indent(welcome(s), 4)}\n  {/snippet}\n</AparteChat>`
            : `<AparteChat${attributes(s, plain, camel)} />`, plain)}` },
        ...kit(s, kits), ...styles(s), ...page(s),
    ];
    if (framework === 'Angular') {
        const once = configure(s);
        const template = beside(s, `<aparte-chat${attributes(s, plain, camel)}>${says ? `\n${indent(welcome(s, 'class', ' slot="empty-state"'))}\n` : ''}</aparte-chat>`, plain);
        return [
            install(s, framework, kits),
            { name: 'main.ts', lang: 'ts', code: `import { bootstrapApplication } from '@angular/platform-browser';\nimport { Component${s.terminal ? ', CUSTOM_ELEMENTS_SCHEMA' : ''} } from '@angular/core';\nimport { AparteChatComponent, ${s.terminal ? 'AparteSplitDirective, ' : ''}provideAparte } from '@aparte/angular';\n${once.includes('aparteGlobalConfig') ? "import { aparteGlobalConfig } from '@aparte/core';\n" : ''}import { createScenarioProvider } from '@aparte/provider-scenario';\nimport { showcase } from '@aparte/provider-scenario/showcase';\n${[...terminalImports(s), ...kitImports(s, framework)].map((line) => `${line}\n`).join('')}${once ? `\n${once}\n` : ''}\n@Component({\n  selector: 'app-root',\n  imports: [AparteChatComponent${s.terminal ? ', AparteSplitDirective' : ''}],\n${s.terminal ? '  schemas: [CUSTOM_ELEMENTS_SCHEMA],\n' : ''}  template: \`\n${indent(template, 4)}\n  \`,\n})\nclass App {}\n\nbootstrapApplication(App, {\n  providers: [\n    provideAparte({ providers: [${MODEL}] }),\n  ],\n});` },
            { name: 'styles.css', lang: 'css', code: sheets(s).map((sheet) => `@import '${sheet}';`).join('\n') },
            ...kit(s, kits), ...styles(s), ...page(s),
        ];
    }
    return [
        install(s, framework, kits),
        { name: 'chat.js', lang: 'js', code: `${setup(s, framework, { client: true })}\n\nnew AparteClient().start();` },
        { name: 'index.html', lang: 'html', code: `${page(s)[0]?.code ?? '<html>'}\n…\n${beside(s, `<aparte-chat${attributes(s, plain, { layout: 'composer-layout', messages: 'message-layout', centre: 'center-empty' })}>${says ? `\n${indent(welcome(s, 'class', ' slot="empty-state"'))}\n` : ''}</aparte-chat>`, plain)}\n<script type="module" src="/chat.js"></script>` },
        ...kit(s, kits), ...styles(s),
    ];
}
