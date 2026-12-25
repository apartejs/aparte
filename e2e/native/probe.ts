/** What `turn.cjs` runs, with no screen: a turn over an OpenAI-compatible server, then the example's own chat. */
import { story } from './story';
import { proof } from './turn';

(globalThis as { __PROOF?: () => Promise<string> }).__PROOF = async () => JSON.stringify({ turn: JSON.parse(await proof()), story: await story() });
