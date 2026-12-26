/* global document, window */
// The same in React: a list made from its description, and a component of the package.
import '@aparte/kit/styles.css';
import '@aparte/kit/skins/classic.css';
import { optionElement, selectElement, setupAparteKit } from '@aparte/kit';
import { AparteChat, AparteConversationList, createAparteElement } from '@aparte/react';
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';

setupAparteKit();
const Select = createAparteElement(selectElement);
const Option = createAparteElement(optionElement);
document.documentElement.dataset.aparteSkin = 'classic';
document.body.innerHTML = '<div id="root" style="height:600px"></div>';
const chosen = [];
createRoot(document.querySelector('#root')).render([
    h(AparteConversationList, { key: 'l', conversations: [{ id: '1', title: 'One conversation', createdAt: 1, updatedAt: 1 }] }),
    h(Select, { key: 's', value: 'b', onSelectChange: ({ value }) => chosen.push(value) }, h(Option, { value: 'a' }, 'A'), h(Option, { value: 'b' }, 'B')),
    h('div', { key: 'c', style: { height: 400 } }, h(AparteChat, { messages: [{ id: 'u', role: 'user', content: 'Hello', timestamp: 1 }] })),
]);
window.bridge = { chosen };
