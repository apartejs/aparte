/**
 * An app with a chat drawn by daisyUI. `?dialog` puts the chat in a modal of the app, `?dark` is the
 * dark theme, and `?kit=native` takes the kit away.
 */
import '@aparte/core/styles.css';
import { followDark } from '../../../../e2e/kit/dark';
import { startRealChat } from '../../../../e2e/kit/realchat';
import './app.css';
import { daisyKit } from './kit/aparte-kit';

const query = new URLSearchParams(location.search);
const page = document.documentElement;
followDark((dark) => { page.dataset['theme'] = dark ? 'dark' : 'light'; });
const kit = query.get('kit') === 'native' ? null : daisyKit;
const app = document.getElementById('app')!;

if (query.has('dialog')) {
    app.innerHTML = `
        <dialog class="modal" aria-labelledby="title">
            <div class="modal-box max-w-5xl p-0">
                <h1 class="px-6 py-4 text-lg font-bold" id="title">The app's window</h1>
                <div class="overflow-hidden" style="height: 620px" data-chat></div>
            </div>
        </dialog>`;
    const el = app.querySelector('dialog')!;
    el.addEventListener('close', () => { page.dataset['appDialog'] = 'false'; });
    el.showModal();
    page.dataset['appDialog'] = 'true';
    startRealChat(kit, { root: app.querySelector<HTMLElement>('[data-chat]')! });
} else {
    page.dataset['appDialog'] = 'none';
    startRealChat(kit, { root: app });
}
