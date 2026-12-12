---
'@aparte/plugin-diff': minor
---

`<aparte-diff>` puts the app's actions at the head of each hunk: set `hunkActions` (`[{ id: 'revert', label: 'Revert' }]`) and handle `aparte-diff-hunk-action`, whose detail carries the hunk as drawn. Off by default; nothing changes for an app that does not set it.

- Each hunk gets a head before its first line: the lines it covers ("Lines 12–18"), then one button per action. A screen reader meets it as a group named by those lines.
- A press fires `aparte-diff-hunk-action` with `{ action, path, index, hunk }` (`AparteDiffHunkActionEventDetail`), bubbling out of the chat. The element does nothing more: the app changes the file and hands the new change through `diff`, and the focus goes to the same action of the hunk now in that place, or to the file's header when none is left.
- The hunk is the one the element drew, so an app no longer computes the hunks again to know what a reader acted on.
- `setupDiff` takes `hunkActions` too, for the diff under an edit tool's line. The preview in an approval question gets none: that change has not been made yet.
- New types: `AparteDiffHunkAction`, `AparteDiffHunkActionEventDetail`.
