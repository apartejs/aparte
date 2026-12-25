/** The page the conformance suite drives. */
import '@aparte/core/styles.css';
import { startConformance } from '../../../../e2e/kit/harness';
import './app.css';
import { tailwindKit } from './kit/aparte-kit';

startConformance(tailwindKit);
