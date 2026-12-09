/**
 * The worker's logic, as a function of its three seams.
 *
 * `worker.ts` is the two-line shell that binds this to `self`; everything it decides is
 * here, with `post`, `loadTransformers` and `importRunner` injected — so the protocol is
 * tested with fakes where no Worker and no model can load (`worker-host.test.ts`).
 *
 * The protocol (main ⇄ worker):
 *
 *   → init            { transformersUrl? }                      once, first
 *   → prepare         { id, modelId, task?, runner?, dtype?, device? }
 *   → generate        { id, modelId, messages, options, tools?, toolChoice?, task?, runner?, dtype?, device? }
 *   → cancel          { id }
 *   → command         { id, modelId, name, payload, task?, runner?, dtype?, device? }
 *   ← progress        { id, status, file?, progress?, detail? }
 *   ← pipeline-ready  { modelId }                                a runner is up
 *   ← prepare-error   { id, message }
 *   ← gen-event       { id, event }                              text | thinking | tool_use
 *   ← gen-done        { id, usage?, finishReason? }              the host closes; `done` is never forwarded raw
 *   ← gen-error       { id, message }                            emitted or thrown
 *   ← warning         { message }                                once per distinct text
 *   ← command-result  { id, result } | { id, error }
 *
 * One runner is resident at a time, keyed by model AND runner: a switch disposes the
 * previous one first, which is the "one pipeline per tab" rule this package has always
 * kept — a local model is gigabytes, and two of them resident is the failure to avoid.
 */

import type { AparteChatMessage, AparteFinishReason, AparteStreamEvent, AparteUsage } from '@aparte/core';
import type { BuiltInRunner, Device, Dtype, GenerationOptions, RunnerGenerateInput, RunnerModule, RunnerProgress, RunnerTool, TransformersModule, TransformersRunner } from './runners/types.js';

interface RunnerSelection {
    modelId: string;
    task?: BuiltInRunner;
    runner?: string;
    dtype?: Dtype;
    device?: Device;
}

export type InMessage =
    | { type: 'init'; transformersUrl?: string }
    | ({ type: 'prepare'; id: string } & RunnerSelection)
    | ({ type: 'generate'; id: string; messages: AparteChatMessage[]; options: GenerationOptions; tools?: RunnerTool[]; toolChoice?: RunnerGenerateInput['toolChoice'] } & RunnerSelection)
    | { type: 'cancel'; id: string }
    | ({ type: 'command'; id: string; name: string; payload: unknown } & RunnerSelection);

export type OutMessage =
    | ({ type: 'progress'; id: string } & RunnerProgress)
    | { type: 'pipeline-ready'; modelId: string }
    | { type: 'prepare-error'; id: string; message: string }
    | { type: 'gen-event'; id: string; event: AparteStreamEvent }
    | { type: 'gen-done'; id: string; usage?: AparteUsage; finishReason?: AparteFinishReason }
    | { type: 'gen-error'; id: string; message: string }
    | { type: 'warning'; message: string }
    | { type: 'command-result'; id: string; result?: unknown; error?: string };

export interface WorkerHostDeps {
    post(message: OutMessage): void;
    /** Resolve Transformers.js — the bundled specifier first, else the URL `init` carried. */
    loadTransformers(moduleUrl?: string): Promise<TransformersModule>;
    /** Import the runner module a selection names: a built-in by `task`, a custom one by `runner` URL. */
    importRunner(spec: { task: BuiltInRunner; runner?: string }): Promise<RunnerModule>;
    /**
     * Whether this worker can run on WebGPU: an adapter answers. Asked once, the first time a
     * model loads on `'auto'`. Defaults to `navigator.gpu.requestAdapter()`.
     */
    hasWebGpu?(): Promise<boolean>;
}

/** WebGPU is usable when the API exists AND an adapter answers — the API alone can be there with no GPU behind it. */
async function defaultHasWebGpu(): Promise<boolean> {
    const gpu = (globalThis.navigator as { gpu?: { requestAdapter(): Promise<unknown> } } | undefined)?.gpu;
    if (!gpu) return false;
    try { return (await gpu.requestAdapter()) != null; } catch { return false; }
}

const errorText = (err: unknown, fallback: string): string => (err instanceof Error && err.message) || fallback;

