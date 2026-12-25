/**
 * The component libraries `/compose/` can draw the chat with: one entry each, read by the form, the frame and the code.
 * A kit is an app of `apps/examples/`, built for the frame by `scripts/build-home-kits.mjs`. Two of them are installed by
 * a command (`lib/kits.ts`), the others are files to copy: guides/kits.
 */
export const FRAMEWORKS = ['Vanilla', 'React', 'Vue', 'Svelte', 'Angular'] as const;
export type Framework = (typeof FRAMEWORKS)[number];

interface Kit {
    /** What the form calls it. */
    name: string;
    /** Its name in a framework, where it is a library of its own. */
    names?: Partial<Record<Framework, string>>;
    /** The framework it is written in: one that wears components of React is no use to an app in Vue. Classes serve them all. */
    speaks: readonly Framework[];
    /** What its file exports. */
    exports: string;
    /** One a command installs: where its files are then, in each framework. */
    installed?: Partial<Record<Framework, string>>;
    /** The others: the file the code names, and what to copy, from a folder of `apps/examples/`. */
    copy?: { file: string; what: string; from: string };
    /** Its stylesheet, when it is a package. */
    sheet?: string;
    /** What it needs of the app, besides. */
    note?: string;
    /** The packages its files import that an app with the library may not have. */
    needs?: readonly string[];
    /** What else its app says once. */
    also?: { import: string; call: string };
    /** What says light or dark on the page: an attribute, or the CSS `color-scheme`. `null` when the library's own theme says it. */
    theme: 'class' | 'data-bs-theme' | 'data-theme' | 'color-scheme' | null;
}

export const KITS = {
    shadcn: {
        name: 'shadcn/ui', names: { Vue: 'shadcn-vue', Svelte: 'shadcn-svelte' }, speaks: ['React', 'Vue', 'Svelte'], exports: 'aparteKit', theme: 'class',
        installed: { React: '@/components/aparte-kit', Vue: '@/components/aparte-kit', Svelte: '#lib/components/aparte-kit/index.js' },
    },
    material: {
        name: 'Angular Material', speaks: ['Angular'], exports: 'materialKit', theme: 'color-scheme',
        installed: { Angular: '@aparte/kit-material' }, sheet: '@aparte/kit-material/styles.css',
    },
    tailwind: {
        name: 'Tailwind', speaks: FRAMEWORKS, exports: 'tailwindKit', theme: 'class',
        copy: { file: 'aparte-kit.ts', what: 'Copy aparte-kit.ts and aparte-kit.css from', from: 'kit-tailwind/src/kit' },
        note: 'Import aparte-kit.css in your main stylesheet, after Tailwind: it reads your colours and your `dark:`.',
    },
    bootstrap: {
        name: 'Bootstrap', speaks: FRAMEWORKS, exports: 'bootstrapKit', theme: 'data-bs-theme',
        copy: { file: 'aparte-kit.ts', what: 'Copy the three files of', from: 'kit-bootstrap/src/kit' },
        also: { import: "import { bootstrapIcons } from './bootstrap-icons';", call: 'aparteGlobalConfig.setIconProvider(bootstrapIcons);' },
    },
    daisyui: {
        name: 'daisyUI', speaks: FRAMEWORKS, exports: 'daisyKit', theme: 'data-theme',
        copy: { file: 'aparte-kit.ts', what: 'Copy aparte-kit.ts and aparte-kit.css from', from: 'kit-daisyui/src/kit' },
    },
    mui: {
        name: 'MUI', speaks: ['React'], exports: 'muiKit', theme: null, needs: ['@emotion/cache', '@mui/stylis-plugin-rtl', 'stylis'],
        copy: { file: 'aparte-kit.tsx', what: 'Copy the three files of', from: 'kit-mui/src/kit' },
        note: "Make your theme with `cssVariables: { colorSchemeSelector: 'class' }`: the chat reads its colours there.",
        also: { import: "import { materialIcons } from './material-icons';", call: 'aparteGlobalConfig.setIconProvider(materialIcons);' },
    },
    antd: {
        name: 'Ant Design', speaks: ['React'], exports: 'antdKit', theme: null, needs: ['@ant-design/cssinjs'],
        copy: { file: 'aparte-kit.tsx', what: 'Copy the three files of', from: 'kit-antd/src/kit' },
        note: 'Put its `<ChatTheme />` once inside your `ConfigProvider`: the chat takes your colours there.',
        also: { import: "import { antIcons } from './ant-icons';", call: 'aparteGlobalConfig.setIconProvider(antIcons);' },
    },
    mantine: {
        name: 'Mantine', speaks: ['React'], exports: 'mantineKit', theme: null,
        copy: { file: 'aparte-kit.tsx', what: 'Copy aparte-kit.tsx and aparte-kit.css from', from: 'kit-mantine/src/kit' },
    },
    vuetify: {
        name: 'Vuetify', speaks: ['Vue'], exports: 'vuetifyKit', theme: null, needs: ['@mdi/js'],
        copy: { file: 'aparte-kit.ts', what: 'Copy the folder', from: 'kit-vuetify/src/kit' },
        also: { import: "import { materialIcons } from './look';", call: 'aparteGlobalConfig.setIconProvider(materialIcons);' },
    },
} as const satisfies Record<string, Kit>;

export type KitId = 'aparte' | keyof typeof KITS;
/** `null` for aparté's own look, which is no kit to add. */
export const kitOf = (id: KitId): Kit | null => (id === 'aparte' ? null : KITS[id]);
export const KIT_IDS = ['aparte', ...Object.keys(KITS)] as readonly KitId[];
export const SPEAKS = Object.fromEntries(KIT_IDS.map((id) => [id, kitOf(id)?.speaks ?? FRAMEWORKS])) as Record<KitId, readonly Framework[]>;

/** The choices of the form, for the framework it is in: ours, the libraries of that framework, then the ones any app can wear. */
export const KIT_PICKS: readonly { id: KitId; name: string; speaks: readonly Framework[] }[] = [
    { id: 'aparte', name: 'aparté', speaks: FRAMEWORKS },
    ...Object.entries(KITS as Record<string, Kit>)
        .sort(([, a], [, b]) => Number(a.speaks === FRAMEWORKS) - Number(b.speaks === FRAMEWORKS))
        .flatMap(([id, { name, names, speaks }]) => (names ? speaks.map((one) => ({ id: id as KitId, name: names[one] ?? name, speaks: [one] })) : [{ id: id as KitId, name, speaks }])),
];

/** The libraries as the home shows them: classes on one side, components of a framework on the other, and aparté between. */
export const SHELF = (['bootstrap', 'daisyui', 'tailwind', 'shadcn', 'aparte', 'material', 'mui', 'antd', 'mantine', 'vuetify'] as const satisfies readonly KitId[])
    .map((id) => ({ id, name: kitOf(id)?.name ?? 'aparté', line: id === 'aparte' ? 'its own look' : SPEAKS[id] === FRAMEWORKS ? 'any app' : SPEAKS[id].join(', ') }));
