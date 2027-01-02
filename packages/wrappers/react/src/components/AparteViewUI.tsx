/**
 * Your own React component as a view beside the chat.
 *
 * `<AparteViewUI type="map" label="Map" icon="globe">{(view) => <Map at={view.data} />}</AparteViewUI>`
 * tells every `<AparteViews>` of the page of that kind, for as long as the declaration is mounted. The
 * person opens as many as they like, and each is a portal: it renders from where the declaration sits
 * in your tree, reads your contexts, and keeps its state while its tab is out of sight.
 *
 * Underneath it is core's `registerView`. Nothing registers on the server.
 */
import React, { useEffect, useRef, useState } from 'react';
import { registerView, type AparteConfig, type AparteView, type AparteViewType } from '@aparte/core';
import { MountedViews, useMounted } from '../internal/mounted-views.js';

export interface AparteViewUIProps<D = unknown> extends Omit<AparteViewType<D>, 'id' | 'mount'> {
    /** The kind, a name of yours: `'map'`. What `open()` takes. */
    type: string;
    /** The config to declare it on. Defaults to the global one. */
    config?: AparteConfig;
    /** What to draw for one view: what it was opened on (`data`), and what to say of it (`update`, `close`). */
    children: (view: AparteView<D>) => React.ReactNode;
}

/**
 * Draw a kind of view with your own component, for as long as this is mounted.
 *
 * @example
 * <AparteViewUI<{ city: string }> type="map" label="Map" icon="globe">
 *   {(view) => <CityMap city={view.data?.city} onName={(label) => view.update({ label })} />}
 * </AparteViewUI>
 */
export function AparteViewUI<D = unknown>({ type, config, children, ...kind }: AparteViewUIProps<D>) {
    const [views] = useState(() => new MountedViews<AparteView>());
    const { label, icon, keys, unique, listed, hint, follows, opens, items } = kind;
    // Read when a line of the chat is drawn or pressed, or the list opens: a function written in a render is the last one.
    const latest = useRef({ opens, items });
    useEffect(() => { latest.current = { opens, items }; });
    const follow = follows?.join(' ') ?? '';
    const tools = Object.keys(opens ?? {}).join(' ');
    const has = items !== undefined;
    const back = useRef<(() => void) | null>(null);
    // Told again when a word of it changes: the views open on it stay.
    useEffect(() => {
        back.current = registerView({
            id: type, label, icon, keys, unique, listed, hint,
            follows: follow ? follow.split(' ') : [],
            ...(tools ? { opens: Object.fromEntries(tools.split(' ').map((tool) => [tool, (call) => latest.current.opens?.[tool]?.(call)])) } : {}),
            ...(has ? { items: (conversation) => latest.current.items?.(conversation) ?? [] } : {}),
            mount: views.mount,
        }, config);
    }, [type, config, label, icon, keys, unique, listed, hint, follow, tools, has, views]);
    // Taken back when the declaration goes, or is another one.
    useEffect(() => () => { back.current?.(); back.current = null; }, [type, config]);
    return useMounted(views, children as (view: AparteView) => React.ReactNode);
}
