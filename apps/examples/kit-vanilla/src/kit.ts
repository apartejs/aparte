/** The kit a page of this app runs with: `?kit=native|aparte|vanilla|mixed|shadow|start`, `?fault=<name>`. */
import { aparteGlobalConfig } from '@aparte/core';
import type { AparteKit } from '@aparte/core/kit';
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
        case 'native': return null;
        // Ours: the one the root of core gives to a page that has chosen none.
        case 'aparte': return aparteGlobalConfig.getKit() ?? null;
        case 'vanilla': return vanillaKit(fault as Fault | null);
        case 'mixed': return mixedKit();
        case 'shadow': return shadowKit;
        // The file a reader starts from, on the page "Draw the chat with your own components".
        case 'start': return myKit;
        default: throw new Error(`no kit called '${name}'`);
    }
}
