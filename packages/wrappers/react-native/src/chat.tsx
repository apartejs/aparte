import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ComponentType, ReactNode, RefObject } from 'react';
import { AccessibilityInfo, FlatList, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { AparteErrorCode, describeToolInput, errorSentence, showHidden, toolInputLines } from '@aparte/core/logic';
import type {
    AparteApprovalScope, AparteChatSession, AparteLocale, AparteMessage, AparteSegment, AparteToolCallSegment, AparteToolInputLine, AparteWaiting,
    AparteWaitingApproval, AparteWaitingQuestion,
} from '@aparte/core/logic';
import { useChatMessage, useSessionSnapshot } from './hooks.js';
import { KitContext, Role, type AparteNativeKit } from './kit.js';
import { AparteMarkdown, Code, MONO, type AparteMarkdownProps } from './markdown.js';
import { spoken } from './markdown-parse.js';
import { ThemeContext, aparteDarkTheme, aparteLightTheme, useTheme, type AparteTheme } from './theme.js';
import { FOOT, partsOf, useRows, type Row } from './thread.js';

export interface AparteChatProps {
    /** From {@link useChatSession}, or one the app keeps itself (`createChatSession`). */
    session: AparteChatSession;
    /** The app's own components for the buttons, a message's actions and the field. */
    kit?: AparteNativeKit;
    /** Read over the light or the dark palette, whichever the phone is on. */
    theme?: Partial<AparteTheme>;
    /** The app's own drawing of a reply's text, one block at a time. */
    markdown?: ComponentType<AparteMarkdownProps>;
    /**
     * The app's own drawing of a part of a reply: a tool's result, a card. `undefined`: ours. A tool
     * call that waits for a yes is always ours, or nobody could answer it.
     */
    renderSegment?(segment: AparteSegment, message: AparteMessage): ReactNode | undefined;
    /** The app's own way to ask a question (`ask_user`), answered with `session.answer(waiting.id, …)`. Without it: its text, and Skip. */
    renderQuestion?(waiting: AparteWaitingQuestion, session: AparteChatSession): ReactNode;
    /** Drawn in place of an empty thread. */
    empty?: ReactNode;
    /** In the empty field, in place of the language's own words. */
    placeholder?: string;
    /** What the status bar and the home indicator take: `useSafeAreaInsets()`. */
    insets?: { top?: number; bottom?: number };
    /** What makes room for the keyboard, in place of React Native's own `KeyboardAvoidingView`. */
    keyboard?: ComponentType<{ children: ReactNode }>;
    /** The height of what the app draws above the chat (a header), for the keyboard. */
    keyboardOffset?: number;
}

interface Shared extends Pick<AparteChatProps, 'renderSegment' | 'renderQuestion'> {
    readonly session: AparteChatSession;
    readonly Markdown: ComponentType<AparteMarkdownProps>;
}
const SharedContext = createContext<Shared | null>(null);
const useShared = (): Shared => useContext(SharedContext)!;

const word = (session: AparteChatSession, key: keyof AparteLocale): string => session.config.t(key) as string;

// ── A tool call, and what waits for a person ────────────────────────────────

const STATE: Record<AparteToolCallSegment['status'], keyof AparteLocale> = {
    'pending': 'toolRunning', 'awaiting-approval': 'approvalWaiting', 'resolved': 'toolCompleted',
    'aborted': 'toolStopped', 'rejected': 'toolRejected', 'failed': 'toolFailed',
};
/** Why a call ended, when its state does not say it all. */
const WHY: Readonly<Record<string, keyof AparteLocale>> = {
    'policy': 'toolRefusedByPolicy', 'earlier-refusal': 'toolNotRunAfterRefusal', 'earlier-failure': 'toolNotRunAfterFailure',
    'timeout': 'toolTimedOut', 'no-handler': 'toolUnavailable', 'no-resolver': 'toolNoApprover', 'turn-limit': 'toolTurnLimit', 'page': 'toolPageClosed',
};
function stateOf(session: AparteChatSession, { status, queued, refusal, abortCause }: AparteToolCallSegment): string {
    const why = WHY[(status === 'rejected' ? refusal?.by : status === 'aborted' ? abortCause : undefined) ?? ''];
    return [word(session, status === 'pending' && queued ? 'toolQueued' : STATE[status]), ...(why ? [word(session, why)] : [])].join(' · ');
}
/**
 * Whether this segment is the row an approval belongs to. Its id alone does not say so: a sub-agent
 * numbers its calls on its own, and some models start again at each reply. An approval with no row in
 * the thread is asked under it.
 */
const isRowOf = (wait: AparteWaiting, messageId: string, segment: AparteSegment): wait is AparteWaitingApproval =>
    wait.kind === 'approval' && !wait.agent && wait.messageId === messageId
    && segment.type === 'tool_call' && segment.toolCall.id === wait.id && segment.status === 'awaiting-approval';

/** The name of a tool, as the model wrote it: some send none. */
const nameOfTool = (name: string | undefined): string => showHidden(name || 'tool');

/**
 * The wider yeses, each by its name and what it covers: two that reach differently must read differently.
 * One whose words are missing, or throw, is not offered: nobody could tell what they allow.
 */
const widerYeses = (scopes: readonly AparteApprovalScope[]): { id: string; label: string }[] => scopes.flatMap(({ id, label, description }) => {
    const read = (text: string | (() => string) = ''): string => showHidden((typeof text === 'function' ? text() : text).trim(), true);
    try {
        const [name, covers] = [read(label), read(description)];
        return name ? [{ id: `accept:${id}`, label: covers ? `${name} · ${covers}` : name }] : [];
    } catch { return []; }
});

/** More arguments than a person reads one by one: a phone draws them as one text. */
const MANY = 100;

/**
 * Everything the tool will be given: what will run, as code, then a line for each argument. The values have
 * a column of their own: one that holds line breaks does not read as another argument.
 *
 * It opens on its first line and scrolls, in a quarter of the screen at most: the thread opens at its end, and
 * long arguments would leave the tool's name and the command far above the answers, with nothing to say so.
 */
function Given({ input }: { input: unknown }): ReactNode {
    const t = useTheme();
    const { height } = useWindowDimensions();
    const box = useRef<ScrollViewInstance>(null);
    const given = toolInputLines(input);
    // Not an object: it has no names, and reads as it was sent. `''`: the tool is given nothing.
    const all = given && given.length <= MANY ? '' : describeToolInput(input);
    const lines: readonly AparteToolInputLine[] = all || !given ? [{ value: all, code: true }] : given;
    if (!given && !all) return null;
    return (
        <ScrollView
            testID="aparte-asked" ref={box} nestedScrollEnabled persistentScrollbar onContentSizeChange={() => box.current?.flashScrollIndicators()}
            style={[styles.asked, { maxHeight: height / 4, backgroundColor: t.code }]} contentContainerStyle={styles.askedText}
        >
            {lines.map(({ name, value, code }, i) => {
                const said = <Text selectable style={[styles.value, { color: t.text }, code && styles.machine]}>{value}</Text>;
                // Code reads left to right in every language.
                if (name === undefined) return <View key={i} style={styles.machineBox}>{said}</View>;
                return (
                    <View key={i} accessible accessibilityLabel={`${name}: ${value}`} style={styles.argument}>
                        <Text style={[styles.argumentName, { color: t.muted }]}>{name}</Text>
                        <View style={[styles.fill, code && styles.machineBox]}>{said}</View>
                    </View>
                );
            })}
        </ScrollView>
    );
}

/** What the person says yes or no to. The answers weigh the same. */
function Approval({ wait }: { wait: AparteWaitingApproval }): ReactNode {
    const t = useTheme();
    const { session } = useShared();
    return (
        <>
            <Given input={wait.input} />
            {wait.mayHaveRun ? <Text style={{ color: t.danger, fontSize: 14 }}>{word(session, 'approvalMayHaveRun')}</Text> : null}
            <Role
                role="actions"
                ask={{
                    label: questionOf(session, wait),
                    items: [
                        { id: 'accept', label: word(session, 'approveTool') },
                        ...widerYeses(wait.scopes ?? []),
                        { id: 'decline', label: word(session, 'rejectTool') },
                    ],
                    onAct: (act) => {
                        const scope = wait.scopes?.find(({ id }) => act === `accept:${id}`)?.id;
                        void session.answer(wait.id, act === 'accept' || scope !== undefined ? { action: 'accept', ...(scope !== undefined ? { scope } : {}) } : { action: 'decline' });
                    },
                }}
            />
        </>
    );
}

function questionOf(session: AparteChatSession, wait: AparteWaiting): string {
    if (wait.kind === 'question') return wait.message;
    const agent = showHidden(wait.agent?.name?.trim() ?? '');
    return word(session, agent ? 'approvalAskBy' : 'approvalAsk')
        .replace(/\{(tool|agent)\}/g, (_all, key) => (key === 'tool' ? nameOfTool(wait.name) : agent));
}

/** What a call has written, as a phone has room for: its last eight lines, never opening on half a character. */
const lastLines = (text: string): string => text.slice(-2000).replace(/^[\uDC00-\uDFFF]/, '').trimEnd().split('\n').slice(-8).join('\n');

/**
 * One line: what is called, and what becomes of it. Under it, what the tool writes for the person while it
 * runs (`context.run.output`), and what it had written when it was cut. What it answered was written for
 * the model: the app draws it (`renderSegment`), it is never shown raw.
 */
function ToolCall({ messageId, segment }: { messageId: string; segment: AparteToolCallSegment }): ReactNode {
    const t = useTheme();
    const { session } = useShared();
    const wait = useSessionSnapshot(session).waiting.find((one) => isRowOf(one, messageId, segment)) as AparteWaitingApproval | undefined;
    const wrote = segment.status === 'pending' || segment.status === 'aborted' ? lastLines(segment.result ?? '') : '';
    return (
        <View style={wait && [styles.box, { borderColor: t.accent }]}>
            <Text style={{ color: t.text, fontSize: 16 }}>
                <Text style={styles.strong}>{nameOfTool(segment.toolCall.name)}</Text>{'  '}
                <Text style={{ color: segment.status === 'failed' ? t.danger : t.muted }}>{stateOf(session, segment)}</Text>
            </Text>
            {wait ? <Approval wait={wait} /> : null}
            {wrote ? <Code text={wrote} /> : null}
        </View>
    );
}

/**
 * What waits and has no row in the thread: a question, or the approval of a call only a sub-agent made.
 * Nothing that waits is left without an answer. It scrolls in at most half the chat, however much is
 * asked: the answers and Stop stay within reach.
 */
function Questions(): ReactNode {
    const t = useTheme();
    const { session, renderQuestion } = useShared();
    const { waiting, messageIds } = useSessionSnapshot(session);
    const inThread = (wait: AparteWaiting): boolean => !!wait.messageId && messageIds.includes(wait.messageId)
        && !!session.getMessage(wait.messageId)?.segments?.some((segment) => isRowOf(wait, wait.messageId!, segment));
    const asked = waiting.filter((wait) => !inThread(wait));
    if (!asked.length) return null;
    return (
        <ScrollView testID="aparte-questions" style={styles.questions} keyboardShouldPersistTaps="handled">
            {asked.map((wait) => {
                const own = wait.kind === 'question' ? renderQuestion?.(wait, session) : undefined;
                return (
                    <View key={`${wait.messageId}/${wait.id}`} style={[styles.box, styles.question, { borderColor: t.accent }]}>
                        {own ?? (
                            <>
                                <Text style={{ color: t.text, fontSize: 16 }}>{questionOf(session, wait)}</Text>
                                {wait.kind === 'approval' ? <Approval wait={wait} />
                                    : <Role role="button" ask={{ label: word(session, 'elicitationSkip'), onAct: () => { void session.answer(wait.id, { action: 'decline' }); } }} />}
                            </>
                        )}
                    </View>
                );
            })}
        </ScrollView>
    );
}

// ── The thread ──────────────────────────────────────────────────────────────

/** What the model thought, behind its line. */
function Thinking({ content, streaming }: { content: string; streaming: boolean }): ReactNode {
    const t = useTheme();
    const { session } = useShared();
    const [open, show] = useState(false);
    return (
        <View>
            <Role role="button" ask={{ label: word(session, streaming ? 'thinking' : 'thought'), emphasis: 'quiet', expanded: open, onAct: () => show(!open) }} />
            {open ? <Text selectable style={{ color: t.muted, fontSize: 14, lineHeight: 22 }}>{content}</Text> : null}
        </View>
    );
}

function Segment({ messageId, segment, streaming }: { messageId: string; segment: AparteSegment; streaming: boolean }): ReactNode {
    const t = useTheme();
    const { session } = useShared();
    switch (segment.type) {
        case 'tool_call': return <ToolCall messageId={messageId} segment={segment} />;
        case 'thinking': return segment.content ? <Thinking content={segment.content} streaming={streaming} /> : null;
        case 'code': return segment.content ? <Code text={segment.content} /> : null;
        // The loop's own limit is where it paused, not something that broke.
        case 'error': return segment.code === AparteErrorCode.MAX_TURNS_EXCEEDED
            ? <Text selectable style={{ color: t.muted, fontSize: 14 }}>{segment.content}</Text>
            : (
                <View style={styles.box}>
                    <View style={[StyleSheet.absoluteFill, styles.tint, { backgroundColor: t.danger, borderColor: t.danger }]} />
                    <Text style={[styles.strong, { color: t.danger, fontSize: 14 }]}>{word(session, 'error')}</Text>
                    <Text accessibilityRole="alert" selectable style={{ color: t.text, fontSize: 16 }}>{errorSentence(segment.code, (key) => word(session, key)) ?? segment.content}</Text>
                </View>
            );
        // A part this screen does not draw: the sentence its author wrote for that, or nothing.
        default: return segment.fallback ? <Text selectable style={{ color: t.text, fontSize: 16 }}>{segment.fallback}</Text> : null;
    }
}

/** One part of a message. Drawn again when that part changes, never for a word written elsewhere. */
const Piece = memo(function Piece({ id, part, streaming }: { id: string; part: number; streaming: boolean }): ReactNode {
    const t = useTheme();
    const { session, renderSegment, Markdown } = useShared();
    const listen = useCallback((run: () => void) => session.subscribeMessage(id, run), [session, id]);
    const read = useCallback(() => {
        const message = session.getMessage(id);
        if (!message || message.role !== 'assistant') return message;
        const here = partsOf(message)[part];
        // An app that draws segments itself follows the whole segment, and we follow this block of it.
        return here && (renderSegment || here.text === null) ? here.segment : here?.text;
    }, [session, id, part, renderSegment]);
    useSyncExternalStore(listen, read, read);
    const message = session.getMessage(id);
    if (!message) return null;
    if (message.role === 'user' && !message.kind && !message.compaction) {
        return <View style={[styles.mine, { backgroundColor: t.surface }]}><Text selectable style={{ color: t.text, fontSize: 16, lineHeight: 24 }}>{message.content}</Text></View>;
    }
    // Something that happened in the conversation, said by nobody.
    if (message.role !== 'assistant') {
        const note = message.compaction ? word(session, 'checkpointLegacy') : message.content;
        return <Text style={[styles.note, { color: t.muted }]}>{note}</Text>;
    }
    const here = partsOf(message)[part];
    if (!here) return null;
    const { segment, text, first } = here;
    const waits = segment.type === 'tool_call' && segment.status === 'awaiting-approval';
    const own = waits ? undefined : renderSegment?.(segment, message);
    if (own !== undefined) return first ? <View style={styles.piece}>{own}</View> : null;
    return <View style={styles.piece}>{text === null ? <Segment messageId={id} segment={segment} streaming={streaming} /> : <Markdown text={text} streaming={streaming} />}</View>;
});

/** Under a reply, or a last question that has none: what became of it, its versions, and what can be done with it now. */
const Foot = memo(function Foot({ id, live, newest }: { id: string; live: boolean; newest: boolean }): ReactNode {
    const t = useTheme();
    const { session } = useShared();
    const message = useChatMessage(session, id);
    // What may be done changes with the session, not with the message: read as one word, so the row follows it.
    const able = useSyncExternalStore(session.subscribe, useCallback(() => {
        const { retry, continue: goOn, versions } = session.can(id);
        const busy = session.getSnapshot().status !== 'idle';
        return [busy, retry, goOn, versions.index, versions.count].map(Number).join();
    }, [session, id]));
    if (!message) return null;
    const [busy, retry, goOn, index = 0, count = 1] = able.split(',').map(Number);
    const note = live ? (partsOf(message).length ? null : 'typing')
        : message.interrupted === 'user' ? 'toolStopped'
            : message.interrupted ? 'responseInterrupted'
                : message.finishReason === 'length' ? 'responseCutOff' : null;
    const items = busy ? [] : [
        ...(count > 1 ? [
            { id: 'prev', label: word(session, 'previousResponse'), icon: 'prevBranch', iconOnly: true, disabled: index === 0 },
            { id: 'next', label: word(session, 'nextResponse'), icon: 'nextBranch', iconOnly: true, disabled: index === count - 1 },
        ] : []),
        ...(newest && goOn ? [{ id: 'continue', label: word(session, 'continueReply') }] : []),
        ...(newest && retry ? [{ id: 'retry', label: word(session, 'retry'), icon: 'retry', iconOnly: true }] : []),
    ];
    const act = (what: string): void => {
        if (what === 'prev' || what === 'next') session.switchVersion(id, what);
        else void (what === 'retry' ? session.retry(id) : session.continue(id));
    };
    return (
        <>
            {note ? <Text style={[styles.piece, { color: t.muted, fontSize: 14 }]}>{word(session, note)}</Text> : null}
            {items.length ? (
                <View style={styles.foot}>
                    {count > 1 ? <Text style={{ color: t.muted, fontSize: 14 }}>{`${index + 1}/${count}`}</Text> : null}
                    <Role role="actions" ask={{ label: word(session, 'messageActions'), size: 'sm', items, onAct: act }} />
                </View>
            ) : null}
        </>
    );
});

/** Whether a voice reads the screen. It goes from one row to the next, and may take a list drawn from its end backwards. */
function useScreenReader(): boolean {
    const [on, set] = useState(false);
    useEffect(() => {
        let gone = false;
        void AccessibilityInfo.isScreenReaderEnabled().then((is) => { if (!gone) set(is); }, () => undefined);
        const watch = AccessibilityInfo.addEventListener('screenReaderChanged', set);
        return () => {
            gone = true;
            watch.remove();
        };
    }, []);
    return on;
}

function Thread({ empty, end }: { empty: ReactNode; end: RefObject<(() => void) | null> }): ReactNode {
    const { session } = useShared();
    const rows = useRows(session);
    const { runningId, messageIds } = useSessionSnapshot(session);
    const newest = messageIds.at(-1);
    const list = useRef<FlatList<Row>>(null);
    const [away, setAway] = useState(false);
    /*
     * Drawn from its end: the last line is where the list starts, so a long thread opens there and a
     * reply grows there with nothing to catch up. With a voice, drawn from its beginning, and brought
     * to its end by hand while the person is there.
     */
    const fromEnd = !useScreenReader();
    const data = useMemo(() => (fromEnd ? [...rows].reverse() : rows), [rows, fromEnd]);
    const toEnd = useCallback(() => {
        setAway(false);
        if (fromEnd) list.current?.scrollToOffset({ offset: 0, animated: false });
        else list.current?.scrollToEnd({ animated: false });
    }, [fromEnd]);
    useEffect(() => { end.current = toEnd; }, [end, toEnd]);
    const draw = useCallback(({ item: { id, part, last } }: { item: Row }) => (part === FOOT
        ? <Foot id={id} live={id === runningId} newest={id === newest} />
        : <Piece id={id} part={part} streaming={last && id === runningId} />), [runningId, newest]);
    // Not a list with nothing in it: drawn from its end, what stands there would be upside down.
    if (rows.length === 0) return <View style={styles.empty}>{empty}</View>;
    return (
        <View style={styles.fill}>
            <FlatList
                testID="aparte-thread" key={fromEnd ? 'end' : 'start'} ref={list} data={data} renderItem={draw} keyExtractor={(row) => row.key}
                inverted={fromEnd} initialNumToRender={16} style={styles.fill} contentContainerStyle={styles.thread}
                // What is being read stays in place while rows come after it; at the end, the end is followed.
                maintainVisibleContentPosition={fromEnd ? { minIndexForVisible: 0, autoscrollToTopThreshold: 24 } : undefined}
                onContentSizeChange={fromEnd || away ? undefined : toEnd}
                keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'} keyboardShouldPersistTaps="handled"
                scrollEventThrottle={32}
                onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
                    setAway((fromEnd ? contentOffset.y : contentSize.height - layoutMeasurement.height - contentOffset.y) > 80);
                }}
            />
            {away ? (
                <View style={styles.down}>
                    <Role role="button" ask={{ label: word(session, 'scrollToBottom'), icon: 'scrollDown', iconOnly: true, onAct: toEnd }} />
                </View>
            ) : null}
        </View>
    );
}

