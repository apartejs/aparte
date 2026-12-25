---
'@aparte/core': major
---

A stylesheet or a test that reaches a button of the chat by its class needs a change; an app does not.

Attach, a separate Stop, an `<aparte-composer-action>`, the messages that wait, Continue, the arrows between two versions, the reasons of a thumbs-down, the actions of a checkpoint, the suggestions, the header of the launcher and the button that scrolls down are now drawn by the chat's kit. With aparté's look they are where they were, to the pixel.

- **The class is on the box around the button.** `.aparte-caa-button`, `.aparte-cact-button`, `.aparte-action-button`, `.aparte-cc-button`, `.aparte-branch-prev`, `.aparte-branch-next`, `.aparte-checkpoint__action`, `.aparte-suggestion`, `.aparte-launcher__maximize`, `.aparte-launcher__close` and `.aparte-scroll-btn` name a place. A script that clicks one still presses the button. A stylesheet that draws it writes `.aparte-suggestion > *`; a test looks for the button by its name.
- **A waiting message names its two buttons**: they are a toolbar called what the message says, one stop for Tab. `.aparte-composer-queue__edit` and `.aparte-composer-queue__remove` are gone: `getByRole('button', { name: 'Remove' })`.
- **An icon nobody has is said in words.** `<aparte-composer-action icon="…">` with a name that is not in the icon set wrote that name in a square; it writes the `label` now. A character (`icon="★"`) and an SVG are drawn as they are.
- **A frame of your own** keeps the arrows it writes as buttons, or as anything with a content. An empty `<span class="aparte-branch-prev"></span>` is a place where the kit draws one.

The focus stays in the chat where it fell to the page: after Retry or an edit sent from the keyboard, it goes to the transcript; an arrow of the versions goes on to the version it brings, and to the other arrow at the end; a waiting message that is removed gives it to the next; a separate Stop gives it back to the message being written.

Also: a separate Stop has the size of its neighbours under a finger, and says the `stop-label` of its composer from the first reply on. Attach stays off when its own `disabled` is set and the composer comes back on. The reasons of a thumbs-down and the messages that wait follow a language chosen while they show.
