// @vitest-environment jsdom
/**
 * A file the app's own renderer cannot draw shows its name, and all the message draws after its files is there: the arrows to its
 * other version, its note.
 */
import { afterEach, expect, it, vi } from 'vitest';
import '../../../index.js';
import { AparteConfig, attachConfig } from '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

it('a question with two versions, whose file cannot be drawn: its arrows are there, and so is the name of the file', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const host = document.createElement('div');
    host.setAttribute('data-aparte-chat', '');
    document.body.append(host);
    const config = new AparteConfig();
    config.setAttachmentRenderer((a) => { if (a.name === 'old.pdf') throw new Error('a shape it no longer reads'); return `<b>${a.name}</b>`; });
    attachConfig(host, config);
    const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.append(v);
    const question = (id: string, content: string) => ({ parentId: null, message: { id, role: 'user', content, timestamp: 1, note: 'Seen', attachments: [{ id: `f-${id}`, name: 'old.pdf', type: 'application/pdf', url: 'https://a.example/n.pdf' }] } as AparteMessage });
    v.importTree({ headId: 'u2', messages: [question('u1', 'first wording'), question('u2', 'second wording')] });
    const bubble = v.querySelector('aparte-chat-bubble')!;
    expect({
        arrows: bubble.querySelector<HTMLElement>('.aparte-branch-picker')!.hidden === false, note: bubble.querySelector('.aparte-message-note')?.textContent ?? '',
        file: bubble.querySelector('.aparte-attachments')!.textContent!.includes('old.pdf'), words: bubble.querySelector('.aparte-content')!.textContent!.trim(),
    }).toEqual({ arrows: true, note: 'Seen', file: true, words: 'second wording' });
});
