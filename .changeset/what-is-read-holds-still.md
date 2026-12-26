---
"@aparte/core": patch
---

Going back up a conversation no longer makes the text jump: what you read follows the wheel or the finger, and nothing else moves it. Nothing to change in your code.

A message never shown counted for 320px, and took its real height as it came in from above: all that was under it moved by the difference, 50 to 250px at a time, in Chrome, Firefox and Safari. The messages above are now measured a little ahead, a few a frame while the thread is still. If one changes later, a picture that arrives for instance, the scroll takes the difference before the page is painted.

An app that puts older messages above and sets the scroll back itself does so as before.
