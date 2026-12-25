import type { InjectionKey } from 'vue';

/** Something the app provides above the chat: the buttons of the kit read it, which no kit could without the wrapper. */
export const WORKSPACE: InjectionKey<string> = Symbol('workspace');
