---
'@aparte/core': minor
'@aparte/locales': minor
'@aparte/react': minor
'@aparte/vue': minor
'@aparte/svelte': minor
'@aparte/angular': minor
---

**New element `<aparte-views>`: tabs beside the chat, which the person opens and closes.**

Tell of each kind of view with `registerView({ id, label, icon, mount })`, and put `data-aparte-views-toggle` on a button. Nothing is open at first; the pane lists the kinds, and a kind opens as many times as wanted unless it is `unique`.

- In React, Vue and Svelte, `<AparteViewUI type="map" label="Map">` draws a kind with your component; in Angular, `<ng-template aparteViewUI="map" label="Map" let-view>`.
- `opens: { read_file: (call) => … }` adds an Open button to that tool's line in the chat. `follows: ['write_file']` adds the tab behind what is on screen, marked, when the agent runs the tool. A hidden pane stays hidden.
- `items: (conversation) => […]` lists by name what a conversation has of a kind: its documents, its sub-agents.
- `keys: 'Ctrl+Shift+D'` is shown in the list and heard on the page.
- Each conversation has its own tabs. Without a conversation controller, say which one is open with the `conversation` attribute. The element stores nothing: keep the detail of `aparte-views-change` by its `conversation`, and give it back with `restore`.
- Import it from `@aparte/core/all`, or call `defineViews()` from `@aparte/core/elements`. A chat without it loads none of its code.
