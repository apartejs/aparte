/**
 * The worker behind the demo on /models/product-reader/. `ask()` is synchronous and takes a few
 * hundred milliseconds on one core (more than a second on a page read in full): on the page's
 * thread it would freeze the field the visitor types in. The package README gives the same
 * advice to anyone who puts the reader in a page; this is that advice, followed.
 *
 * One reader per language, loaded on the first message in that language from the address the
 * page hands in: the site's own copy of the model (scripts/gen-reader-models.mjs), whose SHA-256
 * `loadReader` checks against the package before reading a byte of it.
 */
import { loadReader, type Answer, type Language, type ProductReader } from '@aparte/product-reader';

/** `question` absent: load the language's reader and warm it up, nothing to answer. */
export interface ReaderRequest {
    id: number;
    language: Language;
    url: string;
    page?: string;
    question?: string;
}

export type ReaderReply =
    | { id: number; ready: true }
    | { id: number; answer: Answer; sentence: string | null; ms: number }
    | { id: number; error: string };

const readers = new Map<Language, Promise<ProductReader>>();

function reader(language: Language, url: string): Promise<ProductReader> {
    let loading = readers.get(language);
    if (!loading) {
        loading = loadReader({ language, url }).then((loaded) => {
            // One question before the first measured one: the first pays for setting the engine's
            // buffers up, and the meter reports what a question costs, not what the first one did.
            loaded.ask('A warm-up page.', 'Is it warm?');
            return loaded;
        });
        // A failed download is not cached: the next question in that language tries again.
        loading.catch(() => readers.delete(language));
        readers.set(language, loading);
    }
    return loading;
}

self.onmessage = async ({ data }: MessageEvent<ReaderRequest>) => {
    const { id, language, url, page, question } = data;
    try {
        const loaded = await reader(language, url);
        if (question === undefined) {
            postMessage({ id, ready: true } satisfies ReaderReply);
            return;
        }
        const t0 = performance.now();
        const answer = loaded.ask(page ?? '', question);
        const ms = performance.now() - t0;
        postMessage({ id, answer, sentence: loaded.format(answer), ms } satisfies ReaderReply);
    } catch (error) {
        postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies ReaderReply);
    }
};
