/**
 * Which model the agent runs on, from the environment: any server that speaks Chat Completions
 * (OpenAI, Mistral, Groq, OpenRouter, a local Ollama), else a script, so that the example runs with
 * no key. The script calls the real tools: the command it asks for runs, once you said yes.
 */
import type { AparteAIProvider } from '@aparte/core';
import { createOpenAICompatProvider } from '@aparte/provider-openai-compat';
import { createScenarioProvider } from '@aparte/provider-scenario';

const REFUSED = /rejected by the user|rejected this tool call/;

export function modelFromEnv(env: NodeJS.ProcessEnv): { provider: AparteAIProvider; model: string; key?: string } {
    const { MODEL, MODEL_BASE_URL, MODEL_API_KEY } = env;
    if (MODEL && MODEL_BASE_URL) {
        return {
            provider: createOpenAICompatProvider({ id: 'model', name: MODEL, baseURL: MODEL_BASE_URL, models: [{ id: MODEL, name: MODEL, capabilities: ['streaming', 'function_calling'] }] }),
            model: MODEL,
            ...(MODEL_API_KEY ? { key: MODEL_API_KEY } : {}),
        };
    }
    const provider = createScenarioProvider({
        id: 'script',
        name: 'Script',
        models: [{ id: 'script', name: 'Script', capabilities: ['streaming', 'function_calling'] }],
        scenarios: {
            default: [{ text: 'I am a script, so I do one thing: I ask this machine which Node it runs.' }, { tool: 'run_command', input: { command: 'node --version' } }],
            ran: { after: 'run_command', turn: 'That command ran on your machine, because you said yes. Set `MODEL_BASE_URL` and `MODEL` to put a real model in my place.' },
            refused: 'Understood, I have run nothing.',
        },
        match: (request) => {
            const last = request.messages[request.messages.length - 1];
            return last?.role === 'tool' && REFUSED.test(String(last.content)) ? 'refused' : undefined;
        },
    });
    return { provider, model: 'script' };
}
