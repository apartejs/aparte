---
'@aparte/core': major
'@aparte/react': major
'@aparte/vue': major
'@aparte/svelte': major
'@aparte/angular': major
'@aparte/kit': minor
---

For aparté's look, add one line where you set the chat up: `setupAparteKit()`, from `@aparte/kit`. Without it the chat draws the browser's own controls, and the console says so once.

```ts
import '@aparte/kit/styles.css';
import { setupAparteKit } from '@aparte/kit';

setupAparteKit();
```

An app with components of its own keeps its `setKit(…)` and changes nothing. `aparteGlobalConfig.setKit(null)` says the browser's controls are what you want. `setupAparteKit(config)` gives the look to one chat, and what it returns takes it back.

The searchable list and the progress ring went with the look. `<aparte-select>`, `<aparte-option>`, `<aparte-optgroup>` and `<aparte-progress-spinner>` keep their attributes, their events and their variables, and `setupAparteKit()` defines them. Their names, deprecated in the last 1.x, are gone from the packages that had them:

- From `@aparte/core`: `AparteSelect`, `AparteOption`, `AparteOptgroup` and `AparteProgressSpinner`. Import them from `@aparte/kit`, with their types.
- From `@aparte/react`: the components `AparteSelect`, `AparteOption`, `AparteOptgroup` and `AparteProgressSpinner`. Write `const Select = createAparteElement(selectElement)`, with `selectElement`, `optionElement`, `optgroupElement` or `progressSpinnerElement` from `@aparte/kit`.
- From `@aparte/angular`: `AparteSelectDirective`, `AparteOptionDirective`, `AparteOptgroupDirective` and `AparteProgressSpinnerDirective` (`aparte-select`, `aparte-option`, `aparte-optgroup`, `aparte-progress-spinner`). Write the tag, with `CUSTOM_ELEMENTS_SCHEMA`, and rewrite its bindings, which the compiler no longer checks: `(selectChange)="pick($event.value)"` is `(aparte-select-change)="pick($event.detail.value)"`.
- A raw `<aparte-select>` in JSX, Vue or Svelte is typed by a declaration of yours, from the same descriptions: https://apartejs.dev/components/select/#usage.

`@aparte/core/kit` gains `answersEscape()`: what a kit opens by itself takes an Escape before the app's own dialog does.
