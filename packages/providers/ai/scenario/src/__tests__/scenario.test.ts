import { describe, it, expect, vi } from 'vitest';
import type { AparteChatRequest, AparteStreamEvent } from '@aparte/core';
import { createScenarioProvider, defaultMatch, playTurn } from '../index.js';
import { showcase } from '../showcase.js';

const request = (...messages: AparteChatRequest['messages']): AparteChatRequest => ({ modelId: 'scripted', messages });
const user = (content: string): AparteChatRequest['messages'][number] => ({ role: 'user', content });

async function drain(stream: ReadableStream<AparteStreamEvent>): Promise<AparteStreamEvent[]> {
    const reader = stream.getReader();
    const out: AparteStreamEvent[] = [];
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return out;
        out.push(value);
    }
}

const text = (events: AparteStreamEvent[]): string => events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('');

async function reply(provider: ReturnType<typeof createScenarioProvider>, req: AparteChatRequest, signal?: AbortSignal): Promise<AparteStreamEvent[]> {
    const response = await provider.chat!(req, undefined, { providerId: provider.id, signal });
    return drain(response as ReadableStream<AparteStreamEvent>);
}

describe('a match() that returns no key', () => {
    it('says so in the console, naming what it got and the keys it knows — instead of an empty turn in silence', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const provider = createScenarioProvider({
            scenarios: { greet: 'hi', bye: 'bye' },
            // The easy slip: the scenario OBJECT, where the loop needs its key.
            match: (_req, scenarios) => scenarios['greet'] as never,
            pacing: 'instant',
        });
        expect(text(await reply(provider, request(user('hello'))))).toBe('');
        expect(warn).toHaveBeenCalledOnce();
        const said = String(warn.mock.calls[0]?.[0]);
        expect(said).toContain('match() returned a object');
        expect(said).toContain('"greet", "bye"');
        warn.mockRestore();
    });

    it('a key the scenarios do not have is named too', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const provider = createScenarioProvider({ scenarios: { greet: 'hi' }, match: () => 'nope', pacing: 'instant' });
        await reply(provider, request(user('hello')));
        expect(String(warn.mock.calls[0]?.[0])).toContain('match() returned "nope"');
        warn.mockRestore();
    });
});

describe('turns mode', () => {
    it('answers calls in order and repeats the last one', async () => {
        const provider = createScenarioProvider({ turns: ['one', 'two'], pacing: 'instant' });
        expect(text(await reply(provider, request(user('a'))))).toBe('one');
        expect(text(await reply(provider, request(user('b'))))).toBe('two');
        expect(text(await reply(provider, request(user('c'))))).toBe('two');
    });

    it('ends every turn with done and an estimated usage', async () => {
        const provider = createScenarioProvider({ turns: ['twelve chars'], pacing: 'instant' });
        const events = await reply(provider, request(user('four')));
        const done = events[events.length - 1] as { type: 'done'; usage: { inputTokens: number; outputTokens: number; totalTokens: number } };
        expect(done.type).toBe('done');
        expect(done.usage.outputTokens).toBe(3);
        expect(done.usage.inputTokens).toBe(1);
        expect(done.usage.totalTokens).toBe(4);
    });

    it('a usage step that overrides one part moves the total with it, unless it sets the total too', async () => {
        type Done = { type: 'done'; usage: { inputTokens: number; outputTokens: number; totalTokens: number } };
        const partial = createScenarioProvider({ turns: [[{ text: 'twelve chars' }, { usage: { inputTokens: 900 } }]], pacing: 'instant' });
        const a = (await reply(partial, request(user('four')))).at(-1) as Done;
        expect(a.usage.inputTokens).toBe(900);
        expect(a.usage.totalTokens, 'the context gauge reads the total first').toBe(903);

        const explicit = createScenarioProvider({ turns: [[{ text: 'twelve chars' }, { usage: { inputTokens: 900, totalTokens: 1000 } }]], pacing: 'instant' });
        const b = (await reply(explicit, request(user('four')))).at(-1) as Done;
        expect(b.usage.totalTokens).toBe(1000);
    });
});

describe('pacing', () => {
    it('streams text in chunks of the configured size, in order', async () => {
        const events = await drain(playTurn('abcdefghijk', request(user('x')), { chunk: 5, delay: 0 }));
        const deltas = events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta);
        expect(deltas).toEqual(['abcde', 'fghij', 'k']);
    });

    it('stops streaming when the signal aborts, and reports no done', async () => {
        const controller = new AbortController();
        const stream = playTurn('a'.repeat(200), request(user('x')), { chunk: 10, delay: 5 }, controller.signal);
        const reader = stream.getReader();
        const first = await reader.read();
        expect(first.value).toEqual({ type: 'text', delta: 'a'.repeat(10) });
        controller.abort();
        const rest: AparteStreamEvent[] = [];
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            rest.push(value);
        }
        expect(rest.some((e) => e.type === 'done')).toBe(false);
        expect(rest.length).toBeLessThan(19);
    });
});

