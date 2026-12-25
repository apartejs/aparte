import '@aparte/kit/styles.css'; // through the export, not a CSS @import
// The APP SHELL's stylesheet is a <link> in index.html — see the comment there.
import { setupAparteKit } from '@aparte/kit';

setupAparteKit();
// Not awaited: the build targets browsers that have no `await` outside a function.
void import('./chat');
