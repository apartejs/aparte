/** What the pages of the kits print, that changes the day 2.0 is out: one place, so no page promises what is not there. */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { STARTS } from '../../../../scripts/gen-kit-registry.mjs';
import { REPO_URL } from '../components/site/sections';
import { PREVIEW } from './facts';

/** The tag of a package these pages are written for: its preview until the version is out. */
export const TAG = PREVIEW ? '@next' : '';
/** Where this site serves the registry of the kits (`scripts/gen-kit-registry.mjs`): a preview has a site of its own. */
export const REGISTRY = `https://apartejs.dev${PREVIEW ? '/next' : ''}/r`;

/** The example apps, on the branch this site is written from. */
export const EXAMPLES = `${REPO_URL}/tree/${PREVIEW ? 'next' : 'main'}/apps/examples`;

/** How each kit is installed, a line a command. */
export const INSTALL = {
    React: `npx shadcn@latest registry add "@aparte=${REGISTRY}/styles/{style}/{name}.json"\nnpx shadcn@latest add @aparte/chat-kit`,
    Vue: `npx shadcn-vue@latest add ${REGISTRY}/vue/chat-kit.json`,
    Svelte: `npx shadcn-svelte@latest add ${REGISTRY}/svelte/chat-kit.json`,
    Angular: `npm install @aparte/core${TAG} @aparte/angular${TAG} @aparte/kit-material${TAG}`,
} as const;
/** And how its files alone are taken again, over the ones that are there. */
export const UPDATE = {
    React: 'npx shadcn@latest add @aparte/chat-kit-file --overwrite',
    Vue: `npx shadcn-vue@latest add ${REGISTRY}/vue/chat-kit-file.json --overwrite`,
    Svelte: `npx shadcn-svelte@latest add ${REGISTRY}/svelte/chat-kit-file.json --overwrite`,
} as const;
export type Shadcn = keyof typeof UPDATE;
/** Before the files, the packages they are written for: together, and on the version this site is about. */
export const TOGETHER = `npm install @aparte/core${TAG || '@latest'} @aparte/react${TAG || '@latest'}`;

const repo = new URL('../../', pathToFileURL(`${process.cwd()}/`).href);
const read = (path: string): string => readFileSync(new URL(path, repo), 'utf8').trimEnd();
export interface StartFile { name: string; code: string; href: string }
export type Way = keyof typeof STARTS;
/** The files a kit of one's own starts from, as the browser suite plays them, and where this site hands them out. */
export const startFiles = (way: Way): StartFile[] => {
    const [folder, files] = STARTS[way] as [string, string[]];
    return files.map((name) => ({ name, code: read(`apps/examples/${folder}/${name}`), href: `/r/start/${way}/${name}` }));
};
export const CHECKER: StartFile = { name: 'kit-check.ts', code: read('e2e/kit/check.ts'), href: '/r/start/kit-check.ts' };
