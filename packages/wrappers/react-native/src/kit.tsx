import { Component, createContext, useContext, type ComponentType, type ReactNode } from 'react';
import { I18nManager, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { fillActions, fillButton, fillField } from '@aparte/core/logic';
import type { RoleAsk, RoleProps } from '@aparte/core/logic';
import { useTheme } from './theme.js';

/** What this screen asks for. The other roles of a web kit have no place here yet: nothing opens a menu or a dialog. */
type NativeRole = 'button' | 'actions' | 'field';

/**
 * The app's own components, role by role, on the same data as a kit on the web. A role left out is
 * drawn bare. Write the object once, outside the component that draws the chat: a component made on
 * each render is a new one each time.
 */
export type AparteNativeKit = { readonly [R in NativeRole]?: ComponentType<RoleProps<ReactNode>[R]> };

/** The names core gives, in characters every phone has: a drawing would ask for a native library. Not `‹ ›`, which some systems turn over by themselves. */
const GLYPHS: Readonly<Record<string, string>> = {
    send: '↑', stop: '■', retry: '↻', scrollDown: '↓',
    prevBranch: I18nManager.isRTL ? '→' : '←', nextBranch: I18nManager.isRTL ? '←' : '→',
};

function Button({ label, description, icon, iconOnly, tone, emphasis, shape, disabled, pressed, expanded, onAct }: RoleProps<ReactNode>['button']): ReactNode {
    const t = useTheme();
    const solid = emphasis === 'solid';
    const glyph = icon === null ? undefined : GLYPHS[icon];
    return (
        <Pressable
            accessibilityRole="button" accessibilityLabel={label} accessibilityHint={description ?? undefined}
            accessibilityState={{ disabled, ...(pressed === null ? {} : { selected: pressed }), ...(expanded === null ? {} : { expanded }) }}
            disabled={disabled} onPress={onAct}
            style={(touch) => [
                styles.button,
                { borderColor: t.border, backgroundColor: t.field, opacity: disabled ? 0.4 : touch.pressed ? 0.6 : 1 },
                shape === 'round' && styles.round,
                solid && { backgroundColor: t.accent, borderColor: t.accent },
                pressed === true && { backgroundColor: t.surface },
                emphasis === 'quiet' && styles.quiet,
            ]}
        >
            <Text style={{ color: solid ? t.onAccent : tone === 'danger' ? t.danger : t.text, fontSize: 16 }}>{iconOnly && glyph ? glyph : label}</Text>
        </Pressable>
    );
}

function Actions({ label, items, onAct }: RoleProps<ReactNode>['actions']): ReactNode {
    return (
        <View accessibilityRole="toolbar" accessibilityLabel={label} style={styles.actions}>
            {items.map(({ id, menu: _menu, ...item }) => (
                <Button key={id} {...fillButton<ReactNode>({ ...item, emphasis: item.tone === 'primary' ? 'solid' : 'soft', onAct: () => onAct(id) })} />
            ))}
        </View>
    );
}

function Field({ label, help, error, placeholder, value, multiline, maxLength, disabled, onValue, onEnter, onLeave }: RoleProps<ReactNode>['field']): ReactNode {
    const t = useTheme();
    const { fontScale } = useWindowDimensions();
    return (
        <TextInput
            accessibilityLabel={label} accessibilityHint={error ?? help ?? undefined}
            placeholder={placeholder ?? undefined} placeholderTextColor={t.muted}
            value={value} onChangeText={onValue} onBlur={onLeave} editable={!disabled} maxLength={maxLength ?? undefined}
            multiline={multiline} submitBehavior={multiline ? 'newline' : 'submit'} onSubmitEditing={multiline ? undefined : () => onEnter?.()}
            // It grows with the text, and with the size the person reads at.
            style={[styles.field, { maxHeight: 160 * fontScale, color: t.text, borderColor: error ? t.danger : t.border, backgroundColor: t.field }]}
        />
    );
}

const ROLES: { readonly [R in NativeRole]: { fill(ask: RoleAsk<ReactNode>[R]): RoleProps<ReactNode>[R]; Bare: ComponentType<RoleProps<ReactNode>[R]> } } = {
    button: { fill: fillButton, Bare: Button },
    actions: { fill: fillActions, Bare: Actions },
    field: { fill: fillField, Bare: Field },
};

export const KitContext = createContext<AparteNativeKit>({});

/** The components that threw: each is said once, however many places it was asked for. */
const said = new WeakSet<object>();

interface GuardProps { role: NativeRole; own: object; bare: ReactNode; children: ReactNode }

/** A component of the app that throws gives its place back to the bare one, until the app gives another. */
class Guard extends Component<GuardProps, { failed: boolean; own: object }> {
    override state = { failed: false, own: this.props.own };
    static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
    static getDerivedStateFromProps({ own }: GuardProps, state: { own: object }): { failed: boolean; own: object } | null {
        return own === state.own ? null : { failed: false, own };
    }
    override componentDidCatch(error: unknown): void {
        if (said.has(this.props.own)) return;
        said.add(this.props.own);
        console.warn(`[aparte] The kit's "${this.props.role}" threw; the bare one takes its place.`, error);
    }
    override render(): ReactNode { return this.state.failed ? this.props.bare : this.props.children; }
}

/** One role: the app's component when it gave one, on every key of the contract; else the bare one. */
export function Role<R extends NativeRole>({ role, ask }: { role: R; ask: RoleAsk<ReactNode>[R] }): ReactNode {
    const { fill, Bare } = ROLES[role];
    const Own = useContext(KitContext)[role] as ComponentType<RoleProps<ReactNode>[R]> | undefined;
    const props = fill(ask) as RoleProps<ReactNode>[R] & object;
    const bare = <Bare {...props} />;
    return Own ? <Guard role={role} own={Own} bare={bare}><Own {...props} /></Guard> : bare;
}

const styles = StyleSheet.create({
    // 44 points: what a finger hits.
    button: { minHeight: 44, minWidth: 44, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    round: { borderRadius: 22 },
    quiet: { borderColor: 'transparent', backgroundColor: 'transparent', paddingHorizontal: 0, alignItems: 'flex-start' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    field: { flex: 1, minHeight: 44, fontSize: 16, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 18, borderWidth: 1 },
});
