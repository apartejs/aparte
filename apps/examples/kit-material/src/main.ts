/** `/` is an app with a chat drawn by Angular Material, `/conformance/` the page the kit suite drives. */
import '@aparte/core';

if (location.pathname.startsWith('/conformance')) void import('./conformance');
else void import('./app').then(({ run }) => run());
