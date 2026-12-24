---
'@aparte/react': minor
'@aparte/angular': minor
---

A React component and an Angular directive define the element they draw; nothing changes in your code.

`<AparteConversationList>` in React and `<aparte-conversation-list>` with its directive in Angular call the function of `@aparte/core/elements` that defines the tag, when they are first drawn. A bundle holds the elements of the components it uses, and no other through them. Importing `@aparte/core` still defines every element.

The four elements outside that entry (`<aparte-select>`, its option and group, `<aparte-progress-spinner>`) are defined by `@aparte/core`, as before. So are a plugin's, by the plugin.
