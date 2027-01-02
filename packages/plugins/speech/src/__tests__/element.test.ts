import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aparteGlobalConfig, type AparteComposer, type AparteComposerInput } from '@aparte/core';
import { AparteDictation } from '../aparte-dictation.js';
import { SpeechError, type SpeechEngine, type SpeechStartOptions } from '../engine.js';
import { setupSpeech } from '../setup.js';

/** An engine driven by hand. `live`: it gives words as they come; otherwise the text comes at the end. */
class ScriptedEngine implements SpeechEngine {
    here = true;
    options!: SpeechStartOptions;
    starts = 0;
    finished = 0;
    private _opened!: (ok: boolean, error?: unknown) => void;
    private _settle!: (text: string) => void;
    private _fail!: (error: unknown) => void;
    supported = (): boolean => this.here;
    start = (options: SpeechStartOptions) => {
        this.starts += 1;
        this.options = options;
        const ended = new Promise<string>((resolve, reject) => { this._settle = resolve; this._fail = reject; });
        ended.catch(() => {});
        return new Promise<{ ended: Promise<string>; finish: () => void }>((resolve, reject) => {
            this._opened = (ok, error) => (ok ? resolve({ ended, finish: () => { this.finished += 1; } }) : reject(error));
        });
    };
    async listens(): Promise<void> { this._opened(true); await settled(); }
    async refuses(error: unknown): Promise<void> { this._opened(false, error); await settled(); }
    async ends(text = ''): Promise<void> { this._settle(text); await settled(); }
    async fails(error: unknown): Promise<void> { this._fail(error); await settled(); }
    get dropped(): boolean { return this.options.signal.aborted; }
}

const settled = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const wait = (ms = 0): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

let engine: ScriptedEngine;
let takeBack: () => void;
let messages: Array<{ id: string }>;
let host: HTMLElement;
let composer: AparteComposer;
let input: AparteComposerInput;
let editor: HTMLElement;
let mic: AparteDictation;

const button = (): HTMLButtonElement => mic.querySelector('button')!;
const state = (): string | null => mic.getAttribute('data-state');
/** A toast is put in its live region a moment after the region. */
const told = (sentence: string): Promise<void> => vi.waitFor(() => { expect([...document.querySelectorAll('.aparte-alert')].map((el) => el.textContent).join('\n')).toContain(sentence); });
const typed = (text: string): void => {
    editor.append(text);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
};
const markup = (id = 'chat'): string => `
    <div data-aparte-chat id="${id}">
        <aparte-chat-viewport></aparte-chat-viewport>
        <aparte-composer target="${id}"><div class="aparte-composer-shell"><div class="aparte-composer-row">
            <aparte-composer-input></aparte-composer-input>
            <aparte-dictation></aparte-dictation>
            <aparte-composer-send></aparte-composer-send>
        </div></div></aparte-composer>
    </div>`;

function mount(): void {
    document.body.innerHTML = markup();
    host = document.getElementById('chat')!;
    messages = [{ id: 'm1' }];
    (host.querySelector('aparte-chat-viewport') as unknown as { getMessages: () => unknown }).getMessages = () => messages;
    composer = host.querySelector('aparte-composer')!;
    input = host.querySelector('aparte-composer-input')!;
    editor = input.querySelector('.aparte-ci-editor')!;
    mic = host.querySelector('aparte-dictation')!;
}
async function listening(): Promise<void> {
    button().click();
    await engine.listens();
}

beforeEach(() => {
    engine = new ScriptedEngine();
    takeBack = setupSpeech({ engine });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount();
});
afterEach(() => {
    takeBack();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    vi.restoreAllMocks();
});

