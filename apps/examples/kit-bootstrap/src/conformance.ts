/** The page the conformance suite drives. */
import '@aparte/core/styles.css';
import 'bootstrap/dist/css/bootstrap.css';
import { startConformance } from '../../../../e2e/kit/harness';
import { bootstrapKit } from './kit/aparte-kit';

startConformance(bootstrapKit);
