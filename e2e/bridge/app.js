/* global document, window */
// A page written with the lines of 2.0. Built as it is with the packages of a 1.x, then of a 2.0.
import '@aparte/kit/styles.css';
import '@aparte/kit/skins/classic.css';
import { AparteClient, aparteGlobalConfig } from '@aparte/core/all';
import { defineLauncher } from '@aparte/core/elements';
import { AparteSelect, selectElement, setupAparteKit } from '@aparte/kit';

const undo = setupAparteKit();
defineLauncher();
new AparteClient().start();
aparteGlobalConfig.setBubbleActions({ copy: true, retry: true });

const at = 1766400000000;
document.documentElement.dataset.aparteSkin = 'classic';
document.body.innerHTML = `
<div class="aparte-app-shell" style="height:620px">
  <aparte-sidebar><div class="aparte-sidebar__header"><span class="aparte-sidebar__brand">Mark</span></div>
    <div class="aparte-sidebar__body"><aparte-conversation-list manage active-id="1"></aparte-conversation-list></div></aparte-sidebar>
  <header class="aparte-app-header"><span class="aparte-app-header__title">Title</span></header>
  <div class="aparte-app-shell__main"><aparte-chat attachments></aparte-chat></div>
</div>
<div id="mine">
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid">Send</button> <button class="aparte-btn aparte-btn--outline">Cancel</button>
  <input class="aparte-field" value="field"> <span class="aparte-tag">tag</span> <kbd class="aparte-kbd">K</kbd>
  <div class="aparte-alert"><div class="aparte-alert__body">Saved.</div></div> <div class="aparte-card"><div class="aparte-card__body">Card</div></div>
  <aparte-select value="b"><aparte-option value="a">A</aparte-option><aparte-option value="b">B</aparte-option></aparte-select>
  <aparte-progress-spinner value="40"></aparte-progress-spinner> <aparte-icon name="copy"></aparte-icon>
</div>
<aparte-suggestions suggestions='["One","Two"]'></aparte-suggestions>
<aparte-launcher heading="Help" label="Help"></aparte-launcher>`;
document.querySelector('aparte-conversation-list').conversations = [{ id: '1', title: 'One conversation', createdAt: at, updatedAt: at }, { id: '2', title: 'Another', createdAt: at, updatedAt: at }];
const viewport = document.querySelector('.aparte-app-shell aparte-chat-viewport');
viewport.appendMessage({ id: 'u', role: 'user', content: 'Hello', timestamp: at });
viewport.appendMessage({ id: 'a', role: 'assistant', content: 'Hello to you', timestamp: at });

window.bridge = { select: selectElement.tag, isSelect: document.querySelector('aparte-select') instanceof AparteSelect, undo: typeof undo };
