/**
 * What the app decided at `setupArtifacts()`, read back by the card at render time.
 *
 * The card is resolved through core's ambient config (`contextConfig()`), not through
 * a closure, so the settings live beside the config they were given for: one entry per
 * `AparteConfig`, the global one by default. A chat with its own config that never
 * called `setupArtifacts` reads the global settings, which is what its renderers do
 * too.
 */
import { aparteGlobalConfig, type AparteChatScoped, type AparteConfig } from '@aparte/core';
import type { ArtifactSegment } from './segment.js';
import type { ArtifactToolOptions } from './tool.js';

/** Builds the `srcdoc` of the sandboxed preview frame for a previewable kind. */
export type ArtifactPreviewBuilder = (kind: string, body: string, title: string) => string;

/** The bytes a binary artifact (pdf, xlsx, docx) resolved to. */
export interface ArtifactBinary {
    /** The file. */
    buffer: BlobPart;
    /** Its MIME type, for the download. */
    mime: string;
    /** The name the download gets. */
    filename: string;
    /**
     * Optional HTML rendering of the file (a spreadsheet as a table, a PDF's text),
     * shown in the card's preview pane after sanitisation. Absent: the pane says so.
     */
    previewHtml?: string | null;
}

/**
 * Turn a binary artifact's source (the JS the model wrote to produce a workbook, a
 * PDF, a document) into bytes. Core owns no sandbox and no file generator: this is the
 * app's, and without it a binary artifact shows its source with no download and no
 * preview — declared nowhere, offered nowhere (ratified decision #8).
 */
export type ArtifactBinaryResolver = (artifact: ArtifactSegment) => Promise<ArtifactBinary>;

export interface ArtifactRenderOptions {
    /**
     * The Preview tab for previewable kinds (html, react, svg, js, css). `true`
     * (default) mounts a sandboxed frame on a gesture with the built-in document
     * builder; a function replaces the builder; `false` offers no preview at all.
     */
    preview?: boolean | ArtifactPreviewBuilder;
    /** See {@link ArtifactBinaryResolver}. */
    onBinary?: ArtifactBinaryResolver;
    /**
     * An Open button on the card, which dispatches `aparte-artifact-open` (bubbling, out of
     * shadow roots) with the artifact, for the app to show it where it wants: a split pane,
     * a dialog, a tab. Off by default — without a listener nothing would open (ratified
     * decision #8).
     *
     * `'line'` makes the card one line, its type, its title and Open: the document is read where
     * your app shows it, and the reply only says that it is there.
     */
    open?: boolean | 'line';
}

/**
 * The artifact card's Open button was pressed (`setupArtifacts({ open: true })`): show the
 * artifact where the app wants it. Bubbles out of the chat and out of shadow roots. The
 * detail is the artifact as the card shows it now, with the document it is a version of.
 *
 * @event aparte-artifact-open
 */
export interface ArtifactOpenEventDetail extends AparteChatScoped {
    artifact: ArtifactSegment;
    /** The document the card is a version of (see `artifactDocuments`). */
    documentId: string;
    /** The segment the card draws: which appearance of the document was opened. */
    segmentId: string;
}

// Typed where it is dispatched: `addEventListener('aparte-artifact-open', (e) => e.detail.artifact)`
// with no cast, on an element, the document or the window (it bubbles out of the chat),
// wherever the plugin is imported. The type names the plugin's segment, so it cannot live in
// core's event map.
interface ArtifactEventMap {
    'aparte-artifact-open': CustomEvent<ArtifactOpenEventDetail>;
    /**
     * A document card in a reply was drawn or changed: the conversation's documents may
     * have changed (`artifactDocuments`). Bubbles out of the chat; no detail. The document
     * panel reads the conversation again on it.
     */
    'aparte-artifact-change': CustomEvent<void>;
}
declare global {
    interface HTMLElementEventMap extends ArtifactEventMap {}
    interface DocumentEventMap extends ArtifactEventMap {}
    interface WindowEventMap extends ArtifactEventMap {}
}

const settings = new WeakMap<AparteConfig, ArtifactRenderOptions>();

export function setRenderOptions(config: AparteConfig, options: ArtifactRenderOptions): void {
    settings.set(config, options);
}

/** The options for this config, else the global config's, else the defaults. */
export function renderOptions(config: AparteConfig): ArtifactRenderOptions {
    return settings.get(config) ?? settings.get(aparteGlobalConfig) ?? {};
}

/** For tests and a teardown: forget what a config was told. */
export function clearRenderOptions(config: AparteConfig): void {
    settings.delete(config);
}

/**
 * Everything `setupArtifacts()` accepts — the tool's options, the card's, and the tag.
 *
 * ONE declaration, here, because there are two `setupArtifacts()`: the browser barrel's
 * and the node one. Each used to declare its own `ArtifactsSetupOptions`, and they were
 * not the same shape — the node copy omitted `ArtifactRenderOptions`, so `preview` and
 * `onBinary` were type errors against the SSR entry while being valid against the
 * browser one. A consumer typing a shared setup object got a different contract
 * depending on which condition resolved, from a name that reads as one thing.
 *
 * The server ignores `preview` and `onBinary` (it registers no renderer), and that is
 * correct: the same options object is meant to be written once and passed on both
 * sides. An option nobody reads there is inert, whereas a type error there is a wall.
 */
export interface ArtifactsSetupOptions extends ArtifactToolOptions, ArtifactRenderOptions {
    /**
     * The tag recognised in the prose — `<artifact …>…</artifact>` by default. `false`
     * registers no grammar: only the tool produces artifacts then.
     */
    tag?: string | false;
}
