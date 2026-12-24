// @vitest-environment jsdom
/**
 * React, Svelte and Angular take a chat out of the page before they let go of its config. Told of that, the
 * switch subscribed to the page's own controller, and nobody was left to undo it.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { AparteConfig, aparteGlobalConfig, attachConfig, detachConfig } from '@aparte/core';
import './aparte-approval-mode.js';
import { setupApproval } from './approval.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

it('a switch out of the page does not subscribe to the config it falls back to', () => {
    const own = new AparteConfig();
    setupApproval({ classify: {} }, own);
    const page = setupApproval({ classify: {} }, aparteGlobalConfig);
    const chat = document.createElement('div');
    chat.innerHTML = '<aparte-approval-mode></aparte-approval-mode>';
    attachConfig(chat, own);
    document.body.append(chat);
    const subscribed = vi.spyOn(page, 'subscribe');
    chat.remove();
    detachConfig(chat);
    expect(subscribed).not.toHaveBeenCalled();
    document.body.append(chat);
    expect(subscribed).toHaveBeenCalledTimes(1);
    page.dispose();
});
