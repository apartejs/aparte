/**
 * The demo at the top of /models/product-reader/: a product page, a question, and what the reader
 * says — the sentence a shop would show, and the passage it quotes, marked in the page. The
 * reader runs in a worker (`reader-worker.ts`); everything shown is its answer, computed in the
 * visitor's tab, and the latency is measured there.
 *
 * The markup it fills is the page's own (`styles/model-page.css` draws it): the `textarea`, the
 * language radios, the product chips (`.ex[data-page]`), the question form and the
 * `[data-rd-questions]` row it fills with the product's questions, `[data-rd-answer]`,
 * `[data-rd-found]` and the `[data-rd-state]` meter inside the section, and a `[data-rd-ms]`
 * figure further down the page. Page and answer go in as text nodes, never as HTML: the page is
 * whatever the visitor pasted.
 */
import type { Language } from '@aparte/product-reader-en';
import type { ReaderReply, ReaderRequest } from './reader-worker';

const NAMES: Record<Language, string> = { en: 'English', fr: 'French' };
/**
 * How much of the page is drawn on each side of the passage: the page is already in the field
 * beside it, so the box shows where the answer sits, not the page a second time.
 */
const CONTEXT = 140;

export function mountReaderDemo(section: HTMLElement): void {
    const pageField = section.querySelector<HTMLTextAreaElement>('textarea')!;
    const form = section.querySelector<HTMLFormElement>('form')!;
    const questionField = form.querySelector<HTMLInputElement>('input[type="text"]')!;
    const radios = [...section.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    const questionRow = section.querySelector<HTMLElement>('[data-rd-questions]')!;
    const answerBox = section.querySelector<HTMLElement>('[data-rd-answer]')!;
    const foundBox = section.querySelector<HTMLElement>('[data-rd-found]')!;
    const state = section.querySelector<HTMLElement>('[data-rd-state]')!;
    const figure = document.querySelector('[data-rd-ms]');
    // "3.9 MB": the size of one language's model, read from the package at build time.
    const size = section.dataset.size ?? '';

    const worker = new Worker(new URL('./reader-worker.ts', import.meta.url), { type: 'module' });
    const ready = new Set<Language>();
    let last = 0;
    const pending = new Map<number, (reply: ReaderReply) => void>();
    worker.onmessage = ({ data }: MessageEvent<ReaderReply>) => {
        pending.get(data.id)?.(data);
        pending.delete(data.id);
    };
    const send = (request: Omit<ReaderRequest, 'id'>): Promise<ReaderReply> => {
        const id = ++last;
        return new Promise((resolve) => {
            pending.set(id, resolve);
            worker.postMessage({ ...request, id } satisfies ReaderRequest);
        });
    };

    const language = (): Language => (radios.find((r) => r.checked)?.value as Language) ?? 'en';
    const hint = (box: HTMLElement, text: string) => {
        const span = document.createElement('span');
        span.className = 'none';
        span.textContent = text;
        box.replaceChildren(span);
    };
    const loading = (lang: Language) => `Loading the ${NAMES[lang]} model, ${size}…`;
    const clear = () => {
        hint(answerBox, 'Ask a question about this page.');
        hint(foundBox, 'The passage the answer quotes is marked here.');
    };
    const failed = () => {
        state.textContent = 'The model could not be loaded — the page is still readable, the demo is not.';
    };

    /** The page around the passage, with the passage marked; cut at a space, never inside a word. */
    const drawFound = (page: string, start: number, end: number, label: string) => {
        let from = 0;
        let to = page.length;
        if (start > CONTEXT) {
            const cut = page.slice(start - CONTEXT, start).search(/\s/);
            from = cut < 0 ? start : start - CONTEXT + cut + 1;
        }
        if (page.length - end > CONTEXT) {
            const cut = page.slice(end, end + CONTEXT).search(/\s\S*$/);
            to = cut < 0 ? end + CONTEXT : end + cut;
        }
        const hit = document.createElement('mark');
        hit.className = 'hit';
        const tag = document.createElement('small');
        tag.textContent = label;
        hit.append(page.slice(start, end), tag);
        foundBox.replaceChildren(
            document.createTextNode(from > 0 ? `… ${page.slice(from, start).trimStart()}` : page.slice(0, start)),
            hit,
            document.createTextNode(to < page.length ? `${page.slice(end, to).trimEnd()} …` : page.slice(end)),
        );
    };

    const ask = async () => {
        const page = pageField.value;
        const question = questionField.value.trim();
        const lang = language();
        if (!page.trim() || !question) {
            clear();
            state.textContent = `${size} · waiting for ${page.trim() ? 'a question' : 'a page'}`;
            return;
        }
        state.textContent = ready.has(lang) ? 'Reading the page…' : loading(lang);
        const id = last + 1;
        const reply = await send({ language: lang, page, question });
        if (!('error' in reply)) ready.add(lang);
        if (id !== last) return; // a newer question was asked meanwhile: this answer is stale
        if ('error' in reply) return failed();
        if (!('answer' in reply)) return;
        const { answer, sentence, ms } = reply;
        const time = ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
        let what: string;
        if (answer.answered) {
            answerBox.textContent = sentence;
            const p = answer.verdict ? answer.choice!.probabilities[answer.verdict] : null;
            const label = answer.verdict ? `${answer.verdict} · ${p!.toFixed(2)}` : 'quoted';
            drawFound(page, answer.passage.start, answer.passage.end, label);
            what = answer.verdict ? `${answer.verdict}, sure at ${p!.toFixed(2)}` : 'a quote, no yes or no';
        } else {
            hint(answerBox, 'Nothing: the model did not find it on the page, and stays silent rather than guess.');
            hint(foundBox, 'No passage quoted.');
            what = 'silent';
        }
        const cut = answer.truncated ? ' · the end of the page was not read' : '';
        state.textContent = `${what} · ${time} · ${size}, ${NAMES[lang]} · measured in this tab${cut}`;
        if (figure) figure.textContent = time;
    };

    const questionChips = (questions: string[]) => {
        questionRow.replaceChildren(
            ...questions.map((q) => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'ex';
                const text = document.createElement('span');
                text.className = 'ex-text';
                text.textContent = q;
                chip.append(text);
                chip.addEventListener('click', () => {
                    questionField.value = q;
                    void ask();
                });
                return chip;
            }),
        );
    };

    /** Puts an example product in the field, with its language and its questions, and asks the first. */
    const pick = (button: HTMLButtonElement) => {
        pageField.value = button.dataset.page ?? '';
        const lang = button.dataset.lang as Language;
        for (const r of radios) r.checked = r.value === lang;
        const questions: string[] = JSON.parse(button.dataset.questions ?? '[]');
        questionChips(questions);
        questionField.value = questions[0] ?? '';
        void ask();
    };

    for (const button of section.querySelectorAll<HTMLButtonElement>('.ex[data-page]')) {
        button.addEventListener('click', () => pick(button));
    }
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        void ask();
    });
    // An edited page makes the marked passage point at the wrong place: the answer goes until asked again.
    pageField.addEventListener('input', () => {
        clear();
        state.textContent = `${size} · ask again to read the page as it is now`;
    });
    for (const r of radios) r.addEventListener('change', () => void ask());

    // The page arrives with the first example in the fields (the markup puts it there, so a
    // reader without scripts sees it too); its questions are drawn now, and it is asked as soon
    // as its language's model is loaded, which starts with the page: the visitor sees an answer
    // before typing anything, as on the other model pages.
    const first = section.querySelector<HTMLButtonElement>('.ex[data-page]');
    if (first && pageField.value === first.dataset.page) questionChips(JSON.parse(first.dataset.questions ?? '[]'));
    clear();
    const arrival = language();
    state.textContent = loading(arrival);
    const loadId = last + 1;
    send({ language: arrival }).then((reply) => {
        if ('error' in reply) return failed();
        ready.add(arrival);
        // Asked only if the visitor asked nothing meanwhile: a question sent while the model was
        // loading is already queued behind the load, and answers on its own.
        if (last === loadId) void ask();
        if (location.hash === '#demo') questionField.focus({ preventScroll: true });
    });
}
