/**
 * A tool the model asks again and again until some work ends (`job_status`) gives the same answer each
 * time. Its own `maxTurns` says how long that may last: the loop does not take it for a model that repeats itself.
 */
import { expect, it } from 'vitest';
import { runStreamAgent } from '../stream-run';
import { ask, done, recorder, scripted, text, toolUse, type ScriptStep } from './sub-agent-script';

async function poll(own: { maxTurns?: number }, others: string[] = []) {
    const { events, emitter } = recorder();
    const step: ScriptStep[] = [toolUse('c', 'job_status', { job: 7 }), ...others.map((name) => toolUse(`c-${name}`, name)), done];
    const { transportCall, requests } = scripted({ m: [step, step, step, step, step, step, [text('The job is finished.'), done]] });
    let asked = 0;
    await runStreamAgent({
        messageId: 'r', baseRequest: ask('m') as never, transportCall, emitter, signal: new AbortController().signal, maxTurns: 40,
        toolConfigLookup: (name) => (name === 'job_status' ? own : {}),
        toolLookup: (name) => async () => ({ content: name !== 'job_status' ? 'x' : ++asked < 6 ? 'running' : 'finished' }),
    });
    return { asked, requests: requests.length, words: events.flatMap((e) => (e.type === 'text-delta' ? [e.delta] : [])).join(''), limits: events.flatMap((e) => (e.type === 'turn-limit-exceeded' ? [`${e.scope} ${e.reason ?? ''}`.trim()] : [])) };
}

it('with a limit of its own, it is asked until the work ends', async () => {
    expect(await poll({ maxTurns: 40 })).toEqual({ asked: 6, requests: 7, words: 'The job is finished.', limits: [] });
    // Beside a tool that has none: the step is still a wait.
    expect(await poll({ maxTurns: 40 }, ['look'])).toMatchObject({ asked: 6, limits: [] });
});
it('without one, three times is a model that repeats itself, as before', async () => {
    expect(await poll({})).toMatchObject({ asked: 3, limits: expect.arrayContaining(['global repeat']) });
});
it('its own limit still ends it', async () => {
    const { asked, limits } = await poll({ maxTurns: 4 });
    expect(asked).toBe(4);
    expect(limits).toEqual(['tool']);
});
