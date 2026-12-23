---
'@aparte/core': minor
---

Draw the chat with your own classes: `aparteGlobalConfig.setKit({ contract: 1, name, roles })`. Nothing to change in an app that keeps aparté's look.

A kit is a table of eight roles (`button`, `actions`, `menu`, `dialog`, `field`, `choice`, `select`, `tabs`), each drawn with classes on the browser's element. aparté's look is the kit a page starts with; `setKit(null)` takes it away and leaves the browser's elements in the chat's colours. A kit set on a chat's own configuration draws that chat alone.

A role can also be a component of yours: `defineKit()`, from the new entry `@aparte/core/kit`, mounts it, and an app without components does not download what does.

A plugin or an app asks for the same roles with `mountButton()`, `mountActions()`, `mountMenu()`, `mountDialog()`, `mountField()`, `mountChoice()`, `mountSelect()` and `mountTabs()`, writes the menu of a row's action with `actionMenu()`, and calls `releaseRoles(element)` as the element leaves. The page ["Draw the chat with your own components"](https://apartejs.dev/guides/your-own-kit/) has the table and a whole kit.
