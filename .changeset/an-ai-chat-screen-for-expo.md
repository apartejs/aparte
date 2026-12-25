---
'@aparte/react-native': minor
---

**An AI chat screen for Expo apps, experimental: nothing to change in a web app.**

`<AparteChat session={session} />` draws a whole chat with native components, over the same session as the web: a reply written word by word, Stop, Retry and the versions it leaves, Continue where the provider can, and tools that wait for a yes. `useChatSession` opens the session and keeps it; `keyValueStorage(AsyncStorage)` keeps the conversations on the phone.

- An approval asked before the app was killed is asked again when it opens, and the tool runs once.
- Your own components take the place of the buttons, a message's actions and the field (`kit`), of a part of a reply (`renderSegment`), of its text (`markdown`) and of a question (`renderQuestion`).
- It needs Expo 58.1 or later, React Native 0.88 and React 19.3, and asks for no native library.

It carries a number of its own, on 0.x: a name may change in a minor.
