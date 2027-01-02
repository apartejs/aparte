import { memo, useMemo, type ReactNode } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { blocksOf, placeOf, readBlock, spansOf, type Block, type Span } from './markdown-parse.js';
import { useTheme, type AparteTheme } from './theme.js';

/** What draws the text of a reply. */
export interface AparteMarkdownProps {
    /**
     * One block of the reply as the model wrote it: a paragraph, a list, a table, a code block. The
     * chat cuts a reply there and draws one after the other, so what is being read stays in place
     * while the rest is written. For a whole text in one piece, draw its segment: `renderSegment`.
     */
    text: string;
    /** It is still being written. */
    streaming: boolean;
}

/** Every phone has one. iOS knows no `monospace`. */
export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** The web's scale, over a text of 16. */
const HEADING: Readonly<Record<number, number>> = { 1: 26, 2: 21, 3: 18 };

function inline(spans: readonly Span[], t: AparteTheme): ReactNode[] {
    return spans.map((span, i) => {
        if (typeof span === 'string') return span;
        switch (span.kind) {
            case 'code': return <Text key={i} style={{ fontFamily: MONO, backgroundColor: t.code }}>{span.text}</Text>;
            case 'bold': return <Text key={i} style={styles.bold}>{inline(span.of, t)}</Text>;
            case 'italic': return <Text key={i} style={styles.italic}>{inline(span.of, t)}</Text>;
            case 'link': {
                const place = placeOf(span);
                return (
                    <Text key={i} accessibilityRole="link" onPress={() => { Linking.openURL(span.url).catch(() => undefined); }}>
                        <Text style={{ color: t.accent, textDecorationLine: 'underline' }}>{inline(span.of, t)}</Text>
                        {/* Set apart from the words: one of them may turn what follows it around. */}
                        {place !== null && <Text style={{ color: t.muted }}>{`\u2066 (${place})\u2069`}</Text>}
                    </Text>
                );
            }
        }
    });
}

/** Code reads left to right in every language. */
export function Code({ text }: { text: string }): ReactNode {
    const t = useTheme();
    const body = <Text selectable style={{ color: t.text, fontFamily: MONO, fontSize: 14, writingDirection: 'ltr' }}>{text}</Text>;
    return <ScrollView horizontal style={[styles.code, { backgroundColor: t.code }]} contentContainerStyle={styles.codeText}>{body}</ScrollView>;
}

function draw(block: Block, t: AparteTheme): ReactNode {
    const body = [styles.text, { color: t.text }];
    switch (block.kind) {
        case 'code': return <Code text={block.text} />;
        case 'rule': return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />;
        case 'heading': return <Text accessibilityRole="header" selectable style={{ color: t.text, fontWeight: '600', fontSize: HEADING[block.level] ?? 16 }}>{inline(spansOf(block.text), t)}</Text>;
        case 'quote': return <View style={[styles.quote, { borderColor: t.border }]}><Text selectable style={body}>{inline(spansOf(block.text), t)}</Text></View>;
        case 'list': return (
            <View style={{ gap: 4 }}>
                {block.items.map(({ indent, mark, text }, i) => (
                    <View key={i} style={[styles.item, { marginStart: indent * 6 }]}>
                        <Text style={body}>{mark}</Text>
                        <Text selectable style={[body, styles.fill]}>{inline(spansOf(text), t)}</Text>
                    </View>
                ))}
            </View>
        );
        // One line per cell, its heading said with it: a grid does not fit a phone, and a voice would lose the column.
        case 'table': return (
            <View style={{ gap: 12 }}>
                {block.rows.map((row, i) => (
                    <Text key={i} selectable style={body}>
                        {row.flatMap((cell, c) => [
                            c > 0 ? '\n' : '',
                            block.heads[c] ? <Text key={c} style={{ color: t.muted }}>{inline(spansOf(block.heads[c]), t)}{': '}</Text> : '',
                            ...inline(spansOf(cell.replace(/<br\s*\/?>/gi, '\n')), t).map((part, p) => <Text key={`${c}.${p}`}>{part}</Text>),
                        ])}
                    </Text>
                ))}
            </View>
        );
        case 'paragraph': return <Text selectable style={body}>{inline(spansOf(block.text), t)}</Text>;
    }
}

/** One block, drawn again when its own text changes and only then. */
const OneBlock = memo(function OneBlock({ source }: { source: string }): ReactNode {
    const t = useTheme();
    return draw(readBlock(source), t);
});

/**
 * Headings, lists, tables, quotes, code, bold, italic, links to the web and to an e-mail address, each
 * followed by where it goes, when its words do not say it.
 * The rest shows as it is written. For more, give the chat your own: `<AparteChat markdown={Mine}>`.
 */
export function AparteMarkdown({ text }: AparteMarkdownProps): ReactNode {
    const blocks = useMemo(() => blocksOf(text), [text]);
    return <View style={{ gap: 12 }}>{blocks.map((source, i) => <OneBlock key={i} source={source} />)}</View>;
}

const styles = StyleSheet.create({
    text: { fontSize: 16, lineHeight: 24 },
    bold: { fontWeight: '700' },
    italic: { fontStyle: 'italic' },
    item: { flexDirection: 'row', gap: 8 },
    fill: { flex: 1 },
    quote: { borderStartWidth: 2, paddingStart: 12 },
    code: { borderRadius: 12, direction: 'ltr' },
    codeText: { padding: 12 },
});