export function createWorkerHost(deps: WorkerHostDeps): { onMessage(msg: InMessage): void } {
    let moduleUrl: string | undefined;
    let current: { key: string; runner: TransformersRunner } | null = null;
    const generates = new Map<string, AbortController>();
    const warned = new Set<string>();
    let webGpu: Promise<boolean> | undefined;

    // `'auto'` is resolved here rather than passed on: Transformers.js would try WebNN before
    // WebGPU, and dropping it (as the runners used to) left its browser default, WASM.
    const resolveDevice = async (device: Device | undefined): Promise<Device | undefined> => {
        if (device !== 'auto') return device;
        webGpu ??= (deps.hasWebGpu ?? defaultHasWebGpu)();
        return (await webGpu) ? 'webgpu' : 'wasm';
    };

    const warn = (message: string): void => {
        if (warned.has(message)) return;
        warned.add(message);
        deps.post({ type: 'warning', message });
    };

    async function ensureRunner(sel: RunnerSelection, progressId?: string): Promise<TransformersRunner> {
        const task = sel.task ?? 'text-generation';
        const key = `${sel.modelId}::${sel.runner ?? task}`;
        if (current?.key === key) return current.runner;
        if (current) {
            const previous = current;
            current = null;
            await previous.runner.dispose?.();
        }
        const transformers = await deps.loadTransformers(moduleUrl);
        const { createRunner } = await deps.importRunner({ task, runner: sel.runner });
        const device = await resolveDevice(sel.device);
        const create = (on: Device | undefined): Promise<TransformersRunner> => createRunner({
            transformers,
            modelId: sel.modelId,
            dtype: sel.dtype,
            device: on,
            progress: (p) => { if (progressId) deps.post({ type: 'progress', id: progressId, ...p }); },
            warn,
        });
        let runner: TransformersRunner;
        try {
            runner = await create(device);
        } catch (err) {
            // An adapter that answers is not a GPU that runs every model: a blocklisted driver,
            // an operator the WebGPU backend lacks. When the page asked for `'auto'`, WASM is
            // still an answer, as it always was before `'auto'` meant WebGPU. A forced
            // `'webgpu'` fails as asked.
            if (sel.device !== 'auto' || device !== 'webgpu') throw err;
            warn(`[provider-transformers] ${sel.modelId} could not load on WebGPU (${errorText(err, 'unknown error')}); running it on WASM.`);
            runner = await create('wasm');
        }
        current = { key, runner };
        deps.post({ type: 'pipeline-ready', modelId: sel.modelId });
        return runner;
    }

    async function handlePrepare(msg: Extract<InMessage, { type: 'prepare' }>): Promise<void> {
        try {
            await ensureRunner(msg, msg.id);
            deps.post({ type: 'progress', id: msg.id, status: 'ready' });
        } catch (err) {
            deps.post({ type: 'prepare-error', id: msg.id, message: errorText(err, 'Failed to load model') });
        }
    }

    async function handleGenerate(msg: Extract<InMessage, { type: 'generate' }>): Promise<void> {
        // `onMessage` registered the controller when the message arrived; this is the
        // same one, so a `cancel` that landed while the generate waited its turn is
        // already recorded on it.
        const controller = generates.get(msg.id) ?? new AbortController();
        generates.set(msg.id, controller);
        let usage: AparteUsage | undefined;
        let finishReason: AparteFinishReason | undefined;
        let closed = false;
        try {
            if (controller.signal.aborted) {
                // Cancelled before it started: do not load a model in order to
                // interrupt it a moment later. `gen-done` still goes out — it is what
                // releases the main thread's queue slot.
                deps.post({ type: 'gen-done', id: msg.id });
                return;
            }
            const runner = await ensureRunner(msg, msg.id);
            await runner.generate({
                messages: msg.messages,
                options: msg.options,
                ...(msg.tools ? { tools: msg.tools } : {}),
                ...(msg.toolChoice ? { toolChoice: msg.toolChoice } : {}),
                signal: controller.signal,
                emit: (event) => {
                    if (closed) return;
                    // `done` and `error` close the stream, and closing is the host's: it
                    // releases the queue slot on the main thread through gen-done/gen-error.
                    if (event.type === 'done') { usage = event.usage; finishReason = event.finishReason; return; }
                    if (event.type === 'error') { closed = true; deps.post({ type: 'gen-error', id: msg.id, message: event.message }); return; }
                    deps.post({ type: 'gen-event', id: msg.id, event });
                },
            });
            if (!closed) deps.post({ type: 'gen-done', id: msg.id, ...(usage ? { usage } : {}), ...(finishReason ? { finishReason } : {}) });
        } catch (err) {
            if (!closed) deps.post({ type: 'gen-error', id: msg.id, message: errorText(err, 'Generation failed') });
        } finally {
            generates.delete(msg.id);
        }
    }

    async function handleCommand(msg: Extract<InMessage, { type: 'command' }>): Promise<void> {
        try {
            const runner = await ensureRunner(msg);
            if (!runner.command) {
                deps.post({ type: 'command-result', id: msg.id, error: `This runner has no command handler (asked for "${msg.name}")` });
                return;
            }
            const result = await runner.command(msg.name, msg.payload);
            deps.post({ type: 'command-result', id: msg.id, result });
        } catch (err) {
            deps.post({ type: 'command-result', id: msg.id, error: errorText(err, 'Command failed') });
        }
    }

    /*
     * ONE chain for every message that touches the resident runner.
     *
     * `prepare`, `generate` and `command` all go through `ensureRunner`, which on a
     * key change disposes the previous runner — and they used to run concurrently,
     * so a `prepare` for another model disposed the pipeline an in-flight
     * `generate` was executing (with the real runner, `pipe.dispose()` on the ONNX
     * session mid-token), and two `prepare`s in one tick each saw `current === null`
     * across three awaits and left two multi-GB models resident, the first
     * unreachable for cleanup. The main thread already chains its generates for the
     * same reason; `prepare` was on no chain at all.
     *
     * `cancel` is deliberately NOT chained: its whole job is to reach the generate
     * that is running now.
     *
     * Every handler settles its own errors (each posts a `*-error` message), so the
     * chain cannot be poisoned; the trailing catch is belt and braces.
     */
    let chain: Promise<void> = Promise.resolve();
    const serialize = (work: () => Promise<void>): void => {
        chain = chain.then(work).catch(() => { /* handlers report their own failures */ });
    };

    return {
        onMessage(msg: InMessage): void {
            switch (msg.type) {
                case 'init': moduleUrl = msg.transformersUrl; break;
                case 'prepare': serialize(() => handlePrepare(msg)); break;
                /*
                 * The abort intent is registered HERE, when the message arrives, not
                 * where the generate runs: a generate is chained, so it can wait for
                 * as long as a model load takes, and a `cancel` reaching the worker in
                 * that window found no controller to abort. The generate then started
                 * as if nothing had happened and streamed tokens into a reply the user
                 * had already stopped.
                 */
                case 'generate': generates.set(msg.id, new AbortController()); serialize(() => handleGenerate(msg)); break;
                case 'cancel': generates.get(msg.id)?.abort(); break;
                case 'command': serialize(() => handleCommand(msg)); break;
            }
        },
    };
}