describe('the button', () => {
    it('goes from rest to listening to the text, and back', async () => {
        expect(state()).toBe('idle');
        expect(button().getAttribute('aria-label')).toBe('Dictate');
        button().click();
        expect(state()).toBe('starting');
        expect(engine.starts).toBe(1); // in the click itself
        await engine.listens();
        expect(state()).toBe('listening');
        expect(button().getAttribute('aria-label')).toBe('Stop dictation');
        expect(button().classList.contains('aparte-btn--soft')).toBe(true);
        button().click();
        expect(engine.finished).toBe(1);
        expect(state()).toBe('transcribing');
        await engine.ends('see you Thursday');
        expect(state()).toBe('idle');
        expect(button().classList.contains('aparte-btn--soft')).toBe(false);
        expect(composer.value).toBe('see you Thursday');
    });

    it('writes the words as they come', async () => {
        composer.setValue('Reply:');
        await listening();
        engine.options.onText('we can', 0);
        expect(composer.value).toBe('Reply: we can');
        engine.options.onText('we can meet', 6);
        await engine.ends('we can meet.');
        expect(composer.value).toBe('Reply: we can meet.');
        expect(editor.querySelector('span')).toBeNull();
    });

    it('never sends', async () => {
        const sent = vi.fn();
        composer.addEventListener('aparte-send', sent);
        await listening();
        await engine.ends('hello');
        expect(sent).not.toHaveBeenCalled();
    });

    it('pressed while the browser asks for the microphone, gives up', async () => {
        button().click();
        button().click();
        expect(engine.dropped).toBe(true);
        expect(state()).toBe('idle');
        await engine.listens();
        expect(state()).toBe('idle');
    });

    it('comes back to rest when the engine stops by itself', async () => {
        await listening();
        engine.options.onText('one sentence', 12);
        await engine.ends('one sentence');
        expect(state()).toBe('idle');
        expect(composer.value).toBe('one sentence');
    });

    it('its bars follow the voice of an engine that measures it, and only then', async () => {
        await listening();
        const bars = button().querySelector<HTMLElement>('.aparte-dictation-bars')!;
        expect(bars.children).toHaveLength(4);
        expect(bars.hasAttribute('data-level')).toBe(false);
        engine.options.onLevel(0.42);
        expect(bars.hasAttribute('data-level')).toBe(true);
        expect(bars.style.getPropertyValue('--_level')).toBe('0.42');
        button().click();
        engine.options.onLevel(0.9); // a last measure, once the bars are gone
        expect(state()).toBe('transcribing');
    });

    it('says the text is on its way when the engine closed the microphone alone', async () => {
        await listening();
        engine.options.onClosed();
        expect(state()).toBe('transcribing');
    });

    it('three dictations keep their order', async () => {
        for (const sentence of ['One.', 'Two.', 'Three.']) {
            await listening();
            engine.options.onText(sentence, sentence.length);
            await engine.ends(sentence);
        }
        expect(composer.value).toBe('One. Two. Three.');
    });

    it('leaves the field its focus when it is pressed', () => {
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        button().dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
    });

    it('draws the icon an app registers', () => {
        aparteGlobalConfig.registerIcons({ mic: () => '<svg id="theirs"></svg>' } as never);
        expect(mic.querySelector('#theirs')).not.toBeNull();
    });

    it('speaks the chat’s language', () => {
        aparteGlobalConfig.extendLocale({ tag: 'fr-FR' });
        expect(button().getAttribute('aria-label')).toBe('Dicter');
        aparteGlobalConfig.extendLocale({ dictate: 'Parler' } as never);
        expect(button().getAttribute('aria-label')).toBe('Parler');
    });
});

describe('when there is nothing to offer', () => {
    it('draws no button without an engine that runs here, and says it is empty', () => {
        engine.here = false;
        mount();
        expect(mic.querySelector('button')).toBeNull();
        expect(mic.hasAttribute('data-empty')).toBe(true);
    });

    it('draws it once an engine is named after it was mounted', () => {
        engine.here = false;
        mount();
        const undo = setupSpeech({ engine: new ScriptedEngine() });
        expect(mic.querySelector('button')).not.toBeNull();
        expect(mic.hasAttribute('data-empty')).toBe(false);
        undo();
    });

    it('leaves it to the engine to say whether the page lets it listen', () => {
        // An engine that opens no microphone (a scripted one, on a page that forbids it) still has its button.
        Object.defineProperty(document, 'featurePolicy', { configurable: true, value: { allowsFeature: () => false } });
        mount();
        expect(mic.querySelector('button')).not.toBeNull();
        delete (document as { featurePolicy?: unknown }).featurePolicy;
    });

    it('takes the button away from a browser that turned out not to dictate', async () => {
        await listening();
        await engine.fails(new SpeechError('unavailable'));
        await told('This browser cannot do dictation.');
        expect(mic.querySelector('button')).toBeNull();
        mount();
        expect(mic.querySelector('button')).toBeNull();
    });
});

