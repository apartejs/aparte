---
'@aparte/react': minor
'@aparte/vue': minor
'@aparte/svelte': minor
'@aparte/angular': minor
---

Draw the chat with the components of your app: `defineKit({ contract: 1, name, roles: { button: MyButton } })`, from `@aparte/react/kit`, `/vue/kit`, `/svelte/kit` or `/angular/kit`. Nothing to change in an app without a kit.

Each of the eight roles takes a component of your framework, drawn where the chat is in your tree, so it reads your theme, your translations and your contexts. An app that sets no such kit does not download the entry. ["Draw the chat with your own components"](https://apartejs.dev/guides/your-own-kit/) has one example a framework.

A conversation list written as a bare tag has no place in the tree: write it with `<AparteUi>`, or with Angular's directive, for the kit to see your contexts there.
