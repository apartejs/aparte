---
'@aparte/core': major
---

A stylesheet or a test that reaches a button of the chat by its class needs a change; an app does not.

Attach, a separate Stop, an `<aparte-composer-action>`, the messages that wait, Continue, the arrows between two versions, the reasons of a thumbs-down, the actions of a checkpoint, the suggestions, the header of the launcher and the button that scrolls down are drawn by the chat's kit. With aparté's look they are where they were, to the pixel.

- **The class is on the box around the button.** `.aparte-caa-button`, `.aparte-cact-button`, `.aparte-action-button`, `.aparte-cc-button`, `.aparte-branch-prev`, `.aparte-branch-next`, `.aparte-checkpoint__action`, `.aparte-suggestion`, `.aparte-launcher__maximize`, `.aparte-launcher__close` and `.aparte-scroll-btn` name a place. A script that clicks one still presses the button. A stylesheet that draws it writes `.aparte-suggestion > *`; a test looks for the button by its name.
- **`.aparte-composer-queue__edit` and `.aparte-composer-queue__remove` are gone**: `getByRole('button', { name: 'Remove' })`. A waiting message is one stop for Tab.
- **An `icon` that is not in the icon set writes the `label`**, where it wrote its own name in a square. A character (`icon="★"`) and an SVG are drawn as they are.
- **A frame of your own** keeps the arrows it writes as buttons, or as anything with a content. An empty `<span class="aparte-branch-prev"></span>` is a place where the kit draws one.

The focus stays in the chat where it fell to the page: after Retry, an edit sent from the keyboard, a version changed, a waiting message removed, a separate Stop.

Fixed on the way: a separate Stop has the size of its neighbours under a finger and says its `stop-label`; Attach stays off when it is `disabled`; the reasons of a thumbs-down and the messages that wait follow a change of language.