describe('what the person does meanwhile', () => {
    it('typing ends it, and no late word overwrites what was typed', async () => {
        await listening();
        engine.options.onText('see you', 0);
        typed('!');
        expect(engine.dropped).toBe(true);
        expect(state()).toBe('idle');
        engine.options.onText('see you soon', 12);
        await engine.ends('see you soon');
        expect(composer.value).toBe('see you!');
    });

    it('typing before a word is written closes the microphone, and the text still lands', async () => {
        await listening();
        typed('typed ');
        expect(engine.finished).toBe(1);
        expect(engine.dropped).toBe(false);
        typed('more');
        await engine.ends('spoken');
        expect(composer.value).toBe('spoken typed more');
        expect(state()).toBe('idle');
    });

    it('a text that arrives in the middle of a composition waits for its end', async () => {
        await listening();
        button().click();
        editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        await engine.ends('spoken');
        expect(composer.value).toBe('');
        editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        await settled();
        expect(composer.value).toBe('spoken');
    });

    it('sending takes the words on screen and drops the rest', async () => {
        const sent = vi.fn();
        composer.addEventListener('aparte-send', (e) => sent((e as CustomEvent).detail.content));
        await listening();
        engine.options.onText('hello there', 5);
        composer.submit();
        expect(sent).toHaveBeenCalledWith('hello there');
        expect(engine.dropped).toBe(true);
        engine.options.onText('hello there friend', 18);
        await engine.ends('hello there friend');
        expect(composer.value).toBe('');
        expect(state()).toBe('idle');
    });

    it('sending a draft while a recording runs sends the draft, and the words open the next one', async () => {
        composer.setValue('first');
        await listening();
        composer.submit();
        expect(engine.dropped).toBe(false);
        expect(engine.finished).toBe(1);
        typed('next one,');
        await engine.ends('second');
        expect(composer.value).toBe('next one, second');
    });

    it('the next dictation goes after what was typed since, not where the last one ended', async () => {
        await listening();
        engine.options.onText('Hello', 5);
        await engine.ends('Hello');
        typed(' everyone, how are you');
        await listening();
        await engine.ends('today?');
        expect(composer.value).toBe('Hello everyone, how are you today?');
    });

    it('nor at the start of the next message, once the last one was sent', async () => {
        await listening();
        await engine.ends('First.');
        composer.submit();
        typed('Second draft');
        await listening();
        await engine.ends('spoken');
        expect(composer.value).toBe('Second draft spoken');
    });

    it('typing in another control of the composer is not typing in the draft', async () => {
        await listening();
        engine.options.onText('hello', 5);
        const search = document.createElement('input');
        composer.append(search);
        search.dispatchEvent(new Event('input', { bubbles: true }));
        search.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        expect(engine.dropped).toBe(false);
        engine.options.onText('hello there', 11);
        expect(composer.value).toBe('hello there');
    });

    it('a queued message made of files only does not cut a recording', async () => {
        await listening();
        composer.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content: '', files: [new File(['x'], 'x.txt')] } }));
        expect(engine.finished).toBe(0);
        expect(state()).toBe('listening');
    });

    it('a word still being composed when the button is pressed does not hold the dictation', async () => {
        editor.focus();
        editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        await listening();
        engine.options.onText('hello', 5);
        expect(composer.value).toBe('hello');
    });

    it('an element moved in the middle of a composition starts afresh', async () => {
        editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        const { parentElement } = mic;
        mic.remove();
        parentElement!.append(mic);
        await listening();
        await engine.ends('hello');
        expect(composer.value).toBe('hello');
    });

    it('a draft put in the queue does not lose the recording', async () => {
        aparteGlobalConfig.setQueueWhileStreaming(true);
        window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { targetId: 'chat' } }));
        composer.setValue('hello');
        await listening();
        composer.queue();
        expect(engine.dropped).toBe(false);
        button().click();
        await engine.ends('spoken');
        expect(composer.value).toBe('spoken');
    });

    it('a message that waited in the queue and goes out leaves the dictation alone', async () => {
        await listening();
        engine.options.onText('still speaking', 14);
        composer.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content: 'the one that waited' } }));
        expect(engine.dropped).toBe(false);
        expect(state()).toBe('listening');
    });

    it('a draft the app replaces ends it: the words have no place left', async () => {
        await listening();
        engine.options.onText('hello', 5);
        composer.setValue('a template');
        expect(engine.dropped).toBe(true);
        expect(state()).toBe('idle');
        expect(composer.value).toBe('a template');
    });

    it('a question that opens closes the microphone', async () => {
        await listening();
        composer.showPanel(document.createElement('div'));
        expect(engine.finished).toBe(1);
    });

    it('a disabled composer closes it, and disables the button', async () => {
        await listening();
        composer.disabled = true;
        expect(engine.finished).toBe(1);
        await engine.ends('');
        expect(button().disabled).toBe(true);
        composer.disabled = false;
        expect(button().disabled).toBe(false);
    });

    it('a page put out of sight closes it', async () => {
        await listening();
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(engine.finished).toBe(1);
        hidden.mockRestore();
    });

    it('an element taken out of the page drops it', async () => {
        await listening();
        const { parentElement } = mic;
        mic.remove();
        expect(engine.dropped).toBe(true);
        parentElement!.append(mic);
        expect(state()).toBe('idle');
        await listening();
        await engine.ends('again');
        expect(composer.value).toBe('again');
    });
});

