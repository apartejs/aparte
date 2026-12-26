# @aparte/plugin-model-selector

A provider + model selector web component for [aparté](https://github.com/apartejs/aparte). A list with one group
for each registered AI provider (a single provider gives a flat list), for the BYOK (Bring Your Own Key) pattern. The
chat's kit draws it: a searchable list in aparté's look (`setupAparteKit()`, of `@aparte/kit`), your own component, or
the browser's.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/model-selector-dark.png"><img src="https://apartejs.dev/shots/2/model-selector.png" alt="The model selector open in the composer, one group per provider, in an aparté chat" width="420"></picture>

```bash
npm install @aparte/plugin-model-selector @aparte/core
```

```ts
import '@aparte/plugin-model-selector'; // registers <aparte-model-selector>
```

```html
<aparte-model-selector auto-select persist searchable></aparte-model-selector>
```

`@aparte/core` is the only **peer dependency**. Importing the package registers the
`<aparte-model-selector>` and `<aparte-reasoning-selector>` elements as a side effect.

## Typed in your framework

The package exports `modelSelectorElement`, the element's spec, and every framework wrapper binds
it the way it binds any plugin's element:

```tsx
import { createAparteElement } from '@aparte/react';
import { modelSelectorElement } from '@aparte/plugin-model-selector';

const ModelSelector = createAparteElement(modelSelectorElement);
```

Vue and Svelte type the tag with `AparteVueElement<typeof modelSelectorElement>` and
`AparteSvelteElement<typeof modelSelectorElement>`; Angular takes `CUSTOM_ELEMENTS_SCHEMA`.

| Attribute     | Effect                                                    |
|---------------|-----------------------------------------------------------|
| `auto-select` | Select the first available model on mount                 |
| `persist`     | Write the selection back to the resolved config           |
| `searchable`  | Enable search in the dropdown                             |
| `placeholder` | Override the placeholder text (else the active locale)    |

Fires **`aparte-model-change`** (`{ providerId, modelId, previousProviderId, previousModelId }`) when the
selection changes. It reads providers from the nearest instance config (`attachConfig`), falling back to
`aparteGlobalConfig`.

## Reasoning level

`<aparte-reasoning-selector>` offers the reasoning levels the selected model declares, and is absent
for a model that declares none. A level is whatever the model's API takes, an effort word or a token
budget, with your label; the one picked goes into the config, and a turn sends it only to a model that
declares it. `reasoningSelectorElement` is its spec for the framework wrappers.

```ts
import { aparteGlobalConfig } from '@aparte/core';
import { createOpenAICompatProvider, presets } from '@aparte/provider-openai-compat';
import '@aparte/plugin-model-selector';

aparteGlobalConfig.registerAIProvider(createOpenAICompatProvider({
  ...presets.OLLAMA,
  models: [{
    id: 'gpt-oss:20b',
    name: 'gpt-oss 20B',
    reasoning: {
      options: [{ value: 'low', label: 'Fast' }, { value: 'medium', label: 'Balanced' }, { value: 'high', label: 'Thorough' }],
      default: 'medium',   // what the model runs at when no level is sent
    },
  }],
}));
```

```html
<aparte-model-selector persist></aparte-model-selector>
<aparte-reasoning-selector></aparte-reasoning-selector>
```

> ESM-only. Part of the aparté monorepo.
