---
'@aparte/core': major
'@aparte/locales': major
'@aparte/plugin-approval': patch
'@aparte/plugin-cards': patch
---

An approval now says Allow and Deny. Change a test that looks for "Approve" or "Reject"; an app that wrote its own words keeps them.

The question asked "Allow run_command?" and its button answered "Approve". The button now says the question's verb, in the ten languages (Autoriser and Refuser in French), and a call that was refused reads "Denied". No key changes its name.
