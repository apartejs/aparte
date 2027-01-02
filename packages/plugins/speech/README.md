# @aparte/plugin-speech

A microphone button for the [aparté](https://apartejs.dev) composer. What the person says is written in the field, where they read it over and send it themselves; nothing is ever sent on its own. The voice becomes text by the browser's own speech recognition, or by a transcription of yours.

```bash
npm install @aparte/plugin-speech @aparte/core
```

Importing the package defines `<aparte-dictation>`. Place it in the composer, just before Send, or in the `toolbar` of a framework's chat:

```ts
import '@aparte/plugin-speech';
```

```html
<aparte-chat style="height: 600px">
  <aparte-chat-viewport></aparte-chat-viewport>
  <aparte-elicitation></aparte-elicitation>
  <aparte-composer>
    <div class="aparte-composer-shell">
      <div class="aparte-composer-row">
        <aparte-composer-input></aparte-composer-input>
        <aparte-dictation></aparte-dictation>
        <aparte-composer-send></aparte-composer-send>
      </div>
    </div>
  </aparte-composer>
</aparte-chat>
```

Write the whole chat, as here: an `<aparte-chat>` with no message list inside replaces what it holds with the default chat.

With nothing else to set up it uses `browserSpeech()`, the browser's recognition, which may send the sound to a service of the browser's maker. To decide where the voice goes, record it and transcribe it yourself:

```ts
import { recordedSpeech, setupSpeech } from '@aparte/plugin-speech';

setupSpeech({
  engine: recordedSpeech(async ({ audio, lang, signal }) => {
    const response = await fetch(`/api/transcribe?lang=${lang}`, { method: 'POST', body: audio, signal });
    if (!response.ok) throw new Error(`transcription: ${response.status}`);
    return (await response.json()).text;
  }),
});
```

- The button is drawn only where an engine can run: not over plain `http`, nor, for `browserSpeech()`, in a browser without speech recognition (Brave has the interface and no service behind it). A page whose `Permissions-Policy`, or whose `<iframe>`, forbids the microphone has no button in Chrome and Edge; Safari and Firefox do not tell the page, and pressing it is refused.
- The person dictates in the language of their browser. Name another with `speech-lang="fr-FR"`.
- When your transcription fails, the recording is kept and the button offers to try again, three times.
- On iPhones with iOS 27, Safari's own recognition often goes deaf after the first dictation: use `recordedSpeech()` there.

Exports: `setupSpeech`, `browserSpeech`, `recordedSpeech`, `SpeechError`, the element's class `AparteDictation` (a type alone under TypeScript's `nodenext`, which reads the entry for Node) and its spec `dictationElement`, which `createAparteElement()` turns into a React component. Types: `SpeechSetupOptions`, `SpeechRecording`, `DictationState`, and for an engine of your own, `SpeechEngine`, `SpeechStartOptions`, `SpeechSession` and `SpeechErrorCode`.

Full page, with a live demo: [Dictation](https://apartejs.dev/components/dictation/).

MIT
