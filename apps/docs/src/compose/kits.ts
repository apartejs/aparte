/**
 * The component libraries `/compose/` can draw the chat with: one entry each, read by the form, the frame and the code.
 * A kit is an app of `apps/examples/`, built for the frame by `scripts/build-home-kits.mjs`.
 */
export const FRAMEWORKS = ['Vanilla', 'React', 'Vue', 'Svelte', 'Angular'] as const;
export type Framework = (typeof FRAMEWORKS)[number];

interface Kit {
    /** What the form calls it. */
    name: string;
    /** The framework it is written in: one that wears components of React is no use to an app in Vue. Classes serve them all. */
    speaks: readonly Framework[];
    /** What its file exports. */
    exports: string;
    /** The name of the file the code shows, and what to copy, from the repository. */
    file: string;
    copy: string;
    from: string;
    /** What it needs of the app, besides. */
    note?: string;
    /** The packages its files import that an app with the library may not have. */
    needs?: readonly string[];
    /** What else its app says once. */
    also?: { import: string; call: string };
    /** The attribute of the page that says light or dark, when the library reads one; `null` when its own theme says it. */
    theme?: string | null;
}

export const KITS = {
    shadcn: { name: 'shadcn/ui', speaks: ['React'], exports: 'aparteKit', file: 'aparte-kit.tsx', copy: 'Copy aparte-kit.tsx and aparte-kit.css from', from: 'kit-shadcn/src/components' },
    material: { name: 'Angular Material', speaks: ['Angular'], exports: 'materialKit', file: 'aparte-kit.ts', copy: 'Copy the folder', from: 'kit-material/src/kit' },
    bootstrap: {
        name: 'Bootstrap', speaks: FRAMEWORKS, exports: 'bootstrapKit', file: 'aparte-kit.ts', copy: 'Copy the three files of', from: 'kit-bootstrap/src/kit', theme: 'data-bs-theme',
        also: { import: "import { bootstrapIcons } from './bootstrap-icons';", call: 'aparteGlobalConfig.setIconProvider(bootstrapIcons);' },
    },
    daisyui: { name: 'daisyUI', speaks: FRAMEWORKS, exports: 'daisyKit', file: 'aparte-kit.ts', copy: 'Copy aparte-kit.ts and aparte-kit.css from', from: 'kit-daisyui/src/kit', theme: 'data-theme' },
    tailwind: {
        name: 'Tailwind CSS', speaks: FRAMEWORKS, exports: 'tailwindKit', file: 'aparte-kit.ts', copy: 'Copy aparte-kit.ts and aparte-kit.css from', from: 'kit-tailwind/src/kit', theme: 'class',
        note: 'Import aparte-kit.css in your main stylesheet, after Tailwind: it reads your colours and your `dark:`.',
    },
    mui: {
        name: 'MUI', speaks: ['React'], exports: 'muiKit', file: 'aparte-kit.tsx', copy: 'Copy the three files of', from: 'kit-mui/src/kit', theme: null, needs: ['@emotion/cache', '@mui/stylis-plugin-rtl', 'stylis'],
        note: "Make your theme with `cssVariables: { colorSchemeSelector: 'class' }`: the chat reads its colours there.",
        also: { import: "import { materialIcons } from './material-icons';", call: 'aparteGlobalConfig.setIconProvider(materialIcons);' },
    },
    vuetify: {
        name: 'Vuetify', speaks: ['Vue'], exports: 'vuetifyKit', file: 'aparte-kit.ts', copy: 'Copy the folder', from: 'kit-vuetify/src/kit', theme: null, needs: ['@mdi/js'],
        also: { import: "import { materialIcons } from './look';", call: 'aparteGlobalConfig.setIconProvider(materialIcons);' },
    },
    antd: {
        name: 'Ant Design', speaks: ['React'], exports: 'antdKit', file: 'aparte-kit.tsx', copy: 'Copy the three files of', from: 'kit-antd/src/kit', theme: null, needs: ['@ant-design/cssinjs'],
        note: 'Put its `<ChatTheme />` once inside your `ConfigProvider`: the chat takes your colours there.',
        also: { import: "import { antIcons } from './ant-icons';", call: 'aparteGlobalConfig.setIconProvider(antIcons);' },
    },
    mantine: { name: 'Mantine', speaks: ['React'], exports: 'mantineKit', file: 'aparte-kit.tsx', copy: 'Copy aparte-kit.tsx and aparte-kit.css from', from: 'kit-mantine/src/kit', theme: null },
} as const satisfies Record<string, Kit>;

export type KitId = 'aparte' | keyof typeof KITS;
/** `null` for aparté's own look, which is no kit to copy. */
export const kitOf = (id: KitId): Kit | null => (id === 'aparte' ? null : KITS[id]);
export const KIT_IDS = ['aparte', ...Object.keys(KITS)] as readonly KitId[];
export const SPEAKS = Object.fromEntries(KIT_IDS.map((id) => [id, kitOf(id)?.speaks ?? FRAMEWORKS])) as Record<KitId, readonly Framework[]>;
