/**
 * The chat with no kit at all: core, its own sheet, and the browser's controls. `?unsaid` leaves the
 * choice open, which the console then says.
 */
import { aparteGlobalConfig } from '@aparte/core';

if (!new URLSearchParams(location.search).has('unsaid')) aparteGlobalConfig.setKit(null);
aparteGlobalConfig.setBubbleActions({ copy: true });
await import('./chat');
