# @aparte/plugin-speech

## 1.22.1

## 1.22.0

### Minor Changes

- 284bd3a: New package, `@aparte/plugin-speech`: a microphone button for the composer. What the person says is written in the field, and they send it themselves.

  ```ts
  import "@aparte/plugin-speech"; // the browser's speech recognition, nothing to set up
  ```

  ```html
  <!-- just before Send, or in the `toolbar` of a framework's chat -->
  <aparte-dictation></aparte-dictation>
  ```

  **Nothing to change in your code**: the button is drawn only where you place the tag.

  - **Your own transcription.** `setupSpeech({ engine: recordedSpeech(async ({ audio, lang, signal }) => text) })` records the voice and hands it to a function of yours. When it fails, the recording is kept and the button offers to try again, three times. A silent recording is not sent, and the person is told which microphone heard nothing.
  - **An engine of your own.** `SpeechEngine` is two functions, for a service that streams its words as they are said. `browserSpeech()` is the default one.
  - **Where the voice goes.** With the browser's recognition, the browser decides: Chrome and Safari may send the sound to their maker's service, Firefox works on the computer. Use `recordedSpeech()` to decide yourself.
  - **Nothing is sent by surprise, nor written over.** Typing ends the dictation and keeps what was typed; a dictation started in one conversation is dropped when another opens; sentences said one after the other stay in order.
  - **No button where it could not work**: a browser with no speech recognition, a page on plain `http`, and in Chrome and Edge a page or a frame that may not open the microphone. None in Brave with the browser's recognition, which has the interface and no service behind it; another browser like that loses the button after a second try. `recordedSpeech()` works in all of them.
  - The person speaks their browser's language, not your page's; `speech-lang="fr-FR"` names another. The button's words are in the ten languages of the library.
  - On iPhones with iOS 27, Safari's recognition often hears nothing after the first dictation ([WebKit bug 321436](https://bugs.webkit.org/show_bug.cgi?id=321436)): the button gives up after eight seconds and says so. Prefer `recordedSpeech()` there.
