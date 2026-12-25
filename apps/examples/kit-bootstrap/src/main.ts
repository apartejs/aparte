/**
 * An app with a chat drawn by Bootstrap. `?dialog` puts the chat in a modal of the app, `?dark` is the
 * dark theme, and `?kit=native` takes the kit away.
 */
import { aparteGlobalConfig } from '@aparte/core';
import '@aparte/core/styles.css';
import { Modal } from 'bootstrap';
import 'bootstrap/dist/css/bootstrap.css';
import { followDark } from '../../../../e2e/kit/dark';
import { startRealChat } from '../../../../e2e/kit/realchat';
import { bootstrapKit } from './kit/aparte-kit';
import { bootstrapIcons } from './kit/bootstrap-icons';

const query = new URLSearchParams(location.search);
const page = document.documentElement;
followDark((dark) => { page.dataset['bsTheme'] = dark ? 'dark' : 'light'; });
aparteGlobalConfig.setIconProvider(bootstrapIcons);
const kit = query.get('kit') === 'native' ? null : bootstrapKit;
const app = document.getElementById('app')!;

if (query.has('dialog')) {
    app.innerHTML = `
        <div class="modal" tabindex="-1" aria-labelledby="title">
            <div class="modal-dialog modal-xl">
                <div class="modal-content">
                    <div class="modal-header"><h1 class="modal-title fs-5" id="title">The app's window</h1></div>
                    <div class="modal-body p-0 overflow-hidden" style="height: 620px"></div>
                </div>
            </div>
        </div>`;
    const el = app.querySelector<HTMLElement>('.modal')!;
    el.addEventListener('hidden.bs.modal', () => { page.dataset['appDialog'] = 'false'; });
    new Modal(el).show();
    page.dataset['appDialog'] = 'true';
    startRealChat(kit, { root: app.querySelector<HTMLElement>('.modal-body')! });
} else {
    page.dataset['appDialog'] = 'none';
    startRealChat(kit, { root: app });
}
