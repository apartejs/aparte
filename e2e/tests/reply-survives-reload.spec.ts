/**
 * A reply being written survives a reload.
 *
 * The conversation controller saves a reply while it streams, and when the page goes away.
 * Without it a reload mid-reply lost everything but the person's message, and a save that
 * did happen mid-stream kept the reply's live `isStreaming`, so the conversation came back
 * as a turn still running: busy, nothing could be retried or sent into it.
 *
 * The stream is HELD: the reload has to land while the reply is still arriving, which a
 * timer cannot promise on a busy runner. Two stores, because the two saves differ in what
 * they can promise: under `?persist` the example writes to sessionStorage, synchronously, so
 * the save made as the page hides is the one the reload reads; under `?idb` it writes to
 * IndexedDB, which a page going away may not let finish, so that test waits for the save the
 * controller makes every 5 s while a reply streams.
 */
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

const LIST = 'aparte-conversation-list';
/** The database the example opens under `?idb` (apps/examples/vanilla/src/shell.ts). */
const IDB_NAME = 'aparte-examples';
const NOTE = '.aparte-finish-note';
const ASKED = 'tell me a story';

/** Whether IndexedDB holds a reply marked interrupted — `@aparte/plugin-storage-idb` keeps the messages in `payloads`. */
const savedInterrupted = (page: Page) => page.evaluate((name) => new Promise<boolean>((resolve) => {
    const open = indexedDB.open(name);
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('payloads')) { db.close(); resolve(false); return; }
        const all = db.transaction('payloads').objectStore('payloads').getAll();
        all.onerror = () => { db.close(); resolve(false); };
        all.onsuccess = () => {
            db.close();
            resolve((all.result as Array<{ messages: Array<{ interrupted?: string }> }>)
                .some((row) => row.messages.some((m) => m.interrupted === 'page')));
        };
    };
}), IDB_NAME);

for (const { store, query, idb } of [
    { store: 'sessionStorage, saved as the page hides', query: '/?persist&fast', idb: false },
    { store: 'IndexedDB, saved while it streams', query: '/?idb&fast', idb: true },
]) {
    test(`a reply cut by a reload comes back as it stood, marked interrupted (${store})`, async ({ page }) => {
        const errors = collectPageErrors(page);
        const mock = await installLlmMock(page, { pace: 40 });
        const chat = new ChatPage(page);
        await page.goto(query);

        // One frame, then nothing until the reload: the text read here is all there will be.
        // The paragraph, not the whole content region, which also holds the status line's words.
        await mock.hold();
        await chat.send(ASKED);
        await mock.release(1);
        const said = chat.lastReply.locator('.aparte-message-content p').first();
        await expect.poll(async () => ((await said.textContent()) ?? '').trim().length, {
            timeout: 15_000, message: 'no text arrived before the reload',
        }).toBeGreaterThan(3);
        const partial = ((await said.textContent()) ?? '').trim();
        // The periodic save has landed: no bet on a write the unload might not let finish.
        if (idb) await expect.poll(() => savedInterrupted(page), { timeout: 15_000, message: 'no save while the reply streamed' }).toBe(true);

        await page.reload();
        await page.locator(LIST).getByText(ASKED).click();

        await expect(chat.bubbles('user')).toHaveCount(1);
        // Said with the failure. Firefox stops the script of a page that is going, wherever it stands: with the
        // write begun, the reply was lost and the question kept, once in a while (what core does about it is
        // held by `a-reply-being-written-survives-the-page-closing.test.ts`).
        const kept = idb ? '' : await page.evaluate((asked) => {
            const rows = JSON.parse(sessionStorage.getItem('aparte-examples:conversations') ?? '[]') as [string, { messages: { role: string; content?: string; interrupted?: string }[] }][];
            return rows.map(([, c]) => c.messages).filter((m) => m[0]?.content === asked).map((m) => m.map((x) => `${x.role} ${x.interrupted ?? ''}`).join(', ')).join(' | ');
        }, ASKED);
        await expect(chat.lastReply.locator('.aparte-message-content p').first(), `kept in the tab: ${kept}`).toHaveText(partial);
        // The note says what happened; the example's local provider can carry the reply on, so
        // the note offers Continue beside it (continue.spec drives it).
        await expect(chat.lastReply.locator(`${NOTE} > span`)).toHaveText('This reply was interrupted.');
        await expect(chat.lastReply.locator(`${NOTE} [data-action="continue"] button`)).toBeVisible();
        await expect(chat.streaming()).toHaveCount(0);

        // Not a turn still running: the next message is answered, and its reply has no note.
        await chat.sendAndSettle('go on', { expect: MOCK_REPLY_MARK });
        await expect(chat.bubbles('assistant')).toHaveCount(2);
        await expect(chat.lastReply.locator(NOTE)).toHaveCount(0);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });
}
