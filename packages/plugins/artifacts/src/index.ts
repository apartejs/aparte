/**
 * @aparte/plugin-artifacts
 *
 * An artifact is a document the model produces — a page, a component, a script, a
 * spreadsheet — and nothing a model does by nature: it is a convention an app teaches
 * it. This package is that convention, end to end, for aparté:
 *
 *  - a real `create_artifact` **tool** the model calls (`./tool.ts`), whose structured
 *    result is the document;
 *  - a **tool renderer** that draws that result as the Code/Preview card;
 *  - the `<artifact …>…</artifact>` **block grammar**, for a model that writes one in
 *    its prose, registered on core's parser (`registerStreamBlock`);
 *  - the **segment renderer** for the segment that grammar produces — the same card.
 *
 * One implementation, four registrations, all made by `setupArtifacts()`.
 *
 * Usage:
 *   import { setupArtifacts } from '@aparte/plugin-artifacts';
 *   setupArtifacts();
 */
import { aparteGlobalConfig, registerSegmentRenderer, unregisterSegmentRenderer, type AparteConfig, type AparteToolRenderer } from '@aparte/core';
import { createArtifactTool, artifactHandler } from './tool.js';
import { artifactRenderer } from './card.js';
import { artifactBlock, artifactFromToolCall, ARTIFACT_TAG, ARTIFACT_SEGMENT_TYPE } from './segment.js';
import { setRenderOptions, clearRenderOptions, type ArtifactsSetupOptions } from './options.js';
import { artifactCallView, artifactStubMarkup, relabelArtifactStub } from './stub.js';

/**
 * Register the tool, its renderer, the block grammar and the segment renderer on
 * `config` (the global config by default). Call once at application startup;
 * returns a function that unregisters all four.
 */
export function setupArtifacts(options: ArtifactsSetupOptions = {}, config: AparteConfig = aparteGlobalConfig): () => void {
    const tool = createArtifactTool(options);
    setRenderOptions(config, { preview: options.preview, onBinary: options.onBinary, open: options.open });

    config.registerTool(tool, artifactHandler);
    // The card, on the tool's result: the same renderer the segment gets, adapted to
    // the tool-call segment it is handed. `update` and `relabel` are forwarded, so a
    // preview a reader mounted survives the result landing. A call with no artifact to
    // hand over — waiting for a decision, refused, stopped, failed — shows a stub that
    // says so instead (see `stub.ts`).
    const toolRenderer: AparteToolRenderer = {
        render: (segment) => {
            const view = artifactCallView(segment);
            return view === 'card' ? artifactRenderer.render(artifactFromToolCall(segment)) : artifactStubMarkup(segment, view);
        },
        setup: (element, segment) => {
            if (artifactCallView(segment) === 'card') artifactRenderer.setup?.(element, artifactFromToolCall(segment));
        },
        update: (element, segment) => {
            const view = artifactCallView(segment);
            const drawn = element.getAttribute('data-view') ?? 'card';
            if (view === drawn) {
                if (view === 'card') artifactRenderer.update?.(element, artifactFromToolCall(segment));
                return;
            }
            // From waiting to the card, or to "not created": a different element.
            const tpl = document.createElement('template');
            const out = toolRenderer.render(segment);
            tpl.innerHTML = typeof out === 'string' ? out.trim() : '';
            const next = (typeof out === 'string' ? tpl.content.firstElementChild : out) as HTMLElement | null;
            if (!next) return;
            artifactRenderer.cleanup?.(element, artifactFromToolCall(segment));
            element.replaceWith(next);
            toolRenderer.setup?.(next, segment);
        },
        relabel: (element, segment) => {
            const view = artifactCallView(segment);
            if (view === 'card') artifactRenderer.relabel?.(element, artifactFromToolCall(segment));
            else relabelArtifactStub(element, view);
        },
        cleanup: (element, segment) => artifactRenderer.cleanup?.(element, artifactFromToolCall(segment)),
        getStyles: () => artifactRenderer.getStyles?.() ?? '',
    };
    config.registerToolRenderer(tool.name, toolRenderer);

    registerSegmentRenderer(artifactRenderer, config);
    const tag = options.tag === undefined ? ARTIFACT_TAG : options.tag;
    if (tag) config.registerStreamBlock(artifactBlock(tag));

    return () => {
        config.unregisterTool(tool.name);
        config.unregisterToolRenderer(tool.name);
        unregisterSegmentRenderer(ARTIFACT_SEGMENT_TYPE, config);
        if (tag) config.unregisterStreamBlock(tag);
        clearRenderOptions(config);
    };
}

export { createArtifactTool, artifactHandler, ARTIFACT_SYSTEM_PROMPT } from './tool.js';
export type { ArtifactToolOptions } from './tool.js';
export { artifactRenderer } from './card.js';
export type { AparteArtifactSegment } from './card.js';
export { artifactBlock, artifactSegment, artifactFromToolCall, ARTIFACT_TAG, ARTIFACT_SEGMENT_TYPE } from './segment.js';
export type { ArtifactSegment, ArtifactInput } from './segment.js';
export { artifactDocuments, ARTIFACT_TOOL_NAMES } from './documents.js';
export type { ArtifactDocument, ArtifactVersion, ArtifactRead, ArtifactDocumentsOptions } from './documents.js';
export { deriveArtifactKind } from './kinds.js';
export { buildSafePreviewDocument, PREVIEW_CSP } from './preview-document.js';
export type { ArtifactRenderOptions, ArtifactPreviewBuilder, ArtifactBinary, ArtifactBinaryResolver, ArtifactsSetupOptions, ArtifactOpenEventDetail } from './options.js';
export type { AparteTool, AparteToolHandler, AparteToolCall, AparteToolResult } from '@aparte/core';
