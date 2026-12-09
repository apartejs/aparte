---
'@aparte/plugin-artifacts': patch
---

The "not created" stub of a `create_artifact` call that failed names what the model asked for, even when the failure carries facts of its own.

A failed call can now carry the facts of its error in `structuredResult`; the stub read that field whatever the status, so it would have shown the error's facts as the artifact's type and title.
