/** The code the home page prints. The chat beside it (`whole`, in moments.ts) is the plain-HTML one, running. */

const MODEL = `import { aparteGlobalConfig } from '@aparte/core';
import { setupAparteKit } from '@aparte/kit';
import { createScenarioProvider } from '@aparte/provider-scenario';
import { showcase } from '@aparte/provider-scenario/showcase';`;
const REGISTER = `setupAparteKit();
aparteGlobalConfig.registerAIProvider(
  createScenarioProvider({ scenarios: showcase }),
);`;
const LOOK = `import '@aparte/kit/styles.css';`;
const indent = (code: string): string => code.replace(/^(?=.)/gm, '  ');

export const INSTALL = (packages: string): string => `npm install ${packages} @aparte/kit @aparte/provider-scenario`;

export const FIRST_CHAT = [
    {
        framework: 'React',
        packages: '@aparte/core @aparte/react',
        lang: 'tsx',
        code: `${MODEL}
import { AparteChat, useAparteClient } from '@aparte/react';
${LOOK}

${REGISTER}

export function Chat() {
  useAparteClient();
  return <AparteChat style={{ height: '32rem' }} centerWhenEmpty emptyState={
    <div className="aparte-empty aparte-empty--welcome">
      <h2 className="aparte-empty__title">Ask me anything</h2>
    </div>
  } />;
}`,
    },
    {
        framework: 'Vue',
        packages: '@aparte/core @aparte/vue',
        lang: 'vue',
        code: `<script lang="ts">
${MODEL}
${LOOK}

${REGISTER}
</script>

<script setup lang="ts">
import { AparteChat, useAparteClient } from '@aparte/vue';

useAparteClient();
</script>

<template>
  <AparteChat style="height: 32rem" center-when-empty>
    <template #empty-state>
      <div class="aparte-empty aparte-empty--welcome">
        <h2 class="aparte-empty__title">Ask me anything</h2>
      </div>
    </template>
  </AparteChat>
</template>`,
    },
    {
        framework: 'Svelte',
        packages: '@aparte/core @aparte/svelte',
        lang: 'svelte',
        code: `<script lang="ts" module>
${indent(`${MODEL}

${REGISTER}`)}
</script>

<script lang="ts">
  import { AparteChat, createAparteClient } from '@aparte/svelte';
  ${LOOK}

  createAparteClient();
</script>

<AparteChat style="height: 32rem" centerWhenEmpty>
  {#snippet emptyState()}
    <div class="aparte-empty aparte-empty--welcome">
      <h2 class="aparte-empty__title">Ask me anything</h2>
    </div>
  {/snippet}
</AparteChat>`,
    },
    {
        framework: 'Angular',
        packages: '@aparte/core @aparte/angular',
        lang: 'ts',
        code: `import { bootstrapApplication } from '@angular/platform-browser';
import { Component } from '@angular/core';
import { AparteChatComponent, provideAparte } from '@aparte/angular';
import { setupAparteKit } from '@aparte/kit';
import { createScenarioProvider } from '@aparte/provider-scenario';
import { showcase } from '@aparte/provider-scenario/showcase';
// styles.css: @import '@aparte/kit/styles.css';

@Component({
  selector: 'app-root',
  imports: [AparteChatComponent],
  template: \`
    <aparte-chat style="height: 32rem" centerWhenEmpty>
      <div slot="empty-state" class="aparte-empty aparte-empty--welcome">
        <h2 class="aparte-empty__title">Ask me anything</h2>
      </div>
    </aparte-chat>
  \`,
})
class App {}

setupAparteKit();
bootstrapApplication(App, {
  providers: [
    provideAparte({ providers: [createScenarioProvider({ scenarios: showcase })] }),
  ],
});`,
    },
    {
        framework: 'Vanilla',
        packages: '@aparte/core',
        lang: 'html',
        code: `<aparte-chat center-empty style="height: 32rem">
  <div slot="empty-state" class="aparte-empty aparte-empty--welcome">
    <h2 class="aparte-empty__title">Ask me anything</h2>
  </div>
</aparte-chat>

<script type="module">
${indent(`${MODEL.replace('{ aparteGlobalConfig }', '{ AparteClient, aparteGlobalConfig }')}
${LOOK}

${REGISTER}
new AparteClient().start();`)}
</script>`,
    },
];

export const SERVER = `// app/api/chat/route.ts
import { createAparteChatHandler } from '@aparte/core';
import { createOpenAICompatProvider, presets } from '@aparte/provider-openai-compat';
import { getSession } from '@/lib/session'; // yours: who is signed in

export const POST = createAparteChatHandler({
  providers: { openai: createOpenAICompatProvider(presets.OPENAI) },
  resolveKey: () => process.env.OPENAI_KEY,
  authorize: async (req) => Boolean(await getSession(req)),
});`;

/** What takes the place of the scripted model in the page: the id the route knows, a model, the address. */
export const TO_SERVER = `// in the page, in place of the line that registers the script
import { aparteGlobalConfig, AparteBackendTransport } from '@aparte/core';
import { createOpenAICompatProvider, presets } from '@aparte/provider-openai-compat';

aparteGlobalConfig.registerAIProvider(createOpenAICompatProvider(presets.OPENAI));
aparteGlobalConfig.setModelConfig({ defaultProvider: 'openai', defaultModel: 'gpt-6-luna' });
aparteGlobalConfig.setTransport(new AparteBackendTransport({ endpoint: '/api/chat' }));`;
