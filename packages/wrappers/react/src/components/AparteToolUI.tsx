/**
 * Your own React component in a tool call, or in a segment of a type of your own.
 *
 * `<AparteToolUI name="get_weather">{(tool) => <WeatherCard … />}</AparteToolUI>` draws every
 * `get_weather` call with your component for as long as the declaration is mounted, and gives
 * the calls back to core's row when it unmounts. The card is a portal: it renders from where
 * the declaration sits in your tree, so it reads your contexts (a theme, a router, a store) like
 * any other component there.
 *
 * Underneath it is core's `overrideToolRenderer` + `defineMountedToolRenderer`: core hands each
 * matching call an element and every newer state of the call; this component keeps the elements
 * in a small store React reads, and portals the children into each one. Nothing registers on
 * the server, so a server render draws nothing here, and the calls are drawn in the browser.
 */
import React, { useEffect, useState } from 'react';
import {
    aparteGlobalConfig,
    defineMountedSegmentRenderer,
    defineMountedToolRenderer,
    overrideSegmentRenderer,
    type AparteConfig,
    type AparteSegmentBase,
    type AparteToolCallView,
    type AparteToolMatcher,
} from '@aparte/core';
import { MountedViews, useMounted } from '../internal/mounted-views.js';

/** A matcher as an effect dependency: a `RegExp` literal is a new object on every render. */
const matcherKey = (match: AparteToolMatcher) => (typeof match === 'string' ? match : String(match));

export interface AparteToolUIProps<I = unknown, R = unknown> {
    /** The tool this draws: a name, a `RegExp`, or `'*'` for every tool. */
    name: AparteToolMatcher;
    /** The config to declare it on. Defaults to the global one. */
    config?: AparteConfig;
    /** What to draw for one call: its id, name, input, status, result and the rest. */
    children: (tool: AparteToolCallView<I, R>) => React.ReactNode;
}

/**
 * Draw a tool call with your own component, for as long as this is mounted.
 *
 * @example
 * <AparteToolUI<{ city: string }> name="get_weather">
 *   {(tool) => <WeatherCard city={tool.input.city} status={tool.status} />}
 * </AparteToolUI>
 */
export function AparteToolUI<I = unknown, R = unknown>({ name, config, children }: AparteToolUIProps<I, R>) {
    const [views] = useState(() => new MountedViews<AparteToolCallView>());
    const key = matcherKey(name);
    useEffect(
        () => (config ?? aparteGlobalConfig).overrideToolRenderer(name, defineMountedToolRenderer(views.mount)),
        // `name` is read through its key: the same pattern written again is the same declaration.
        [key, config, views],
    );
    return useMounted(views, children as (tool: AparteToolCallView) => React.ReactNode);
}

export interface AparteSegmentUIProps<T extends AparteSegmentBase> {
    /** The segment `type` this draws — one your stream emits, or a built-in such as `code`. */
    type: T['type'];
    /** The config to declare it on. Defaults to the global one. */
    config?: AparteConfig;
    /** What to draw for one segment, handed its latest state. */
    children: (segment: T) => React.ReactNode;
}

/**
 * Draw a segment type with your own component, for as long as this is mounted. Taking the
 * last declaration off a built-in type gives it back to core's renderer.
 */
export function AparteSegmentUI<T extends AparteSegmentBase>({ type, config, children }: AparteSegmentUIProps<T>) {
    const [views] = useState(() => new MountedViews<T>());
    useEffect(() => {
        const renderer = defineMountedSegmentRenderer<T>(type, views.mount);
        return config ? overrideSegmentRenderer(renderer, config) : overrideSegmentRenderer(renderer);
    }, [type, config, views]);
    return useMounted(views, children);
}
