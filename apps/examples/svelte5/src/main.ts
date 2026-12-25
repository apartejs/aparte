import '../../_shared/kit';
import { mount } from 'svelte';
import '@aparte/core/all'; // the sidebar and the suggestions are tags written by hand in App.svelte
import { setupSite } from '../../_shared/site-setup';
import './style.css';
import App from './App.svelte';

// Awaited before the first render: the highlighter and the providers have to be
// there before a conversation opens. A `.then`, not a top-level await: the production
// build targets browsers a step behind it, and esbuild refuses it.
void setupSite().then(({ scenarioMode }) => {
    mount(App, { target: document.getElementById('app')!, props: { scenarioMode } });
});
