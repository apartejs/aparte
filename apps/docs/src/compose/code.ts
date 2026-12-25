/** The lines an app writes to have the chat of `/compose/`: only what differs from the start, in each framework's own words. */
import { actions, colourSheet, variables, type Settings } from './settings';

export interface File { name: string; lang: string; code: string }
export const FRAMEWORKS = ['Vanilla', 'React', 'Vue', 'Svelte', 'Angular'] as const;
export type Framework = (typeof FRAMEWORKS)[number];
/** The framework a kit is written in: one that wears components of React is no use to an app in Vue. */
export const SPEAKS: Record<Settings['kit'], readonly Framework[]> = { aparte: FRAMEWORKS, shadcn: ['React'], material: ['Angular'] };

const indent = (code: string, by = 2): string => code.replace(/^(?=.)/gm, ' '.repeat(by));
const text = (words: string): string => words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');

const LOOK = { aparte: '@aparte/kit/styles.css', shadcn: '@aparte/core/styles.css', material: '@aparte/core/styles.css' } as const;
const KIT = { shadcn: 'aparteKit', material: 'materialKit' } as const;

function sheets(s: Settings): string[] {
    return [LOOK[s.kit], ...(s.kit === 'aparte' && s.skin ? [`@aparte/kit/skins/${s.skin}.css`] : []), ...(s.kit === 'aparte' && s.palette ? [`@aparte/kit/palettes/${s.palette}.css`] : []), ...(styles(s).length ? ['./chat.css'] : [])];
}

/** What is said once to aparté, whatever the framework. */
function configure(s: Settings): string {
    const buttons = actions(s);
    return [
        s.kit === 'aparte' ? '' : `aparteGlobalConfig.setKit(${KIT[s.kit]});`,
        buttons.length ? `aparteGlobalConfig.setBubbleActions({ ${buttons.map((name) => `${name}: true`).join(', ')} });` : '',
        s.fold ? 'aparteGlobalConfig.setTurnSummary(true);' : '',
        s.avatar ? "aparteGlobalConfig.setAvatarProvider({\n  render: (role, host) => { host.textContent = role === 'assistant' ? 'A' : 'Y'; },\n});" : '',
    ].filter(Boolean).join('\n');
}

const MODEL = "createScenarioProvider({ scenarios: showcase })";
/** The imports and the set-up of React, Vue, Svelte and plain HTML. The scripted model is there to try it: yours takes its place. */
function setup(s: Settings, { client = false, css = true } = {}): string {
    return [
        `import { ${client ? 'AparteClient, ' : ''}aparteGlobalConfig } from '@aparte/core';`,
        "import { createScenarioProvider } from '@aparte/provider-scenario';",
        "import { showcase } from '@aparte/provider-scenario/showcase';",
        ...(s.kit === 'aparte' ? [] : [`import { ${KIT[s.kit]} } from './aparte-kit';`]),
        ...(css ? sheets(s).map((sheet) => `import '${sheet}';`) : []),
        '',
        `aparteGlobalConfig.registerAIProvider(${MODEL});`,
        ...(configure(s) ? [configure(s)] : []),
    ].join('\n');
}

const install = (s: Settings, wrapper: string): File => ({ name: 'Terminal', lang: 'bash', code: `npm install @aparte/core${wrapper}${s.kit === 'aparte' ? ' @aparte/kit' : ''} @aparte/provider-scenario` });

/** The skin, the palette and the light are said on the page, so the chat, its menus and its dialogs wear them together. */
function page(s: Settings): File[] {
    const named = [...(s.kit === 'aparte' && s.skin ? [`data-aparte-skin="${s.skin}"`] : []), ...(s.kit === 'aparte' && s.palette ? [`data-aparte-palette="${s.palette}"`] : []), ...(s.theme === 'system' ? [] : [`data-aparte-theme="${s.theme}"`])];
    return named.length ? [{ name: 'index.html', lang: 'html', code: `<html ${named.join(' ')}>` }] : [];
}
function styles(s: Settings): File[] {
    const lines = Object.entries(variables(s)).map(([name, value]) => `  ${name}: ${value};`);
    const code = [...(lines.length ? [`aparte-chat,\n[data-aparte-chat] {\n${lines.join('\n')}\n}`] : []), ...(colourSheet(s) ? [colourSheet(s)] : [])].join('\n\n');
    return code ? [{ name: 'chat.css', lang: 'css', code }] : [];
}

/** The attributes of the chat; `write` spells one in the framework. */
function attributes(s: Settings, write: { flag(name: string): string; value(name: string, words: string): string }, names: { layout: string; centre: string }): string {
    return [
        s.composer === 'stacked' ? write.value(names.layout, 'stacked') : '',
        s.centre ? write.flag(names.centre) : '',
        s.attach ? write.flag('attachments') : '',
        s.placeholder ? write.value('placeholder', s.placeholder) : '',
    ].filter(Boolean).map((one) => ` ${one}`).join('');
}
const welcome = (s: Settings, className = 'class', slot = ''): string => `<div${slot} ${className}="aparte-empty aparte-empty--welcome">\n  <h2 ${className}="aparte-empty__title">${text(s.welcome)}</h2>\n</div>`;

