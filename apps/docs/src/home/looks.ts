/**
 * The looks the home page tries on, in the order it wears them. `id` is what `data-aparte-skin` takes; aparté's own look
 * takes none. Their sheets are loaded with the chat that wears them (skins.ts), and not with the page.
 */
export interface Skin {
    id: string;
    name: string;
    theme: 'light' | 'dark';
    /** The one light it is drawn in; without it, it has both. */
    only?: 'light' | 'dark';
    /** The band around the chat while it wears this one, and its ink. */
    ground: string;
    ink: string;
}

export const LOOKS: Skin[] = [
    { id: '', name: 'Stage', theme: 'light', ground: '#5b4b8a', ink: '#f6f0ff' },
    { id: 'retro-95', name: 'Retro 95', theme: 'light', only: 'light', ground: '#0a7474', ink: '#ffffff' },
    { id: 'pebble', name: 'Pebble', theme: 'light', ground: '#8fcfb8', ink: '#0c2a20' },
    { id: 'neon', name: 'Neon', theme: 'dark', only: 'dark', ground: '#1b1b20', ink: '#ffe9e4' },
    { id: 'review', name: 'Review', theme: 'light', ground: '#b3242f', ink: '#ffffff' },
    { id: 'cyberpunk', name: 'Cyberpunk', theme: 'dark', only: 'dark', ground: '#0c1a24', ink: '#8ff3ff' },
    { id: 'quiet', name: 'Quiet', theme: 'light', ground: '#e4e4e7', ink: '#18181b' },
    { id: 'contrast', name: 'High contrast', theme: 'light', ground: '#ffe14d', ink: '#000000' },
    { id: 'classic', name: 'Classic', theme: 'light', ground: '#ecc684', ink: '#33220a' },
];
