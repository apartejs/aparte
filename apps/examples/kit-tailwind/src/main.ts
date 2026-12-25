/**
 * An app with a chat drawn by Tailwind alone. `?dialog` puts the chat in a dialog of the app, `?dark` is
 * the dark side, and `?kit=native` takes the kit away.
 */
import '@aparte/core/styles.css';
import { startRealChat } from '../../../../e2e/kit/realchat';
import './app.css';
import { tailwindKit } from './kit/aparte-kit';

const query = new URLSearchParams(location.search);
const page = document.documentElement;
page.classList.toggle('dark', query.has('dark'));
const kit = query.get('kit') === 'native' ? null : tailwindKit;
const app = document.getElementById('app')!;

if (query.has('dialog')) {
    app.innerHTML = `
        <dialog class="m-auto w-11/12 max-w-5xl rounded-xl bg-white shadow-xl backdrop:bg-gray-950/50 dark:bg-gray-900" aria-labelledby="title">
            <h1 class="px-6 py-4 text-lg font-semibold text-gray-900 dark:text-gray-100" id="title">The app's window</h1>
            <div class="overflow-hidden" style="height: 620px" data-chat></div>
        </dialog>`;
    const el = app.querySelector('dialog')!;
    el.addEventListener('close', () => {
        page.dataset['appDialog'] = 'false';
    });
    el.showModal();
    page.dataset['appDialog'] = 'true';
    startRealChat(kit, { root: app.querySelector<HTMLElement>('[data-chat]')! });
} else {
    page.dataset['appDialog'] = 'none';
    startRealChat(kit, { root: app });
}
