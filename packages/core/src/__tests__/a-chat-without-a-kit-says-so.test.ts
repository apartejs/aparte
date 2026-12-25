/** A chat nobody gave a look wears the browser's controls, which an app may want: `setKit(null)` says it does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig, aparteGlobalConfig } from '../config/index.js';
import { attachConfig } from '../config/config-context.js';
import { page } from '../roles/page.js';
import type { AparteKit } from '../roles/web.js';

const KIT: AparteKit = { contract: 1, name: 'mine', roles: {} };
let warn: ReturnType<typeof vi.spyOn>;
const said = (): number => warn.mock.calls.filter(([text]) => String(text).includes('No kit is set')).length;
const chat = (): HTMLElement => { const el = document.createElement('aparte-chat'); document.body.append(el); return el; };

beforeEach(() => { vi.useFakeTimers(); warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined); aparteGlobalConfig.setKit(undefined as never); });
afterEach(() => { document.body.replaceChildren(); vi.runOnlyPendingTimers(); vi.useRealTimers(); warn.mockRestore(); page.warned.clear(); aparteGlobalConfig.setKit(null); });

describe('a chat without a kit', () => {
    it('says so once, whatever the number of chats', () => {
        chat(); chat();
        vi.advanceTimersByTime(1900);
        expect(said()).toBe(0);
        vi.advanceTimersByTime(200);
        expect(said()).toBe(1);
    });

    it('says nothing when a kit comes in between, nor when none is wanted', () => {
        chat();
        vi.advanceTimersByTime(1000);
        aparteGlobalConfig.setKit(KIT);
        vi.advanceTimersByTime(1100);
        aparteGlobalConfig.setKit(null);
        chat();
        vi.advanceTimersByTime(2100);
        expect(said()).toBe(0);
    });

    it('says nothing for a chat with settings of its own on a page that has a kit, nor for one that has its own', () => {
        aparteGlobalConfig.setKit(KIT);
        attachConfig(chat(), new AparteConfig());
        vi.advanceTimersByTime(2100);
        aparteGlobalConfig.setKit(undefined as never);
        const own = new AparteConfig();
        own.setKit(null);
        attachConfig(chat(), own);
        document.querySelector('aparte-chat')!.remove();
        vi.advanceTimersByTime(2100);
        expect(said()).toBe(0);
    });
});
