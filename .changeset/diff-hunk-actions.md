---
'@aparte/plugin-diff': minor
---

`<aparte-diff>` puts the app's actions at the head of each hunk: set `hunkActions` (`[{ id: 'revert', label: 'Revert' }]`) and handle `aparte-diff-hunk-action`, whose detail carries the hunk as drawn. Off by default. A change handed again now keeps what the reader did, for every app (see the last bullets).

- Each hunk gets a head before its first line: the lines it covers ("Lines 12–18"), then one button per action. A screen reader meets it as a group named by those lines, and each button by its label and those lines ("Revert Lines 12–18").
- A press fires `aparte-diff-hunk-action` with `{ action, path, index, hunk }` (`AparteDiffHunkActionEventDetail`), bubbling out of the chat. The element does nothing more: the app changes the file and hands the new change through `diff`, and the focus goes to the same action of the hunk now in that place, or to the file's header when none is left or the file is closed.
- The hunk is the one the element drew, so an app no longer computes the hunks again to know what a reader acted on.
- `revertHunk(text, hunk)` undoes one hunk of a text, for the "Revert" an app writes, or returns `null` when the text no longer holds the hunk's lines where the hunk says (the file was edited since, or the hunk was already undone). It never guesses, so a diff left in the transcript cannot write over lines the reader never saw. A text written with `\r\n` stays `\r\n`, and a last line gets back the newline it had.
- A change handed again keeps what the reader did, found by each file's path: a file closed stays closed; in the files it leaves as they were, the unchanged lines shown, the colours and a comment being written stay too. Before, any new change reset all of it; an action makes that the common case.
- `setupDiff` takes `hunkActions` too, for the diff under an edit tool's line. The preview in an approval question gets none: that change has not been made yet.
- New: `revertHunk`, and the types `AparteDiffHunkAction`, `AparteDiffHunkActionEventDetail`.