/** The kits are files to copy until they can be installed. `source` is the repository at the branch these pages are written for. */
function kit(s: Settings, source: string): File[] {
    if (s.kit === 'aparte') return [];
    const [name, path, copy] = s.kit === 'shadcn' ? ['aparte-kit.tsx', 'apps/examples/kit-shadcn/src/components', 'Copy aparte-kit.tsx and aparte-kit.css from'] : ['aparte-kit.ts', 'apps/examples/kit-material/src/kit', 'Copy the folder'];
    return [{ name: name!, lang: 'ts', code: `// Your components, given to the chat. ${copy}:\n// ${source}/${path}` }];
}

export function files(framework: Framework, s: Settings, source: string): File[] {
    const plain = { flag: (name: string) => name, value: (name: string, words: string) => `${name}="${text(words)}"` };
    const camel = { layout: 'composerLayout', centre: 'centerWhenEmpty' }, kebab = { layout: 'composer-layout', centre: 'center-when-empty' };
    const says = s.welcome.trim() !== '';
    if (framework === 'React') return [
        install(s, ' @aparte/react'),
        { name: 'Chat.tsx', lang: 'tsx', code: `import { AparteChat, useAparteClient } from '@aparte/react';\n${setup(s)}\n\nexport function Chat() {\n  useAparteClient();\n  return ${says
            ? `(\n    <AparteChat${attributes(s, plain, camel)} emptyState={\n${indent(welcome(s, 'className'), 6)}\n    } />\n  )`
            : `<AparteChat${attributes(s, plain, camel)} />`};\n}` },
        ...kit(s, source), ...styles(s), ...page(s),
    ];
    if (framework === 'Vue') return [
        install(s, ' @aparte/vue'),
        { name: 'Chat.vue', lang: 'vue', code: `<script lang="ts">\n${setup(s)}\n</script>\n\n<script setup lang="ts">\nimport { AparteChat, useAparteClient } from '@aparte/vue';\n\nuseAparteClient();\n</script>\n\n<template>\n${says
            ? `  <AparteChat${attributes(s, plain, kebab)}>\n    <template #empty-state>\n${indent(welcome(s), 6)}\n    </template>\n  </AparteChat>`
            : `  <AparteChat${attributes(s, plain, kebab)} />`}\n</template>` },
        ...styles(s), ...page(s),
    ];
    if (framework === 'Svelte') return [
        install(s, ' @aparte/svelte'),
        { name: 'Chat.svelte', lang: 'svelte', code: `<script lang="ts" module>\n${indent(setup(s))}\n</script>\n\n<script lang="ts">\n  import { AparteChat, createAparteClient } from '@aparte/svelte';\n\n  createAparteClient();\n</script>\n\n${says
            ? `<AparteChat${attributes(s, plain, camel)}>\n  {#snippet emptyState()}\n${indent(welcome(s), 4)}\n  {/snippet}\n</AparteChat>`
            : `<AparteChat${attributes(s, plain, camel)} />`}` },
        ...styles(s), ...page(s),
    ];
    if (framework === 'Angular') {
        const once = configure(s);
        const template = `<aparte-chat${attributes(s, plain, camel)}>${says ? `\n${indent(welcome(s, 'class', ' slot="empty-state"'))}\n` : ''}</aparte-chat>`;
        return [
            install(s, ' @aparte/angular'),
            { name: 'main.ts', lang: 'ts', code: `import { bootstrapApplication } from '@angular/platform-browser';\nimport { Component } from '@angular/core';\nimport { AparteChatComponent, provideAparte } from '@aparte/angular';\n${once ? "import { aparteGlobalConfig } from '@aparte/core';\n" : ''}import { createScenarioProvider } from '@aparte/provider-scenario';\nimport { showcase } from '@aparte/provider-scenario/showcase';\n${s.kit === 'aparte' ? '' : `import { ${KIT[s.kit]} } from './aparte-kit';\n`}${once ? `\n${once}\n` : ''}\n@Component({\n  selector: 'app-root',\n  imports: [AparteChatComponent],\n  template: \`\n${indent(template, 4)}\n  \`,\n})\nclass App {}\n\nbootstrapApplication(App, {\n  providers: [\n    provideAparte({ providers: [${MODEL}] }),\n  ],\n});` },
            { name: 'styles.css', lang: 'css', code: sheets(s).map((sheet) => `@import '${sheet}';`).join('\n') },
            ...kit(s, source), ...styles(s), ...page(s),
        ];
    }
    return [
        install(s, ''),
        { name: 'chat.js', lang: 'js', code: `${setup(s, { client: true })}\n\nnew AparteClient().start();` },
        { name: 'index.html', lang: 'html', code: `${page(s)[0]?.code ?? '<html>'}\n…\n<aparte-chat${attributes(s, plain, { layout: 'composer-layout', centre: 'center-empty' })} style="height: 32rem">${says ? `\n${indent(welcome(s, 'class', ' slot="empty-state"'))}\n` : ''}</aparte-chat>\n<script type="module" src="/chat.js"></script>` },
        ...styles(s),
    ];
}