describe('steps', () => {
    it('plays thinking, a tool call and a usage override', async () => {
        const events = await drain(playTurn([
            { thinking: 'hm' },
            { text: 'Checking.' },
            { tool: 'get_weather', input: { city: 'Lille' }, id: 'call_1' },
            { usage: { outputTokens: 99 } },
        ], request(user('weather?')), 'instant'));
        expect(events.map((e) => e.type)).toEqual(['thinking', 'text', 'tool_use', 'done']);
        expect(events[2]).toEqual({ type: 'tool_use', id: 'call_1', name: 'get_weather', input: { city: 'Lille' } });
        expect((events[3] as { usage: { outputTokens: number } }).usage.outputTokens).toBe(99);
    });

    it('a finishReason step sets it on the done event, and a turn without one reports none', async () => {
        const cut = await drain(playTurn([{ text: 'Half an ans' }, { finishReason: 'length' }], request(user('x')), 'instant'));
        expect(cut.at(-1)).toMatchObject({ type: 'done', finishReason: 'length' });
        const plain = await drain(playTurn('whole answer', request(user('x')), 'instant'));
        expect(plain.at(-1)).not.toHaveProperty('finishReason');
    });

    it('a sources step enqueues its event at that point of the turn, ahead of the done', async () => {
        const sources = [{ id: 's1', url: 'https://en.wikipedia.org/wiki/Sky', title: 'Sky' }];
        const citations = [{ start: 0, end: 7, sources: ['s1'] }];
        const events = await drain(playTurn([
            { thinking: 'hm' },
            { text: 'Blue is' },
            { sources, citations },
            { text: ' common.' },
            { sources: [{ id: 's2', title: 'A book' }] },
        ], request(user('x')), 'instant'));
        expect(events.map((e) => e.type)).toEqual(['thinking', 'text', 'sources', 'text', 'sources', 'done']);
        expect(events[2]).toEqual({ type: 'sources', sources, citations });
        // Without `citations`, the event carries none: the key is not there at all.
        expect(events[4]).toEqual({ type: 'sources', sources: [{ id: 's2', title: 'A book' }] });
        expect(events[4]).not.toHaveProperty('citations');
    });

    it('says the code of the error it fails with, so that a failure that passes is one the client asks again', async () => {
        const events = await drain(playTurn([{ error: 'overloaded', code: 'PROVIDER_UNAVAILABLE' }], request(user('x')), 'instant'));
        expect(events).toEqual([{ type: 'error', message: 'overloaded', code: 'PROVIDER_UNAVAILABLE' }]);
        expect(await drain(playTurn([{ error: 'boom' }], request(user('x')), 'instant'))).toEqual([{ type: 'error', message: 'boom' }]);
    });

    it('an error step fails the turn: an error event, then the stream closes without done', async () => {
        const events = await drain(playTurn([{ text: 'so far so good' }, { error: 'boom' }, { text: 'never' }], request(user('x')), 'instant'));
        expect(events.map((e) => e.type)).toEqual(['text', 'error']);
        expect((events[1] as { message: string }).message).toBe('boom');
    });

    it('a bare string is one text step; a tool step without an id gets one', async () => {
        const events = await drain(playTurn([{ tool: 'noop' }], request(user('x')), 'instant'));
        expect((events[0] as { id: string }).id).toMatch(/^scenario_\d+$/);
    });
});

