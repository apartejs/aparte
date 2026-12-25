# example · expo

An Expo app with aparté's chat in native components: [`@aparte/react-native`](../../../packages/wrappers/react-native),
a scripted model, one tool that waits for a yes, and a conversation kept on the phone.

```bash
pnpm build
pnpm --filter @aparte-workspace/example-expo run dev
```

Then read the QR code with **Expo Go** on a phone of the same network. Write `weather`, `long`, `slow` or
`down`; the model answers each its own way.

[`App.tsx`](./App.tsx) is the whole app: it opens the last conversation, or a new one.
[`config.ts`](./config.ts) holds the model and the tool. `e2e/native` installs the same two files as an app
that takes aparté from npm, and CI plays its chat.

## A real model

Give the address of an OpenAI-compatible server on your network — on a phone, `localhost` is the phone:

```bash
EXPO_PUBLIC_MODEL_URL=http://192.168.1.20:1234/v1 pnpm --filter @aparte-workspace/example-expo run dev
```

It takes the first model the server lists; `EXPO_PUBLIC_MODEL` names another.
