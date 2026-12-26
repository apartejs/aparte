import type { AparteConfig } from '@aparte/core';

/**
 * Give aparté's look to the chats of the page, or to one chat by its config. In 1.x every chat has it
 * already and this does nothing: write it once, where the chat is set up, and 2.0 finds it there.
 *
 * @returns A function that takes the look back, in 2.0. It does nothing here.
 */
export function setupAparteKit(_config?: AparteConfig): () => void {
    return () => undefined;
}
