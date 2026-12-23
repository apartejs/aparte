/** The real chat with a kit: `?kit=…`, `?n=1000` for a long thread, `?slow` for slow replies. */
import '@aparte/core';
import '@aparte/core/styles.css';
import { startRealChat } from '../../../../e2e/kit/realchat';
import { kitFromAddress } from './kit';

startRealChat(kitFromAddress());
