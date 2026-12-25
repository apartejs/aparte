/** The page the conformance suite drives. */
import { aparteGlobalConfig } from '@aparte/core';
import '@aparte/core/styles.css';
import 'bootstrap/dist/css/bootstrap.css';
import { startConformance } from '../../../../e2e/kit/harness';
import { bootstrapKit } from './kit/aparte-kit';
import { bootstrapIcons } from './kit/bootstrap-icons';

aparteGlobalConfig.setIconProvider(bootstrapIcons);
startConformance(bootstrapKit);
