/**
 * The worker behind the demo on /models/product-reader/. `ask()` is synchronous and takes a few
 * hundred milliseconds on one core (more than a second on a page read in full): on the page's
 * thread it would freeze the field the visitor types in. The package README gives the same
 * advice to anyone who puts the reader in a page; this is that advice, followed.
 *
 * One reader per language, from that language's own package — the one a shop of that language
 * installs —, imported and loaded on the first message in that language. Its model file is
 * passed in by URL, the way the package README asks of a bundled app: the bundler copies it as an
 * asset of this site, so the fetch is same-origin, as the CSP requires, and `loadReader` checks
 * its SHA-256 before reading a byte of it. The `?url` imports sit here, in the worker's build, and
 * not in the page: the worker's build also emits the file for the package's own default address,
 * and in the same build the two are one file; split between page and worker, the site shipped
 * each model twice.
 */
import type { Answer, Language, ProductReader } from '@aparte/product-reader-en';
import enModel from '@aparte/product-reader-en/model?url';
import frModel from '@aparte/product-reader-fr/model?url';

const PACKAGES = {
    en: () => import('@aparte/product-reader-en'),
    fr: () => import('@aparte/product-reader-fr'),
} satisfies Record<Language, unknown>;
const MODELS: Record<Language, string> = { en: enModel, fr: frModel };

/** `question` absent: load the language's reader and warm it up, nothing to answer. */
export interface ReaderRequest {
    id: number;
    language: Language;
    page?: string;
    question?: string;
}

export type ReaderReply =
    | { id: number; ready: true }
    | { id: number; answer: Answer; sentence: string | null; ms: number }
    | { id: number; error: string };

const readers = new Map<Language, Promise<ProductReader>>();

function reader(language: Language): Promise<ProductReader> {
    let loading = readers.get(language);
    if (!loading) {
        loading = PACKAGES[language]()
            .then(({ loadReader }) => loadReader({ url: MODELS[language] }))
            .then((loaded) => {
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
    const { id, language, page, question } = data;
    try {
        const loaded = await reader(language);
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