describe('scenarios mode', () => {
    const scenarios = {
        default: 'default reply',
        haiku: { when: /haiku/i, turn: 'a haiku' },
        weather: { when: 'weather', turn: [{ text: 'checking' }, { tool: 'get_weather', input: {}, id: 'w1' }] },
        forecast: { after: 'get_weather', turn: 'cloudy' },
    };

    it('matches the last user message by substring or RegExp, else default', () => {
        const normalized = { default: { turn: 'default reply' }, haiku: scenarios.haiku, weather: { turn: scenarios.weather.turn, when: 'weather' }, forecast: scenarios.forecast };
        expect(defaultMatch(request(user('Write me a HAIKU')), normalized)).toBe('haiku');
        expect(defaultMatch(request(user('What is the Weather like?')), normalized)).toBe('weather');
        expect(defaultMatch(request(user('hello')), normalized)).toBe('default');
    });

    it('routes a tool result to the scenario declared after that tool', async () => {
        const provider = createScenarioProvider({ scenarios, pacing: 'instant' });
        const first = await reply(provider, request(user('weather please')));
        expect(first.map((e) => e.type)).toEqual(['text', 'tool_use', 'done']);
        const second = await reply(provider, request(
            user('weather please'),
            { role: 'assistant', content: '', toolCalls: [{ id: 'w1', name: 'get_weather', input: {} }] },
            { role: 'tool', content: '14 °C', toolCallId: 'w1', toolName: 'get_weather' },
        ));
        expect(text(second)).toBe('cloudy');
    });

    it('routes on the tool message\'s own name when no assistant turn declares the call', async () => {
        // The hand-built history: a host replaying its own log has no envelope to scan.
        const provider = createScenarioProvider({ scenarios, pacing: 'instant' });
        const second = await reply(provider, request(
            user('weather please'),
            { role: 'tool', content: '14 °C', toolCallId: 'w1', toolName: 'get_weather' },
        ));
        expect(text(second)).toBe('cloudy');
    });

    it('routes a tool message that carries no name by the call it answers, in the assistant turn before', async () => {
        // A history built by hand against the shape alone: the message names its call id and
        // nothing else, so the name comes from the assistant turn that declared the call.
        const provider = createScenarioProvider({ scenarios, pacing: 'instant' });
        const second = await reply(provider, request(
            user('weather please'),
            { role: 'assistant', content: '', toolCalls: [{ id: 'w1', name: 'get_weather', input: {} }] },
            { role: 'tool', content: '14 °C', toolCallId: 'w1' },
        ));
        expect(text(second)).toBe('cloudy');
    });

    it('lets a custom match override the rule, and falls back when it declines', async () => {
        const provider = createScenarioProvider({ scenarios, pacing: 'instant', match: (req) => (req.messages.length > 5 ? 'haiku' : undefined) });
        expect(text(await reply(provider, request(user('hello'))))).toBe('default reply');
    });

    it('the showcase preset covers the surface: every entry answers, and its tools have their after', () => {
        const names = Object.keys(showcase);
        expect(names).toContain('default');
        expect(showcase['forecast']!.after).toBe('get_weather');
        expect(showcase['answered']!.after).toBe('ask_user');
        expect(defaultMatch(request(user('Give me a markdown table')), showcase)).toBe('table');
        // Ahead of `code`, whose `when` would otherwise take "a maths example".
        expect(defaultMatch(request(user('Show me a maths example')), showcase)).toBe('math');
        expect(defaultMatch(request(user('Draw a flowchart')), showcase)).toBe('diagram');
        // Ahead of `code` too: "cite an example" is about sources, "the source code" is code.
        expect(defaultMatch(request(user('Why is the sky blue?')), showcase)).toBe('citations');
        expect(defaultMatch(request(user('Cite an example, with sources')), showcase)).toBe('citations');
        expect(defaultMatch(request(user('Show me the source code')), showcase)).toBe('code');
        // The four-tool chain: "ship it" starts it, and each tool it calls is routed —
        // an unrouted one sends the result back through `release`'s own `when` and the
        // conversation loops until maxTurns.
        expect(defaultMatch(request(user('ship it')), showcase)).toBe('release');
        const routed = new Set(Object.values(showcase).map((s) => s.after).filter(Boolean));
        for (const tool of ['search_docs', 'read_file', 'write_file', 'run_command']) {
            expect(routed, `${tool} needs an \`after\` route`).toContain(tool);
        }
    });
});

describe('the showcase answer with sources', () => {
    type Sources = Extract<AparteStreamEvent, { type: 'sources' }>;

    it('streams its text, then three sources and citations that land on the end of each passage', async () => {
        const provider = createScenarioProvider({ scenarios: showcase, pacing: 'instant' });
        const events = await reply(provider, request(user('Why is the sky blue?')));
        expect(events.map((e) => e.type)).toEqual(['text', 'sources', 'done']);
        const streamed = text(events);
        const { sources, citations } = events[1] as Sources;

        expect(sources).toHaveLength(3);
        expect(new Set(sources.map((s) => s.id)).size, 'ids are unique within the reply').toBe(3);
        for (const s of sources) {
            expect(s.url).toMatch(/^https:\/\//);
            expect(s.title).toBeTruthy();
            expect(s.snippet).toBeTruthy();
        }
        expect(sources.map((s) => new URL(s.url!).hostname)).toEqual(['en.wikipedia.org', 'spaceplace.nasa.gov', 'www.britannica.com']);

        // Each chip falls just after a full stop, ending a passage whose text it supports.
        expect(citations).toHaveLength(3);
        for (const c of citations!) {
            expect(c.start).toBeLessThan(c.end);
            expect(c.end).toBeLessThanOrEqual(streamed.length);
            expect(streamed.slice(c.start, c.end)).toMatch(/\.$/);
            for (const id of c.sources) expect(sources.map((s) => s.id)).toContain(id);
        }
        // One passage cites two sources (the "+1"), and the passages do not overlap.
        expect(citations!.map((c) => c.sources.length)).toEqual([2, 1, 1]);
        expect(citations![0]!.start).toBe(0);
        expect(citations![1]!.start).toBeGreaterThanOrEqual(citations![0]!.end);
        expect(citations![2]!.start).toBeGreaterThanOrEqual(citations![1]!.end);
    });
});

describe('the provider', () => {
    it('is local, keyless, and offers one scripted model to the picker', async () => {
        const provider = createScenarioProvider();
        const meta = provider.getMetadata();
        expect(meta.isLocal).toBe(true);
        expect(meta.configSchema?.fields).toEqual([]);
        expect(provider.getModels().map((m) => m.id)).toEqual(['scripted']);
        expect((await provider.fetchModels!()).map((m) => m.id)).toEqual(['scripted']);
        expect(provider.getModels()[0]!.capabilities).toContain('function_calling');
    });

    it('owns its I/O: chat() only, no format-adapter surface', () => {
        const provider = createScenarioProvider();
        expect(typeof provider.chat).toBe('function');
        expect(provider.buildRequest).toBeUndefined();
    });
});
