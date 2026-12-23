/**
 * The thirty-six cases of `run.mjs`. A case does its gestures and notes what it finds; it judges
 * nothing. `query` sets the page: `two` chats, `nomanager` (nothing saved), and in React `strict`
 * (StrictMode) or `parent` (the messages live in the parent's state).
 */
const js = JSON.stringify;
const REACT = ['react'];

/** Until the page says so, or 2.5 s: whether it did is part of what a case notes. */
async function until(page, test, ms = 2500) {
    const end = Date.now() + ms;
    for (;;) {
        if (await page.evaluate(test).catch(() => false)) return true;
        if (Date.now() > end) return false;
        await page.waitForTimeout(25);
    }
}
const pause = (page, ms = 200) => page.waitForTimeout(ms);
const send = (page, words, chat = 'A') => page.evaluate(`fire(${chat}, 'aparte-send', { content: ${js(words)} })`);
const stop = (page, chat = 'A') => page.evaluate(`fire(${chat}, 'aparte-abort')`);
const asked = (page, n, ms) => until(page, `calls.length === ${n}`, ms);
const open = (page, id, chat) => page.evaluate(`openIn(${js(id)}${chat ? `, ${chat}` : ''})`);
const closePage = async (page) => { await page.goto('about:blank'); await page.close(); };

/** The first question, and the start of its reply. */
async function begin(page, reply) {
    await send(page, 'qa');
    await asked(page, 1);
    if (reply) {
        await page.evaluate(`calls[0].text(${js(reply)})`);
        await until(page, `text(A) === ${js(reply.trim())}`);
    }
}
/** The first question, answered by a call that needs a yes. */
async function beginApproval(page, before = '') {
    await begin(page);
    await page.evaluate(`${before ? `calls[0].text(${js(before)}); ` : ''}calls[0].tool('t1', 1); calls[0].done()`);
    await until(page, 'approve().length === 1');
}
const reply = async (page, at, words, ms) => { await page.evaluate(`calls.at(${at})?.text(${js(words)}); calls.at(${at})?.done()`); await pause(page, ms); };
/** The `n`th turn, whole. */
async function turn(page, n, question, words) {
    await send(page, question);
    await asked(page, n);
    await reply(page, n - 1, `${words} `, 150);
}
async function retry(page, n, words) {
    await page.evaluate(`fire(A, 'aparte-retry', { messageId: lastId() })`);
    await asked(page, n);
    await reply(page, n - 1, `${words} `, 150);
}
/** A parent that takes messages out of its list, then a third turn. */
const parentRemoves = (change) => ({
    kits: REACT, query: 'parent&nomanager',
    async run({ open: page_, note }) {
        const page = await page_();
        await turn(page, 1, 'q1', 'r1');
        await turn(page, 2, 'q2', 'r2');
        await page.evaluate(`setList((m) => ${change})`);
        await pause(page, 150);
        note('left', await page.evaluate('texts()'));
        await turn(page, 3, 'q3', 'r3');
        note('the list', await page.evaluate('list.map((m) => m.segments?.[0]?.content?.trim() ?? m.content)'));
        note('the request', await page.evaluate('calls[2].asked'));
    },
});

