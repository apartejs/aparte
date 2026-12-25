---
'@aparte/plugin-artifacts': major
---

A test or a stylesheet that reaches the buttons or the tabs of a document needs a change; an app does not.

Copy, Download, Open, the Code and Preview tabs, and the version arrows and Close of the panel are drawn by the chat's kit now: aparté's look, your own components, or the browser's elements. With aparté's look they are where they were.

- **`.aparte-art-card__btn` and `[data-tab-target]` are gone.** In a test, look for a button or a tab by its name. In a stylesheet, `[data-aparte-part="copy"]`, `"download"`, `"open"`, `"code"` and `"preview"` name them whatever draws them.
- **`.aparte-art-file__btn`, `.aparte-art-panel__version` and `.aparte-art-panel__close` are the box around the button.** A script that clicked one has to click the button inside.
- **Copy, Download and Open are one stop of the Tab key**, with the arrows between them, as the actions of a message are.
- **At the first or the last version, the focus goes to the other arrow** instead of staying on one that no longer answers.
- **A panel beside a chat with a config of its own wears the kit, the icons and the language of that chat**, a language switch included.
- **A preview still runs on a person's choice alone**, never because it is the tab that shows.
