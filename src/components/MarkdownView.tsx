// 메모 마크다운 그리기 — 해석은 utils/markdown.ts, 여기는 모양만.
// 체크박스는 누르면 onToggle(원문 줄 번호)로 알린다. 링크는 http(s)만 열린다(해석 단계에서 걸러짐).
import React from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../constants/theme';
import { parseMarkdown, plainText, type Block, type Inline } from '../utils/markdown';

interface Props {
  text: string;
  onToggle?: (line: number) => void;
  maxBlocks?: number; // 목록에서 접어 보일 때 — 넘치면 잘린다
}

export function MarkdownView({ text, onToggle, maxBlocks }: Props) {
  const styles = useStyles();
  const all = parseMarkdown(text);
  const blocks = maxBlocks ? all.slice(0, maxBlocks) : all;
  return (
    <View style={styles.root}>
      {blocks.map((b, i) => <BlockView key={i} block={b} onToggle={onToggle} />)}
    </View>
  );
}

export function countBlocks(text: string): number {
  return parseMarkdown(text).length;
}

function BlockView({ block, onToggle }: { block: Block; onToggle?: (line: number) => void }) {
  const styles = useStyles();
  const { Role } = useTheme();
  switch (block.kind) {
    case 'blank':
      return <View style={styles.blank} />;
    case 'rule':
      return <View style={styles.rule} />;
    case 'code':
      return <Text style={styles.codeBlock} selectable>{block.text}</Text>;
    case 'heading':
      return (
        <Text style={[styles.text, block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3]} accessibilityRole="header" selectable>
          <Inlines nodes={block.inline} />
        </Text>
      );
    case 'quote':
      return <View style={styles.quote}><Text style={[styles.text, styles.quoteText]} selectable><Inlines nodes={block.inline} /></Text></View>;
    case 'bullet':
    case 'ordered':
      return (
        <View style={[styles.listRow, { paddingLeft: block.indent * 16 }]}>
          <Text style={styles.marker}>{block.kind === 'bullet' ? '•' : `${block.n}.`}</Text>
          <Text style={[styles.text, styles.listText]} selectable><Inlines nodes={block.inline} /></Text>
        </View>
      );
    case 'check':
      return (
        <Pressable
          style={[styles.listRow, { paddingLeft: block.indent * 16 }]}
          onPress={onToggle ? () => onToggle(block.line) : undefined}
          disabled={!onToggle}
          hitSlop={6}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: block.checked }}
          accessibilityLabel={plainText(block.inline)}
        >
          <View style={[styles.box, block.checked && styles.boxOn]}>
            {block.checked ? <Check size={13} color={Role.onAction} strokeWidth={3} /> : null}
          </View>
          <Text style={[styles.text, styles.listText, block.checked && styles.checkedText]}><Inlines nodes={block.inline} /></Text>
        </Pressable>
      );
    case 'paragraph':
      return <Text style={styles.text} selectable><Inlines nodes={block.inline} /></Text>;
  }
}

function Inlines({ nodes }: { nodes: Inline[] }) {
  const styles = useStyles();
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.kind) {
          case 'text': return <Text key={i}>{n.text}</Text>;
          case 'code': return <Text key={i} style={styles.codeInline}>{n.text}</Text>;
          case 'bold': return <Text key={i} style={styles.bold}><Inlines nodes={n.children} /></Text>;
          case 'italic': return <Text key={i} style={styles.italic}><Inlines nodes={n.children} /></Text>;
          case 'strike': return <Text key={i} style={styles.strike}><Inlines nodes={n.children} /></Text>;
          case 'link':
            return (
              <Text key={i} style={styles.link} onPress={() => Linking.openURL(n.url).catch(() => {})} accessibilityRole="link">
                <Inlines nodes={n.children} />
              </Text>
            );
        }
      })}
    </>
  );
}

const useStyles = makeStyles(({ Role }) => ({
  root: { gap: 2 },
  text: { fontSize: FontSize.body, lineHeight: 21, color: Role.text },
  h1: { fontSize: FontSize.title, lineHeight: 27, fontWeight: '700', marginTop: Space.xs },
  h2: { fontSize: FontSize.heading, lineHeight: 24, fontWeight: '700', marginTop: Space.xs },
  h3: { fontSize: FontSize.body, fontWeight: '700' },
  blank: { height: Space.sm },
  rule: { height: 1, backgroundColor: Role.border, marginVertical: Space.sm },
  quote: { borderLeftWidth: 3, borderLeftColor: Role.border, paddingLeft: Space.sm },
  quoteText: { color: Role.textSub },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.sm, minHeight: 24 },
  marker: { fontSize: FontSize.body, lineHeight: 21, color: Role.textSub, minWidth: 14 },
  listText: { flex: 1 },
  box: {
    width: 18, height: 18, marginTop: 2, borderRadius: 5, borderWidth: 1.5, borderColor: Role.textMuted,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { backgroundColor: Role.done, borderColor: Role.done },
  checkedText: { color: Role.textMuted, textDecorationLine: 'line-through' },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  strike: { textDecorationLine: 'line-through' },
  link: { color: Role.actionText, textDecorationLine: 'underline' },
  codeInline: { fontFamily: 'monospace', backgroundColor: Role.surfaceSoft, fontSize: FontSize.label },
  codeBlock: {
    fontFamily: 'monospace', fontSize: FontSize.label, color: Role.text,
    backgroundColor: Role.surfaceSoft, borderRadius: Radius.sm, padding: Space.sm,
  },
}));