describe('another conversation', () => {
    const loaded = (conversationId = 'other'): boolean =>
        host.dispatchEvent(new CustomEvent('aparte-conversation-loaded', { bubbles: true, composed: true, detail: { targetId: 'chat', conversationId } }));
    const emptied = (): boolean => host.querySelector('aparte-chat-viewport')!.dispatchEvent(new CustomEvent('aparte-reset-done', { bubbles: true, composed: true }));

    it('opened while a recording runs, never receives it', async () => {
        await listening();
        messages = [{ id: 'other' }];
        loaded();
        await wait();
        expect(engine.dropped).toBe(true);
        expect(state()).toBe('idle');
        await engine.ends('for the first one');
        expect(composer.value).toBe('');
    });

    it('nor does one that opens with the same message', async () => {
        messages = [{ id: 'welcome' }];
        loaded('a');
        await listening();
        loaded('b');
        await wait();
        expect(engine.dropped).toBe(true);
    });

    it('nor one as empty as the first', async () => {
        messages = [];
        loaded('a');
        await listening();
        loaded('b');
        await wait();
        expect(engine.dropped).toBe(true);
    });

    it('the first message of a new chat, sent meanwhile, does not make it another one', async () => {
        messages = [];
        await listening();
        composer.setValue('typed');
        composer.submit();
        messages = [{ id: 'u1' }];
        await wait();
        emptied(); // its list handed again
        await wait();
        expect(engine.dropped).toBe(false);
        await engine.ends('spoken');
        expect(composer.value).toBe('spoken');
    });

    it('a composer placed outside its chat hears that chat, and no other', async () => {
        document.body.innerHTML = `<div data-aparte-chat id="one"><aparte-chat-viewport></aparte-chat-viewport></div>
            <div data-aparte-chat id="two"><aparte-chat-viewport></aparte-chat-viewport></div>
            <aparte-composer target="one"><div class="aparte-composer-shell"><div class="aparte-composer-row">
                <aparte-composer-input></aparte-composer-input><aparte-dictation></aparte-dictation></div></div></aparte-composer>`;
        mic = document.querySelector('aparte-dictation')!;
        const opens = (chat: string): void => {
            const el = document.getElementById(chat)!;
            (el.querySelector('aparte-chat-viewport') as unknown as { getMessages: () => unknown }).getMessages = () => [{ id: `${chat}-other` }];
            el.dispatchEvent(new CustomEvent('aparte-conversation-loaded', { bubbles: true, composed: true, detail: { conversationId: `${chat}-other` } }));
        };
        await listening();
        opens('two');
        expect(state()).toBe('listening');
        opens('one');
        expect(state()).toBe('idle');
    });

    it('one opened in another chat of the page changes nothing here', async () => {
        document.body.insertAdjacentHTML('beforeend', markup('second'));
        await listening();
        document.getElementById('second')!.dispatchEvent(new CustomEvent('aparte-conversation-loaded', { bubbles: true, composed: true, detail: { targetId: 'second', conversationId: 'z' } }));
        await wait();
        expect(engine.dropped).toBe(false);
    });

    it('a new chat does not either', async () => {
        await listening();
        messages = [];
        emptied();
        await wait();
        expect(engine.dropped).toBe(true);
    });

    it('nor does it get a recording kept for another try', async () => {
        const retry = vi.fn(async () => 'late');
        await listening();
        await engine.fails(new SpeechError('failed', { retry }));
        expect(state()).toBe('failed');
        messages = [{ id: 'other' }];
        loaded();
        await wait();
        expect(state()).toBe('idle');
    });

    it('the same one, its list handed again, changes nothing', async () => {
        await listening();
        emptied();
        await wait();
        expect(engine.dropped).toBe(false);
        expect(state()).toBe('listening');
    });
});

