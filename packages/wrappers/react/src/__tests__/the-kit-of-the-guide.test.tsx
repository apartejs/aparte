/**
 * The kit a reader copies from "Use the components of your app" (`guides/your-own-kit`), run as it is written there.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as React from 'react';
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import ts from 'typescript';
import * as core from '@aparte/core';
import { AparteChat } from '../index';
import * as reactKit from '../kit';

const GUIDE = resolve(__dirname, '../../../../../apps/docs/src/content/docs/guides/your-own-kit.mdx');
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

afterEach(async () => {
    cleanup();
    await settle();
    core.aparteGlobalConfig.setKit(null);
    document.body.replaceChildren();
});

it('presses, types, and answers with Enter', async () => {
    const written = /## Use the components of your app[\s\S]*?```tsx\n([\s\S]*?)```/.exec(readFileSync(GUIDE, 'utf8'))![1]!;
    const code = ts.transpile(written, { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 }, 'guide.tsx');
    const modules: Record<string, unknown> = { '@aparte/core': core, '@aparte/react/kit': reactKit };
    new Function('require', 'exports', 'React', code)((name: string) => modules[name], {}, React);

    render(<AparteChat />);
    await settle();
    const chat = document.querySelector('[data-aparte-chat]')!;
    const said: string[] = [];
    const box = (): HTMLElement => chat.appendChild(document.createElement('div'));
    const [button, field] = [box(), box()];
    core.mountButton(button, { label: 'Save', onAct: () => said.push('saved') }, { owner: button });
    core.mountField(field, { label: 'Name', value: '', onValue: (value) => said.push(value), onEnter: () => said.push('entered') }, { owner: field });
    await settle();

    fireEvent.click(button.querySelector('.btn')!);
    const input = field.querySelector('.input')!;
    fireEvent.change(input, { target: { value: 'Lille' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(said).toEqual(['saved', 'Lille', 'entered']);
});
