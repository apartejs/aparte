// Vitest setup for @aparte/core
import { beforeAll, vi } from 'vitest';
import { aparteGlobalConfig } from './src/config/aparte-config.js';
import { aparteKit } from './src/roles/aparte-kit.js';
import { browserLocks } from './src/__tests__/browser-locks.js';

// The chat as the root draws it. The page's config outlives a test that resets its modules.
if (typeof document !== 'undefined') aparteGlobalConfig.setKit(aparteKit);

// What takes a call across the tabs of a browser: without it, core falls back on this page alone.
if (typeof document !== 'undefined' && !(navigator as { locks?: unknown }).locks) {
    Object.defineProperty(navigator, 'locks', { value: browserLocks(), configurable: true });
}

// Polyfill ResizeObserver for jsdom
if (typeof global.ResizeObserver === 'undefined') {
    global.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
    };
}

// Mock window.customElements if not available
beforeAll(() => {
    if (typeof window !== 'undefined' && !window.customElements) {
        (window as any).customElements = {
            define: vi.fn(),
            get: vi.fn(),
            whenDefined: vi.fn(() => Promise.resolve())
        };
    }
});
