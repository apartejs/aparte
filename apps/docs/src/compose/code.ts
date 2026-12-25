/** The lines an app writes to have the chat of `/compose/`: only what differs from the start, in each framework's own words. */
import { kitOf, type Framework } from './kits';
import { actions, colourSheet, variables, type Settings } from './settings';

export interface File { name: string; lang: string; code: string }
export { FRAMEWORKS, SPEAKS, type Framework } from './kits';

const indent = (code: string, by = 2): string => code.replace(/^(?=.)/gm, ' '.repeat(by));
const text = (words: string): string => words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');

function sheets(s: Settings): string[] {
    return [s.kit === 'aparte' ? '@aparte/kit/styles.css' : '@aparte/core/styles.css', ...(s.kit === 'aparte' && s.skin ? [`@aparte/kit/skins/${s.skin}.css`] : []), ...(styles(s).length ? ['./chat.css'] : [])];
}

/** What is said once to aparté, whatever the framework. */
function configure(s: Settings): string {
    const buttons = actions(s), kit = kitOf(s.kit);
    return [
        kit ? `aparteGlobalConfig.setKit(${kit.exports});` : '',
        kit?.also?.call ?? '',
        buttons.length ? `aparteGlobalConfig.setBubbleActions({ ${buttons.map((name) => `${name}: true`).join(', ')} });` : '',
        s.fold ? 'aparteGlobalConfig.setTurnSummary(true);' : '',
        s.avatar ? "aparteGlobalConfig.setAvatarProvider({\n  render: (role, host) => { host.textContent = role === 'assistant' ? 'A' : 'Y'; },\n});" : '',
    ].filter(Boolean).join('\n');
}

const MODEL = "createScenarioProvider({ scenarios: showcase })";
/** The imports of a kit copied into the app. */
function kitImports(s: Settings): string[] {
    const kit = kitOf(s.kit);
    return kit ? [`import { ${kit.exports} } from './aparte-kit';`, ...(kit.also ? [kit.also.import] : [])] : [];
}
/** The imports and the set-up of React, Vue, Svelte and plain HTML. The scripted model is there to try it: yours takes its place. */
function setup(s: Settings, { client = false, css = true } = {}): string {
    return [
        `import { ${client ? 'AparteClient, ' : ''}aparteGlobalConfig } from '@aparte/core';`,
        "import { createScenarioProvider } from '@aparte/provider-scenario';",
        "import { showcase } from '@aparte/provider-scenario/showcase';",
        ...kitImports(s),
        ...(css ? sheets(s).map((sheet) => `import '${sheet}';`) : []),
        '',
        `aparteGlobalConfig.registerAIProvider(${MODEL});`,
        ...(configure(s) ? [configure(s)] : []),
    ].join('\n');
}

const install = (s: Settings, wrapper: string): File => ({ name: 'Terminal', lang: 'bash', code: `npm install @aparte/core${wrapper}${s.kit === 'aparte' ? ' @aparte/kit' : ''}${(kitOf(s.kit)?.needs ?? []).map((name) => ` ${name}`).join('')} @aparte/provider-scenario` });

/** The skin and the light are said on the page, so the chat, its menus and its dialogs wear them together. */
function page(s: Settings): File[] {
    const own = kitOf(s.kit)?.theme, theme = own === undefined ? 'data-aparte-theme' : own;
    const named = [...(s.kit === 'aparte' && s.skin ? [`data-aparte-skin="${s.skin}"`] : []), ...(s.theme === 'system' || theme === null ? [] : [`${theme}="${s.theme}"`])];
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
    const own = kitOf(s.kit);
    return own ? [{ name: own.file, lang: 'ts', code: `// Your components, given to the chat. ${own.copy}:\n// ${source}/apps/examples/${own.from}${own.note ? `\n// ${own.note}` : ''}` }] : [];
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
        ...kit(s, source), ...styles(s), ...page(s),
    ];
    if (framework === 'Svelte') return [
        install(s, ' @aparte/svelte'),
        { name: 'Chat.svelte', lang: 'svelte', code: `<script lang="ts" module>\n${indent(setup(s))}\n</script>\n\n<script lang="ts">\n  import { AparteChat, createAparteClient } from '@aparte/svelte';\n\n  createAparteClient();\n</script>\n\n${says
            ? `<AparteChat${attributes(s, plain, camel)}>\n  {#snippet emptyState()}\n${indent(welcome(s), 4)}\n  {/snippet}\n</AparteChat>`
            : `<AparteChat${attributes(s, plain, camel)} />`}` },
        ...kit(s, source), ...styles(s), ...page(s),
    ];
    if (framework === 'Angular') {
        const once = configure(s);
        const template = `<aparte-chat${attributes(s, plain, camel)}>${says ? `\n${indent(welcome(s, 'class', ' slot="empty-state"'))}\n` : ''}</aparte-chat>`;
        return [
            install(s, ' @aparte/angular'),
            { name: 'main.ts', lang: 'ts', code: `import { bootstrapApplication } from '@angular/platform-browser';\nimport { Component } from '@angular/core';\nimport { AparteChatComponent, provideAparte } from '@aparte/angular';\n${once ? "import { aparteGlobalConfig } from '@aparte/core';\n" : ''}import { createScenarioProvider } from '@aparte/provider-scenario';\nimport { showcase } from '@aparte/provider-scenario/showcase';\n${kitImports(s).map((line) => `${line}\n`).join('')}${once ? `\n${once}\n` : ''}\n@Component({\n  selector: 'app-root',\n  imports: [AparteChatComponent],\n  template: \`\n${indent(template, 4)}\n  \`,\n})\nclass App {}\n\nbootstrapApplication(App, {\n  providers: [\n    provideAparte({ providers: [${MODEL}] }),\n  ],\n});` },
            { name: 'styles.css', lang: 'css', code: sheets(s).map((sheet) => `@import '${sheet}';`).join('\n') },
            ...kit(s, source), ...styles(s), ...page(s),
        ];
    }
    return [
        install(s, ''),
        { name: 'chat.js', lang: 'js', code: `${setup(s, { client: true })}\n\nnew AparteClient().start();` },
        { name: 'index.html', lang: 'html', code: `${page(s)[0]?.code ?? '<html>'}\n…\n<aparte-chat${attributes(s, plain, { layout: 'composer-layout', centre: 'center-empty' })} style="height: 32rem">${says ? `\n${indent(welcome(s, 'class', ' slot="empty-state"'))}\n` : ''}</aparte-chat>\n<script type="module" src="/chat.js"></script>` },
        ...kit(s, source), ...styles(s),
    ];
}
