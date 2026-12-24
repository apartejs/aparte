import { AparteDirectTransport, AparteLogicConfig } from '@aparte/core/logic';
import { createOpenAICompatProvider } from '@aparte/provider-openai-compat';
import { createScenarioProvider, type ScenarioPacing } from '@aparte/provider-scenario';

const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. The text comes **as it is written**, and what you read higher up stays where it is.`);

/** The chat's settings: a scripted model, or the one at `EXPO_PUBLIC_MODEL_URL`, and one tool that waits for a yes. */
export function makeConfig(pacing: ScenarioPacing | 'instant' = { chunk: 4, delay: 16 }, onRun?: () => void): AparteLogicConfig {
    const config = new AparteLogicConfig();
    config.setTransport(new AparteDirectTransport({ byok: true }));
    config.registerTool(
        {
            name: 'weather', description: 'The weather in a city, now', needsApproval: true,
            inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
        },
        async (call) => {
            onRun?.();
            return { toolCallId: call.id, content: 'grey, 14 °C' };
        },
    );

    // A server on your network, by its address: on a phone, `localhost` is the phone.
    const baseURL = process.env.EXPO_PUBLIC_MODEL_URL;
    if (baseURL) {
        config.registerAIProvider(createOpenAICompatProvider({ id: 'yours', name: 'Your model', baseURL, isLocal: true }));
        const choose = (id: string | undefined): void => { if (id) config.setModelConfig({ defaultProvider: 'yours', defaultModel: id }); };
        choose(process.env.EXPO_PUBLIC_MODEL ?? 'default');
        if (!process.env.EXPO_PUBLIC_MODEL) void config.refreshProviderModels('yours').then((models) => choose(models.find(({ id }) => !/embed/i.test(id))?.id));
        return config;
    }

    config.registerAIProvider(createScenarioProvider({
        pacing,
        scenarios: {
            default: '# Hello\n\nThis is a scripted model. Try **weather**, **long**, **slow** or **down**.\n\n| Word | What it shows |\n|---|---|\n| weather | a tool that waits for a yes |\n| long | forty paragraphs |\n| slow | a reply to stop |\n| down | a reply that fails |\n\n```ts\nconst x = 1;\n```\n\n- one\n- two, with [a link](https://apartejs.dev)',
            long: { when: /long/i, turn: paragraphs.join('\n\n') },
            slow: { when: /slow/i, turn: [{ text: 'Start. ' }, { wait: 5000 }, { text: 'End.' }] },
            weather: { when: /weather/i, turn: [{ text: 'Let me look.' }, { tool: 'weather', input: { city: 'Lille' } }] },
            answer: { after: 'weather', turn: 'It is **14 °C** in Lille.' },
            down: { when: /down/i, turn: [{ text: 'Half a reply. ' }, { error: 'The server is unavailable' }] },
        },
    }));
    return config;
}
