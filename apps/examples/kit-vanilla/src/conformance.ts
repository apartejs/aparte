/** The page the conformance suite drives. */
import '@aparte/core';
import '@aparte/kit/styles.css';
import { startConformance } from '../../../../e2e/kit/harness';
import { kitFromAddress } from './kit';

startConformance(kitFromAddress());