export const CASES = {
    '01 two chats, two replies, one stopped': { query: 'two&nomanager', async run(t) {
        const page = await t.open();
        await send(page, 'qa'); await asked(page, 1);
        await send(page, 'qb', 'B');
        t.note('two requests', await asked(page, 2));
        await page.evaluate(`calls[0].text('one '); calls[1]?.text('two ')`);
        await until(page, `text(A) === 'one' && text(B) === 'two'`);
        await stop(page); await pause(page, 100);
        await page.evaluate(`calls[1]?.text('more')`);
        await until(page, `text(B) === 'two more'`, 800);
        t.note('A [text, cut, streaming]', await page.evaluate('[text(A), calls[0].cut, streaming(A)]'));
        t.note('B', await page.evaluate('[text(B), calls[1]?.cut, streaming(B)]'));
        await page.evaluate('calls[1]?.done()'); await pause(page, 150);
        t.note('B over [streaming, bubbles in A, in B]', await page.evaluate('[streaming(B), bubbles(A).length, bubbles(B).length]'));
        t.note('events', await page.evaluate(`said.map(([name, id]) => name + (id === B ? ' B' : ' A'))`));
    } },
    '02 two chats, two approvals': { query: 'two&nomanager', async run(t) {
        const page = await t.open();
        await send(page, 'qa'); await send(page, 'qb', 'B'); await asked(page, 2);
        await page.evaluate(`calls[0].tool('t1', 1); calls[0].done(); calls[1].tool('t1', 2); calls[1].done()`);
        t.note('two questions', await until(page, 'approve(A).length === 1 && approve(B).length === 1'));
        await page.evaluate('approve(B)[0]?.click()'); await pause(page);
        t.note('yes in B [ran, asked in A, in B, requests]', await page.evaluate('[ran, approve(A).length, approve(B).length, calls.length]'));
        await page.evaluate('approve(A)[0]?.click()'); await pause(page);
        t.note('yes in A [ran, requests]', await page.evaluate('[ran, calls.length]'));
    } },
    '03 a conversation left during its reply, another one written': { async run(t) {
        const page = await t.open();
        await begin(page, 'Start '); await pause(page, 300);
        const id = await page.evaluate('savedId()');
        await open(page, null); await pause(page, 150);
        t.note('the new one [bubbles, streaming]', await page.evaluate('[bubbles().length, streaming()]'));
        await send(page, 'qb'); await asked(page, 2);
        await page.evaluate(`calls[0].text('end of A.'); calls[1].text('reply B')`);
        await until(page, `text() === 'reply B'`);
        t.note('on screen', await page.evaluate('[text(), bubbles().length, streaming()]'));
        await page.evaluate('calls[0].done()'); await pause(page, 150);
        t.note('still streaming', await page.evaluate('streaming()'));
        await page.evaluate('calls[1].done()'); await pause(page, 400);
        t.note('the first was cut', await page.evaluate('calls[0].cut'));
        t.note('disk', await page.evaluate('disk()'));
        await open(page, id); await pause(page);
        t.note('back [text, bubbles, streaming]', await page.evaluate('[text(), bubbles().length, streaming()]'));
    } },
    '04 a conversation left during its reply, then deleted': { async run(t) {
        const page = await t.open();
        await begin(page, 'Start '); await pause(page, 400);
        const id = await page.evaluate('savedId()');
        await open(page, null); await pause(page, 150);
        await page.evaluate(`manager.delete(${js(id)})`); await pause(page, 100);
        await reply(page, 0, 'x', 300);
        t.note('cut', await page.evaluate('calls[0].cut'));
        t.note('disk', await page.evaluate('disk()'));
    } },
    '05 left during an approval, and back': { async run(t) {
        const page = await t.open();
        await beginApproval(page); await pause(page, 300);
        const id = await page.evaluate('savedId()');
        await open(page, null); await pause(page);
        t.note('elsewhere [bubbles, questions, streaming]', await page.evaluate('[bubbles().length, approve().length, streaming()]'));
        t.note('disk', await page.evaluate('disk()'));
        await open(page, id);
        t.note('asked again', await until(page, 'approve().length === 1', 1200));
        t.note('row', await page.evaluate('rows()'));
        await page.evaluate('approve()[0]?.click()'); await pause(page, 300);
        t.note('ran', await page.evaluate('ran'));
        t.note('requests', await page.evaluate('calls.length'));
        await page.evaluate(`calls[1]?.text('over'); calls[1]?.done()`); await pause(page, 400);
        t.note('at the end [text, streaming, row]', await page.evaluate('[text(), streaming(), rows()]'));
        t.note('disk at the end', await page.evaluate('disk()'));
    } },
    '06 an approval asked while another conversation is read': { async run(t) {
        const page = await t.open();
        await begin(page, 'I pay '); await pause(page, 400);
        const id = await page.evaluate('savedId()');
        await open(page, null); await pause(page);
        await page.evaluate(`calls[0].tool('t1', 1); calls[0].done()`); await pause(page, 300);
        t.note('asked in the other', await page.evaluate('approve().length'));
        t.note('disk', await page.evaluate('disk()'));
        await send(page, 'qb'); await pause(page);
        await page.evaluate(`calls[1]?.text('B'); calls[1]?.done()`); await pause(page);
        t.note('the other [text, streaming]', await page.evaluate('[text(), streaming()]'));
        await open(page, id);
        t.note('asked on coming back', await until(page, 'approve().length === 1', 1000));
        await page.evaluate('approve()[0]?.click()'); await pause(page, 300);
        t.note('ran', await page.evaluate('ran'));
        await page.evaluate(`calls[2]?.text('over'); calls[2]?.done()`); await pause(page, 400);
        t.note('at the end [text, streaming, row]', await page.evaluate('[text(), streaming(), rows()]'));
        t.note('disk at the end', await page.evaluate('disk()'));
    } },
    '07 a parent that writes, retries, changes version, empties': { kits: REACT, query: 'strict&parent&nomanager', async run(t) {
        const page = await t.open();
        await send(page, 'q1');
        t.note('one request', await asked(page, 1));
        await page.evaluate(`calls[0].text('one ')`); await until(page, `text() === 'one'`);
        await page.evaluate(`setList((m) => m.map((x) => (x.role === 'user' ? { ...x, metadata: { note: 1 } } : x)))`); await pause(page, 80);
        await page.evaluate(`calls[0].text('two')`); await until(page, `text() === 'one two'`, 800);
        t.note('after the note', await page.evaluate('[text(), list.map((m) => m.metadata?.note ?? 0)]'));
        await page.evaluate('calls[0].done()'); await pause(page, 150);
        await page.evaluate(`fire(A, 'aparte-retry', { messageId: lastId() })`); await asked(page, 2);
        await reply(page, 1, 'again');
        t.note('retried', await page.evaluate('versions()'));
        await page.evaluate(`bubbles().at(-1).querySelector('.aparte-branch-prev')?.click()`); await pause(page, 150);
        t.note('the first version [screen, list]', await page.evaluate('[text(), list.at(-1)?.segments?.[0]?.content]'));
        await send(page, 'q2'); await asked(page, 3);
        t.note('the request', await page.evaluate('calls[2].asked'));
        await page.evaluate(`calls[2].text('x')`); await pause(page, 100);
        await page.evaluate('setList([])'); await pause(page, 100);
        await reply(page, 2, 'y');
        t.note('emptied during a reply [bubbles, list, streaming]', await page.evaluate('[bubbles().length, list.length, streaming()]'));
    } },
    '08 a parent that hides a message': { kits: REACT, query: 'strict&parent&nomanager', async run(t) {
        const page = await t.open();
        await send(page, 'q1'); await asked(page, 1); await reply(page, 0, 'r1');
        await page.evaluate(`filter((m) => m.role === 'user' && m.content === 'q1')`); await pause(page);
        t.note('hidden [bubbles, list]', await page.evaluate('[bubbles().length, list.length]'));
        await send(page, 'q2'); await asked(page, 2); await reply(page, 1, 'r2');
        t.note('the list', await page.evaluate('list.length'));
        t.note('the request', await page.evaluate('calls[1].asked'));
        await page.evaluate('filter(null)'); await pause(page);
        t.note('shown again [bubbles, list]', await page.evaluate('[bubbles().length, list.length]'));
    } },
    '09 Stop during an approval': { async run(t) {
        const page = await t.open();
        await beginApproval(page, 'I pay ');
        const button = await page.evaluateHandle('approve()[0]');
        await stop(page); await pause(page);
        t.note('stopped [questions, streaming, row, ran, requests]', await page.evaluate('[approve().length, streaming(), rows(), ran, calls.length]'));
        await button.evaluate((b) => b?.click()).catch(() => {}); await pause(page, 100);
        t.note('a late yes', await page.evaluate('ran'));
        await pause(page, 300);
        t.note('disk', await page.evaluate('disk()'));
        await send(page, 'q2'); await asked(page, 2);
        t.note('the request', await page.evaluate('calls[1]?.asked.map((m) => m[0])'));
        await page.evaluate(`calls[1]?.text('ok'); calls[1]?.done()`); await pause(page);
        t.note('next [text, streaming]', await page.evaluate('[text(), streaming()]'));
        t.note('events', await page.evaluate('events()'));
    } },
    '10 a message sent by the app during an approval': { async run(t) {
        const page = await t.open();
        await beginApproval(page);
        await send(page, 'q2'); await pause(page, 300);
        t.note('sent [questions, requests, row, ran]', await page.evaluate('[approve().length, calls.length, rows(), ran]'));
        await page.evaluate(`calls[1]?.text('ok'); calls[1]?.done()`); await pause(page, 400);
        t.note('at the end [texts, streaming, row]', await page.evaluate('[texts(), streaming(), rows()]'));
        t.note('disk', await page.evaluate('disk()'));
    } },
    '11 a page closed during a reply': { async run(t) {
        const page = await t.open();
        await begin(page, 'Half a reply');
        await closePage(page);
        const again = await t.open();
        t.note('disk', await again.evaluate('disk()'));
        await open(again, await again.evaluate('savedId()')); await pause(again, 250);
        t.note('reopened [bubbles, text, streaming, busy]', await again.evaluate(`[bubbles().length, text(), streaming(), bubbles().at(-1)?.querySelector('[aria-busy=true]') != null]`));
    } },
    '12 a page closed during a reply that left the screen': { async run(t) {
        const page = await t.open();
        await begin(page, 'One '); await pause(page, 300);
        await open(page, null); await pause(page, 150);
        await page.evaluate(`calls[0].text('two three')`); await pause(page, 1500);
        await closePage(page);
        t.note('disk', await (await t.open()).evaluate('disk()'));
    } },
    '13 a reload during an approval': { async run(t) {
        const page = await t.open();
        await beginApproval(page, 'I pay ');
        await closePage(page);
        const again = await t.open();
        t.note('disk', await again.evaluate('disk()'));
        await open(again, await again.evaluate('savedId()'));
        t.note('asked again', await until(again, 'approve().length === 1', 1200));
        t.note('row', await again.evaluate('rows()'));
        await again.evaluate('approve()[0]?.click()'); await pause(again, 300);
        t.note('[ran, requests]', await again.evaluate('[ran, calls.length]'));
        await again.evaluate(`calls[0]?.text('over'); calls[0]?.done()`); await pause(again, 500);
        t.note('at the end [bubbles, text, streaming, row]', await again.evaluate('[bubbles().length, text(), streaming(), rows()]'));
        t.note('disk at the end', await again.evaluate('disk()'));
    } },
    '14 a chat taken off the page during its reply': { async run(t) {
        const page = await t.open();
        await begin(page, 'One ');
        await page.evaluate('unmount()'); await pause(page, 100);
        t.note('cut', await page.evaluate('calls[0].cut'));
        await reply(page, 0, 'two', 300);
        t.note('events', await page.evaluate('events()'));
        t.note('disk', await page.evaluate('disk()'));
        if (t.kit !== 'react') return;
        await page.evaluate('mount()'); await pause(page, 150);
        await page.evaluate('names()');
        const before = await page.evaluate('calls.length');
        await send(page, 'q2'); await asked(page, before + 1, 800);
        await reply(page, -1, 'new', 150);
        t.note('back on the page [bubbles, text, streaming]', await page.evaluate('[bubbles().length, text(), streaming()]'));
    } },
    '15 two clients, one chat': { query: 'nomanager', async run(t) {
        const page = await t.open();
        await page.evaluate('new client.constructor().start()');
        await send(page, 'qa'); await pause(page, 300);
        t.note('requests', await page.evaluate('calls.length'));
        await page.evaluate(`calls.forEach((c, i) => { c.text('r' + i); c.done(); })`); await pause(page);
        t.note('[bubbles, streaming]', await page.evaluate('[bubbles().length, streaming()]'));
    } },
    '16 a retry during the reply': { async run(t) {
        const page = await t.open();
        await begin(page, 'old');
        await page.evaluate(`fire(A, 'aparte-retry', { messageId: lastId() })`); await asked(page, 2);
        await page.evaluate(`calls[1]?.text('new'); calls[1]?.done()`); await pause(page, 500);
        t.note('[bubbles, text, streaming, first cut]', await page.evaluate('[bubbles().length, text(), streaming(), calls[0].cut]'));
        t.note('disk', await page.evaluate('disk()'));
    } },
    '17 a parent that deletes the first message': { kits: REACT, query: 'strict&parent&nomanager', async run(t) {
        const page = await t.open();
        await send(page, 'q1'); await asked(page, 1); await reply(page, 0, 'r1 ');
        await page.evaluate('setList((m) => m.slice(1))'); await pause(page);
        t.note('deleted [bubbles, list]', await page.evaluate('[bubbles().length, list.length]'));
        await send(page, 'q2'); await asked(page, 2); await reply(page, 1, 'r2 ');
        t.note('next [bubbles, list]', await page.evaluate('[bubbles().length, list.length]'));
        t.note('the request', await page.evaluate('calls[1].asked'));
    } },
    '18 a parent that adds a message during a reply': { kits: REACT, query: 'strict&parent&nomanager', async run(t) {
        const page = await t.open();
        await begin(page, 'one ');
        await page.evaluate(`setList((m) => [...m, { id: 'x', role: 'user', content: 'aside', timestamp: 9 }])`); await pause(page, 100);
        await reply(page, 0, 'two ');
        t.note('screen', await page.evaluate('texts()'));
        t.note('the list', await page.evaluate('list.map((m) => m.segments?.[0]?.content ?? m.content)'));
        t.note('streaming', await page.evaluate('streaming()'));
    } },
    '19 a parent that marks the reply being written': { kits: REACT, query: 'parent&nomanager', async run(t) {
        const page = await t.open();
        await begin(page, 'one ');
        await page.evaluate(`setList((m) => m.map((x) => (x.role === 'assistant' ? { ...x, metadata: { pin: 1 } } : x)))`); await pause(page, 60);
        await reply(page, 0, 'two ');
        t.note('screen', await page.evaluate('text()'));
        t.note('the mark', await page.evaluate('list.at(-1).metadata?.pin ?? 0'));
    } },
    '20 StrictMode, two conversations replying': { kits: REACT, query: 'strict', async run(t) {
        const page = await t.open();
        await begin(page, 'Start '); await pause(page, 300);
        const id = await page.evaluate('savedId()');
        await open(page, null); await pause(page, 150);
        await send(page, 'qb'); await asked(page, 2);
        await page.evaluate(`calls[0].text('more '); calls[1].text('reply ')`); await until(page, `text() === 'reply'`);
        await stop(page); await pause(page, 150);
        t.note('Stop [cut, streaming]', await page.evaluate('[calls.map((c) => c.cut), streaming()]'));
        await reply(page, 0, 'end ', 400);
        t.note('disk', await page.evaluate('disk()'));
        await open(page, id); await pause(page);
        t.note('back [text, bubbles, streaming]', await page.evaluate('[text(), bubbles().length, streaming()]'));
    } },
    '21 left during its reply, opened in the other chat': { kits: REACT, query: 'two', async run(t) {
        const page = await t.open();
        await begin(page, 'Start '); await pause(page, 300);
        const id = await page.evaluate('savedId()');
        await open(page, null, 'A'); await pause(page, 150);
        await open(page, id, 'B'); await pause(page);
        t.note('in the other [text, bubbles, streaming]', await page.evaluate('[text(B), bubbles(B).length, streaming(B)]'));
        await send(page, 'q2', 'B'); await pause(page, 150);
        await page.evaluate(`calls[1]?.text('r2 '); calls[1]?.done()`); await pause(page, 300);
        t.note('disk', await page.evaluate('disk()'));
        await reply(page, 0, 'end ', 500);
        t.note('disk at the end', await page.evaluate('disk()'));
        t.note('the other at the end', await page.evaluate('texts(B)'));
    } },
    '22 left during its reply, then the chat unmounted': { kits: REACT, async run(t) {
        const page = await t.open();
        await begin(page, 'Start '); await pause(page, 300);
        const id = await page.evaluate('savedId()');
        await open(page, null); await pause(page, 150);
        await page.evaluate('unmount()'); await pause(page, 100);
        await reply(page, 0, 'end ', 400);
        t.note('cut', await page.evaluate('calls[0].cut'));
        t.note('disk', await page.evaluate('disk()'));
        await page.evaluate('mount()'); await pause(page, 150);
        await open(page, id); await pause(page);
        t.note('back on the page [text, bubbles, streaming]', await page.evaluate('[text(), bubbles().length, streaming()]'));
    } },
    '23 left, back during the reply, then the page closed': { kits: REACT, async run(t) {
        const page = await t.open();
        await begin(page, 'one '); await pause(page, 300);
        const id = await page.evaluate('savedId()');
        await open(page, null); await pause(page, 150);
        await page.evaluate(`calls[0].text('two ')`);
        await open(page, id); await pause(page, 150);
        await page.evaluate(`calls[0].text('three ')`); await pause(page, 100);
        t.note('[text, streaming]', await page.evaluate('[text(), streaming()]'));
        await closePage(page);
        t.note('disk', await (await t.open()).evaluate('disk()'));
    } },
    '24 a reply cut short, then continued': { async run(t) {
        const page = await t.open();
        await begin(page);
        await page.evaluate(`calls[0].text('one '); calls[0].length()`); await pause(page, 400);
        await page.evaluate(`fire(A, 'aparte-continue', { messageId: lastId() })`);
        t.note('asked', await asked(page, 2, 800));
        await page.evaluate(`calls[1]?.text('two '); calls[1]?.done()`); await pause(page, 500);
        t.note('screen', await page.evaluate('text()'));
        t.note('disk', await page.evaluate('disk()'));
    } },
    '25 a question edited during an approval': { async run(t) {
        const page = await t.open();
        await beginApproval(page);
        await page.evaluate(`fire(A, 'aparte-edit', { messageId: bubbles()[0].getAttribute('message-id'), content: 'corrected' })`); await pause(page, 300);
        t.note('edited [questions, requests, bubbles, ran]', await page.evaluate('[approve().length, calls.length, bubbles().length, ran]'));
        await page.evaluate(`calls[1]?.text('ok '); calls[1]?.done()`); await pause(page, 400);
        t.note('at the end [texts, streaming]', await page.evaluate('[texts(), streaming()]'));
        t.note('disk', await page.evaluate('disk()'));
    } },
    '26 a parent that takes out the first message': parentRemoves('m.slice(1)'),
    '27 a parent that takes out a pair in the middle': parentRemoves('[...m.slice(0, 1), ...m.slice(3)]'),
    '28 a parent that takes out the last pair': parentRemoves('m.slice(0, 2)'),
    '29 a parent that keeps the last two': parentRemoves('m.slice(-2)'),
    '30 a parent that empties its list': parentRemoves('[]'),
    '31 Stop while a key is read': { query: 'nomanager', async run(t) {
        const page = await t.open();
        await page.evaluate(`client.stop(); client = new client.constructor({ keyResolver: () => new Promise((give) => { window.key = give; }) }); client.start()`);
        await send(page, 'qa'); await until(page, 'window.key', 800);
        t.note('the key was asked for', await page.evaluate('Boolean(window.key)'));
        await stop(page);
        await page.evaluate(`key?.('k')`); await pause(page);
        t.note('requests', await page.evaluate('calls.length'));
        t.note('[bubbles, streaming, events]', await page.evaluate('[bubbles().length, streaming(), events()]'));
    } },
    '32 spaces sent by the app': { query: 'nomanager', async run(t) {
        const page = await t.open();
        await send(page, '   '); await pause(page);
        t.note('requests', await page.evaluate('calls.length'));
    } },
    '33 a provider nobody registered': { query: 'nomanager', async run(t) {
        const page = await t.open();
        await page.evaluate(`fire(A, 'aparte-send', { content: 'x', providerId: 'unknown' })`); await pause(page, 300);
        t.note('[bubbles, streaming, requests, error cards, events]', await page.evaluate(`[bubbles().length, streaming(), calls.length, document.querySelectorAll('.aparte-segment-error').length, events()]`));
    } },
    '34 versions, then the parent takes out their question': { kits: REACT, query: 'parent&nomanager', async run(t) {
        const page = await t.open();
        await turn(page, 1, 'q1', 'r1'); await retry(page, 2, 'r1b');
        await page.evaluate('setList((m) => m.slice(1))'); await pause(page, 150);
        t.note('left', await page.evaluate('versions()'));
        await turn(page, 3, 'q2', 'r2');
        t.note('next', await page.evaluate('versions()'));
    } },
    '35 versions, hidden by the parent and shown again': { kits: REACT, query: 'parent&nomanager', async run(t) {
        const page = await t.open();
        await turn(page, 1, 'q1', 'r1'); await retry(page, 2, 'r1b');
        await page.evaluate(`filter((m) => m.role === 'assistant')`); await pause(page, 150);
        t.note('hidden', await page.evaluate('versions()'));
        await page.evaluate('filter(null)'); await pause(page, 150);
        t.note('shown', await page.evaluate('versions()'));
        await page.evaluate(`bubbles().at(-1).querySelector('.aparte-branch-prev')?.click()`); await pause(page, 150);
        t.note('the first version', await page.evaluate('versions()'));
    } },
    '36 undo: the parent puts an older list back': { kits: REACT, query: 'parent&nomanager', async run(t) {
        const page = await t.open();
        await turn(page, 1, 'q1', 'r1');
        await page.evaluate('window.before = list');
        await turn(page, 2, 'q2', 'r2');
        await page.evaluate('setList(before)'); await pause(page, 150);
        t.note('undone', await page.evaluate('versions()'));
        await turn(page, 3, 'q3', 'r3');
        t.note('next', await page.evaluate('versions()'));
        t.note('the request', await page.evaluate('calls[2].asked'));
    } },
};