// ── The message box, the voice, the keyboard ────────────────────────────────

function Composer({ placeholder, toEnd }: { placeholder: string | undefined; toEnd(): void }): ReactNode {
    const t = useTheme();
    const { session } = useShared();
    const busy = useSessionSnapshot(session).status !== 'idle';
    const [text, setText] = useState(session.draft);
    const [sending, setSending] = useState(false);
    const leaving = useRef(false);
    const write = (value: string): void => {
        session.draft = value;
        setText(value);
    };
    /*
     * The box is emptied once the message is in the thread, not before: while a conversation is still
     * being read it waits, and it may be refused (no model chosen yet). Until then what was typed stays
     * where it can be seen, and a second press sends nothing.
     */
    const send = (): void => {
        const said = session.draft;
        if (busy || leaving.current || !said.trim()) return;
        const done = (sent: boolean): void => {
            if (!leaving.current) return;
            leaving.current = false;
            off();
            setSending(false);
            if (sent && session.draft === said) write('');
            if (sent) toEnd();
        };
        leaving.current = true;
        setSending(true);
        const off = session.on('sent', () => done(true));
        void session.send(said).then(({ outcome }) => done(outcome !== 'refused'));
    };
    const label = word(session, 'inputPlaceholder');
    return (
        <View style={[styles.composer, { borderColor: t.border }]}>
            <Role role="field" ask={{ label, hideLabel: true, placeholder: placeholder ?? label, value: text, multiline: true, onValue: write, onEnter: send }} />
            {busy
                ? <Role role="button" ask={{ label: word(session, 'stopButton'), icon: 'stop', iconOnly: true, shape: 'round', onAct: () => session.stop() }} />
                : <Role role="button" ask={{ label: word(session, 'sendButton'), icon: 'send', iconOnly: true, shape: 'round', tone: 'primary', emphasis: 'solid', disabled: sending || !text.trim(), onAct: send }} />}
        </View>
    );
}

