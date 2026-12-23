---
"@aparte/core": patch
---

A new chat no longer raises "ResizeObserver loop completed with undelivered notifications". Nothing to change in your code.

Emptying a conversation under `centerWhenEmpty` did: every time with an overlaid composer, in the React, Vue, Svelte and Angular components, and in Angular without one too. Nothing showed on the page, but an error monitor records it for every user, and an app made by the Angular CLI since Angular 20 writes it in the console (`provideBrowserGlobalErrorListeners()`).

An empty viewport takes its content's height there. The room under the last reply, the overlaid composer's clearance and the scroll button still counted in it until the next frame, so the viewport's own observer took them away while it was reporting that height. They now go as the last message leaves.
