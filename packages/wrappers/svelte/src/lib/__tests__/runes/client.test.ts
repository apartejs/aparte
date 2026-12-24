/** `createAparteClient`: a client for the life of the component that calls it. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/svelte';
import { tick } from 'svelte';
import { AparteClient } from '@aparte/core';
import ClientHost from './ClientHost.svelte';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('createAparteClient', () => {
    it('starts one client on mount, hands it out, and stops it with the component', async () => {
        const start = vi.spyOn(AparteClient.prototype, 'start').mockImplementation(() => undefined);
        const stop = vi.spyOn(AparteClient.prototype, 'stop').mockImplementation(() => undefined);
        const abort = vi.spyOn(AparteClient.prototype, 'abort').mockImplementation(() => undefined);

        let api!: { client: AparteClient; abort: () => void };
        const { unmount } = render(ClientHost, { props: { options: { autoRegister: false }, onReady: (a: typeof api) => { api = a; } } });
        await tick();
        expect(api.client).toBeInstanceOf(AparteClient);
        expect(start).toHaveBeenCalledOnce();
        api.abort();
        expect(abort).toHaveBeenCalledOnce();
        expect(stop).not.toHaveBeenCalled();

        unmount();
        expect(stop).toHaveBeenCalledOnce();
    });
});