/** The words of a reply, for a voice. */
function said(session: AparteChatSession, id: string): string {
    const message = session.getMessage(id);
    if (!message) return '';
    const failed = message.segments?.findLast((segment) => segment.type === 'error');
    if (failed) return errorSentence(failed.code, (key) => word(session, key)) ?? failed.content;
    return spoken(partsOf(message).flatMap(({ text }) => (text === null ? [] : [text])).join('\n'));
}

/**
 * For a person who hears the chat: how a reply ended, once, and what waits for them, once, also when
 * a kept thread opens on it. Never a word of a reply while it is written, nor a thread that opens.
 */
function Voice({ session }: { session: AparteChatSession }): ReactNode {
    const [heard, setHeard] = useState('');
    /** What waited at the last look. Only that: an id may come again, in another reply. */
    const asked = useRef(new Set<string>());
    const { waiting } = useSessionSnapshot(session);
    const say = useCallback((text: string): void => {
        if (!text) return;
        // Android reads a region that changes, and may ignore an announcement (since its API 36); iOS has no such region.
        if (Platform.OS === 'android') setHeard((before) => (before === text ? `${text}\u00a0` : text));
        else AccessibilityInfo.announceForAccessibility(text);
    }, []);
    useEffect(() => {
        const done = session.on('message-done', ({ messageId }) => say(said(session, messageId)));
        const failed = session.on('message-error', ({ messageId }) => say(said(session, messageId)));
        return () => {
            done();
            failed();
        };
    }, [session, say]);
    useEffect(() => {
        const nameOf = (wait: AparteWaiting): string => `${wait.messageId}/${wait.id}`;
        const fresh = waiting.filter((wait) => !asked.current.has(nameOf(wait)));
        asked.current = new Set(waiting.map(nameOf));
        say(fresh.map((wait) => questionOf(session, wait)).join(' '));
    }, [waiting, session, say]);
    return Platform.OS === 'android' ? <Text testID="aparte-voice" accessibilityLiveRegion="polite" style={styles.unseen}>{heard}</Text> : null;
}

