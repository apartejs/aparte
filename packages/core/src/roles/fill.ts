/** An ask, one role at a time, with every key filled in: a kit never meets a missing one. No DOM here. */
import type { DialogAction, MenuBody, MenuBodyAsk, MenuEntry, MenuEntryAsk, RoleAsk, RoleProps } from './contract.js';

const noop = (): void => {};

function entry(e: MenuEntryAsk): MenuEntry {
    switch (e.kind) {
        case 'separator': return e;
        case 'group': return { kind: 'group', label: e.label, entries: e.entries.map(entry) };
        case 'sub': return { kind: 'sub', id: e.id, label: e.label, icon: e.icon ?? null, entries: e.entries.map(entry) };
        default: return {
            kind: 'item', id: e.id, label: e.label, description: e.description ?? null, icon: e.icon ?? null,
            tone: e.tone ?? 'neutral', disabled: e.disabled ?? false, checked: e.checked ?? null, keepOpen: e.keepOpen ?? false, keys: e.keys ?? null,
        };
    }
}
const body = (m: MenuBodyAsk): MenuBody => ({
    open: m.open ?? false, entries: m.entries && m.entries.map(entry), loadingLabel: m.loadingLabel ?? '…',
    onOpenChange: m.onOpenChange ?? noop, onClosed: m.onClosed ?? noop, onAct: m.onAct,
});

export const fillButton = <C>(a: RoleAsk<C>['button']): RoleProps<C>['button'] => ({
    label: a.label, description: a.description ?? null, badge: a.badge ?? null, icon: a.icon ?? null, iconOnly: a.iconOnly ?? false,
    tone: a.tone ?? 'neutral', emphasis: a.emphasis ?? 'soft', size: a.size ?? 'md', shape: a.shape ?? 'auto',
    disabled: a.disabled ?? false, pressed: a.pressed ?? null, expanded: a.expanded ?? null, keys: a.keys ?? null, onAct: a.onAct,
});
export const fillActions = <C>(a: RoleAsk<C>['actions']): RoleProps<C>['actions'] => ({
    label: a.label, size: a.size ?? 'sm', onAct: a.onAct,
    items: a.items.map((i) => ({
        id: i.id, label: i.label, icon: i.icon ?? null, iconOnly: i.iconOnly ?? i.icon != null, tone: i.tone ?? 'neutral',
        disabled: i.disabled ?? false, pressed: i.pressed ?? null, menu: i.menu ? body(i.menu) : null,
    })),
});
export const fillMenu = <C>(a: RoleAsk<C>['menu']): RoleProps<C>['menu'] => ({
    ...body(a), label: a.label, at: a.at ?? null,
    trigger: a.trigger ? {
        label: a.trigger.label, icon: a.trigger.icon ?? null, iconOnly: a.trigger.iconOnly ?? a.trigger.icon != null,
        size: a.trigger.size ?? 'sm', disabled: a.trigger.disabled ?? false,
    } : null,
});
export const fillDialog = <C>(a: RoleAsk<C>['dialog']): RoleProps<C>['dialog'] => ({
    kind: a.kind ?? 'dialog', title: a.title, description: a.description ?? null, closeLabel: a.closeLabel, size: a.size ?? 'md',
    content: a.content ?? null, open: a.open ?? true,
    actions: markSafe((a.actions ?? []).map((x) => ({ id: x.id, label: x.label, tone: x.tone ?? 'neutral', emphasis: x.emphasis ?? 'soft', disabled: x.disabled ?? false, safe: x.safe ?? false }))),
    onOpenChange: a.onOpenChange ?? noop, onClosed: a.onClosed ?? noop, onAct: a.onAct ?? noop,
});
export const fillField = <C>(a: RoleAsk<C>['field']): RoleProps<C>['field'] => ({
    label: a.label, hideLabel: a.hideLabel ?? false, help: a.help ?? null, error: a.error ?? null, placeholder: a.placeholder ?? null,
    value: a.value ?? '', multiline: a.multiline ?? false, maxLength: a.maxLength ?? null,
    size: a.size ?? 'md', disabled: a.disabled ?? false,
    onValue: a.onValue, onEnter: a.onEnter ?? null, onEscape: a.onEscape ?? null, onLeave: a.onLeave ?? noop,
});
export const fillChoice = <C>(a: RoleAsk<C>['choice']): RoleProps<C>['choice'] => ({
    label: a.label, hideLabel: a.hideLabel ?? false, error: a.error ?? null, multiple: a.multiple ?? false,
    options: a.options.map((o) => ({ value: o.value, label: o.label, description: o.description ?? null, badge: o.badge ?? null, keys: o.keys ?? null, disabled: o.disabled ?? false })),
    value: a.value, disabled: a.disabled ?? false, onValue: a.onValue,
});
/** A value no option has (a model that was retired) is nothing chosen: a library would write it as it is. */
export const fillSelect = <C>(a: RoleAsk<C>['select']): RoleProps<C>['select'] => ({
    label: a.label, hideLabel: a.hideLabel ?? false, placeholder: a.placeholder ?? a.label, loadingLabel: a.loadingLabel ?? '…',
    value: a.groups.some((g) => g.options.some((o) => o.value === a.value)) ? a.value : null,
    groups: a.groups.map((g) => ({
        id: g.id, label: g.label ?? null, open: g.open ?? true, loading: g.loading ?? false,
        options: g.options.map((o) => ({ value: o.value, label: o.label, description: o.description ?? null, disabled: o.disabled ?? false })),
    })),
    search: a.search ?? null, emphasis: a.emphasis ?? 'soft', size: a.size ?? 'md', disabled: a.disabled ?? false,
    onValue: a.onValue, onOpenChange: a.onOpenChange ?? noop, onGroupOpen: a.onGroupOpen ?? noop,
});
export const fillTabs = <C>(a: RoleAsk<C>['tabs']): RoleProps<C>['tabs'] => ({
    label: a.label, value: a.value, doneLabel: a.doneLabel ?? null, onValue: a.onValue,
    items: a.items.map((i) => ({ id: i.id, label: i.label, done: i.done ?? false, disabled: i.disabled ?? false, tabId: i.tabId ?? `tab-${i.id}`, panelId: i.panelId ?? `panel-${i.id}` })),
});

/** One answer of an `alert` is the safe one: the one named, else the first that destroys nothing. */
function markSafe(actions: readonly DialogAction[]): readonly DialogAction[] {
    const one = actions.find((a) => a.safe) ?? actions.find((a) => a.tone !== 'danger' && !a.disabled) ?? actions[0];
    return actions.map((a) => ({ ...a, safe: a === one }));
}
