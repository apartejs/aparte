/** The kit a page of this app runs with: `?kit=native|aparte|vanilla|mixed|shadow|start`, `?fault=<name>`. */
import { AparteConfig } from '@aparte/core';
import type { AparteKit } from '@aparte/core/kit';
import { aparteKit, setupAparteKit } from '@aparte/kit';
import { mixedKit } from './mixed-kit';
import { shadowKit } from './shadow-kit';
import { myKit } from './start/my-kit';
import { FAULT_NAMES, vanillaKit, type Fault } from './vanilla-kit';
import './vanilla-kit.css';
import './mixed-kit.css';

export function kitFromAddress(): AparteKit | null {
    const params = new URLSearchParams(location.search);
    const fault = params.get('fault');
    if (fault !== null && !(FAULT_NAMES as readonly string[]).includes(fault)) throw new Error(`no fault called '${fault}'`);
    const name = params.get('kit') ?? 'vanilla';
    switch (name) {
        // The look goes to a config no chat reads: a test puts our list in a bare chat, and this defines it.
        case 'native': setupAparteKit(new AparteConfig()); return null;
        case 'aparte': setupAparteKit(); return aparteKit;
        case 'vanilla': return vanillaKit(fault as Fault | null);
        case 'mixed': return mixedKit();
        case 'shadow': return shadowKit;
        // The file a reader starts from, on the page "Draw the chat with your own components".
        case 'start': return myKit;
        default: throw new Error(`no kit called '${name}'`);
    }
}