/** No kit: every role is drawn bare. */
const BARE: AparteNativeKit = {};

/** A name for each session object: its `id` is the app's to choose, and two may share one. */
const names = new WeakMap<AparteChatSession, number>();
let named = 0;
function nameOf(session: AparteChatSession): number {
    if (!names.has(session)) names.set(session, ++named);
    return names.get(session)!;
}

/**
 * The chat: the thread, what waits for the person, and the message box. It fills the room it is given.
 *
 * Every word comes from the session's config (`config.setLocale`), and what is typed stays in the
 * session: another one shown here brings its own.
 */
export function AparteChat({
    session, kit = BARE, theme, markdown = AparteMarkdown, renderSegment, renderQuestion, empty, placeholder, insets, keyboard: Own,
    keyboardOffset = 0,
}: AparteChatProps): ReactNode {
    const dark = useColorScheme() === 'dark';
    const colors = useMemo(() => ({ ...(dark ? aparteDarkTheme : aparteLightTheme), ...theme }), [dark, theme]);
    const Markdown = useMemo(() => memo(markdown), [markdown]);
    const shared = useMemo(() => ({ session, Markdown, renderSegment, renderQuestion }), [session, Markdown, renderSegment, renderQuestion]);
    const end = useRef<(() => void) | null>(null);
    const bottom = insets?.bottom ?? 0;
    const name = nameOf(session);
    const chat = (
        <View testID="aparte-chat" style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets?.top ?? 0, paddingBottom: bottom }]}>
            <Thread key={`thread-${name}`} empty={empty} end={end} />
            <Questions />
            <Composer key={`composer-${name}`} placeholder={placeholder} toEnd={() => end.current?.()} />
            <Voice key={`voice-${name}`} session={session} />
        </View>
    );
    return (
        <ThemeContext.Provider value={colors}>
            <KitContext.Provider value={kit}>
                <SharedContext.Provider value={shared}>
                    {/* The keyboard covers the home indicator's room too: without that, a hole as high would stay over it. */}
                    {Own ? <Own>{chat}</Own> : <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={keyboardOffset - bottom} style={styles.fill}>{chat}</KeyboardAvoidingView>}
                </SharedContext.Provider>
            </KitContext.Provider>
        </ThemeContext.Provider>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    thread: { paddingHorizontal: 16, paddingVertical: 8 },
    mine: { alignSelf: 'flex-end', maxWidth: '85%', borderRadius: 18, borderEndEndRadius: 6, paddingHorizontal: 14, paddingVertical: 10, marginTop: 8, marginBottom: 16 },
    note: { alignSelf: 'center', textAlign: 'center', fontSize: 14, marginVertical: 12 },
    piece: { paddingBottom: 12 },
    foot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 12 },
    box: { borderWidth: 1, borderColor: 'transparent', borderRadius: 12, padding: 12, gap: 8 },
    asked: { flexGrow: 0, borderRadius: 12 },
    askedText: { padding: 12, gap: 8 },
    argument: { flexDirection: 'row', gap: 12 },
    argumentName: { width: '35%', fontSize: 14, lineHeight: 22 },
    value: { fontSize: 16, lineHeight: 22 },
    machine: { fontFamily: MONO, fontSize: 14, writingDirection: 'ltr' },
    machineBox: { direction: 'ltr' },
    questions: { flexGrow: 0, flexShrink: 1, maxHeight: '50%' },
    question: { marginHorizontal: 12, marginBottom: 12 },
    tint: { opacity: 0.08, borderRadius: 12 },
    strong: { fontWeight: '600' },
    composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, borderTopWidth: StyleSheet.hairlineWidth },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    down: { position: 'absolute', alignSelf: 'center', bottom: 12 },
    unseen: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', color: 'transparent' },
});