describe('what goes wrong', () => {
    it.each([
        ['denied', 'Dictation was refused.'], ['no-microphone', 'No microphone was found'],
        ['no-speech', 'Nothing was heard.'], ['language', 'does not know this language'], ['network', 'could not reach its service'],
    ] as const)('%s is said', async (code, sentence) => {
        button().click();
        await engine.refuses(new SpeechError(code));
        await told(sentence);
        expect(state()).toBe('idle');
    });

    it('an engine that throws as it starts has failed like any other', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const undo = setupSpeech({ engine: { supported: () => true, start: () => { throw new SpeechError('denied'); } } });
        button().click();
        await told('Dictation was refused.');
        expect(mic.dataset['state']).toBe('idle');
        undo();
    });

    it('names the microphone that heard nothing, when the engine knows it', async () => {
        await listening();
        await engine.fails(new SpeechError('no-speech', { microphone: 'Wireless Controller <b>' }));
        await told('Nothing was heard by “Wireless Controller <b>”.');
        expect(document.querySelector('.aparte-alert b')).toBeNull();
    });

    it('keeps the words already on screen', async () => {
        await listening();
        engine.options.onText('half a sentence', 4);
        await engine.fails(new SpeechError('network'));
        expect(composer.value).toBe('half a sentence');
        expect(editor.querySelector('span')).toBeNull();
    });

    it('any other failure is said, and told to the developer', async () => {
        const cause = new Error('socket closed');
        await listening();
        await engine.fails(cause);
        await told('Dictation failed.');
        expect(console.warn).toHaveBeenCalledWith('[aparte] dictation failed:', cause);
        expect(state()).toBe('idle');
    });

    it('offers a transcription that failed again, on the button', async () => {
        const retry = vi.fn(async () => 'spoken');
        await listening();
        button().click();
        await engine.fails(new SpeechError('failed', { retry }));
        expect(state()).toBe('failed');
        expect(button().getAttribute('aria-label')).toBe('Try the transcription again');
        await told('Your recording is kept');
        button().click();
        expect(state()).toBe('transcribing');
        await settled();
        expect(composer.value).toBe('spoken');
        expect(state()).toBe('idle');
        expect(engine.starts).toBe(1);
    });

    it('keeps offering it, and lets go after three tries: a service that is down must not keep the button', async () => {
        const again: () => Promise<string> = vi.fn(async () => { throw new SpeechError('failed', { retry: again }); });
        await listening();
        await engine.fails(new SpeechError('failed', { retry: again }));
        for (const expected of ['failed', 'failed', 'idle']) {
            button().click();
            await settled();
            expect(state()).toBe(expected);
        }
        expect(again).toHaveBeenCalledTimes(3);
        await told('Dictation failed.');
    });

    it('keeps the recording when the person sends something else meanwhile', async () => {
        const retry = vi.fn(async () => 'spoken');
        await listening();
        await engine.fails(new SpeechError('failed', { retry }));
        composer.setValue('typed');
        composer.submit();
        expect(state()).toBe('failed');
        button().click();
        await settled();
        expect(composer.value).toBe('spoken');
    });

    it('gives the focus to the field when the button that had it goes away', async () => {
        await listening();
        button().focus();
        await engine.fails(new SpeechError('unavailable'));
        expect(document.activeElement).toBe(editor);
    });
});

describe('where it lives', () => {
    it('gives the engine the language of the person, not of the page', () => {
        vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr');
        vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr', 'en-US', 'fr-CA']);
        aparteGlobalConfig.extendLocale({ tag: 'en-US' });
        button().click();
        expect(engine.options.lang).toBe('fr-CA');
    });

    it('or the one the app names', () => {
        mic.setAttribute('speech-lang', 'ja-JP');
        button().click();
        expect(engine.options.lang).toBe('ja-JP');
        expect(mic.speechLang).toBe('ja-JP');
        mic.speechLang = 'de-DE';
        expect(mic.getAttribute('speech-lang')).toBe('de-DE');
        mic.speechLang = null;
        expect(mic.hasAttribute('speech-lang')).toBe(false);
    });

    it('two chats do not hear each other', async () => {
        document.body.insertAdjacentHTML('beforeend', markup('other'));
        await listening();
        const other = document.querySelector<AparteComposer>('#other aparte-composer')!;
        other.setValue('typed there');
        other.submit();
        expect(engine.dropped).toBe(false);
        expect(state()).toBe('listening');
        engine.options.onText('here', 4);
        expect(composer.value).toBe('here');
        expect(other.value).toBe('');
    });

    it('is styled inside a shadow root too', () => {
        const shell = document.createElement('div');
        document.body.append(shell);
        const root = shell.attachShadow({ mode: 'open' });
        root.innerHTML = markup('inside');
        expect(root.querySelectorAll('style[data-aparte-dictation]')).toHaveLength(1);
        expect(document.head.querySelectorAll('style[data-aparte-dictation]')).toHaveLength(1);
    });

    it('outside a composer, it says so and draws nothing', () => {
        const alone = document.createElement('aparte-dictation');
        document.body.append(alone);
        expect(alone.querySelector('button')).toBeNull();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('<aparte-composer>'));
    });

    it('is the class it exports', () => {
        expect(mic).toBeInstanceOf(AparteDictation);
    });
});
