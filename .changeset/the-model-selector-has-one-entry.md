---
'@aparte/plugin-model-selector': major
---

`@aparte/plugin-model-selector/react`, `/vue`, `/svelte` and `/angular` are gone. Describe the element to your framework with `modelSelectorElement`, from `@aparte/plugin-model-selector`: `createAparteElement(modelSelectorElement)` in React, `AparteVueElement<typeof modelSelectorElement>` in Vue, `AparteSvelteElement<typeof modelSelectorElement>` in Svelte, and the tag with `CUSTOM_ELEMENTS_SCHEMA` in Angular.

They were deprecated in 1.10.0. The package no longer names a framework among its peers.
