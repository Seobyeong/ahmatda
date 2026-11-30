import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, FlatList, KeyboardAvoidingView, Modal, Pressable, Text, TextInput, View,
  type NativeSyntheticEvent, type TextInputSelectionChangeEventData,
} from 'react-native';
import { Bell, X } from 'lucide-react-native';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../constants/theme';
import { Button } from './ui';
import { MarkdownView, countBlocks } from './MarkdownView';
import { TimeInput } from './TimeInput';
import { MEMO_TEXT_MAX, useAppStore, type Memo } from '../store';
import { checkboxProgress, toggleCheckbox, toggleLinePrefix, wrapSelection, type Selection } from '../utils/markdown';
import { customReminder, formatReminder, reminderPresets } from '../utils/memoReminder';
import { MemoExport, type ExportResult } from '../services/memo/MemoExport';
import { isExactAlarmPermitted } from '../services/notification/exactAlarm';
import { NotificationService } from '../services/notification/NotificationService';

// 빠른 메모 — [떠나기] 옆 버튼으로 연다. 급할 때 바로 쓰도록 입력칸에 곧장 커서가 간다.
// 체크리스트와는 따로 놀고, 날이 바뀌어도 지울 때까지 남는다.
// 마크다운으로 쓰면(# 제목, - 목록, - [ ] 할 일, **굵게**) 목록에서 서식대로 보이고, 체크박스는 눌러서 체크한다.
// 정한 시각에 알림(리마인더)을 걸 수 있고, .md 파일로 내보낼 수 있다.
const COLLAPSED_BLOCKS = 8;

const TOOLS: Array<{ label: string; a11y: string; apply: (t: string, s: Selection) => { text: string; selection: Selection } }> = [
  { label: '☐ 할 일', a11y: '할 일 체크박스', apply: (t, s) => toggleLinePrefix(t, s, '- [ ] ') },
  { label: '• 목록', a11y: '목록', apply: (t, s) => toggleLinePrefix(t, s, '- ') },
  { label: '# 제목', a11y: '제목', apply: (t, s) => toggleLinePrefix(t, s, '# ') },
  { label: 'B 굵게', a11y: '굵게', apply: (t, s) => wrapSelection(t, s, '**') },
];

const EXPORT_MESSAGE: Record<Exclude<ExportResult, 'shared'>, string> = {
  unavailable: '이 기기에서는 파일 공유를 쓸 수 없어요.',
  failed: '내보내지 못했어요. 다시 시도해 주세요.',
};

type Picking = { target: 'draft' } | { target: 'memo'; id: string } | null;

export function MemoModal({ visible, onClose, focusId }: { visible: boolean; onClose: () => void; focusId?: string | null }) {
  const styles = useStyles();
  const { Role } = useTheme();
  const memos = useAppStore((s) => s.memos);
  const addMemo = useAppStore((s) => s.addMemo);
  const updateMemo = useAppStore((s) => s.updateMemo);
  const deleteMemo = useAppStore((s) => s.deleteMemo);
  const setMemoReminder = useAppStore((s) => s.setMemoReminder);

  const [draft, setDraft] = useState('');
  // 커서 위치는 따라가기만 하고, 입력칸에 밀어 넣는 건 버튼을 눌렀을 때 한 번뿐이다 —
  // selection을 계속 쥐고 있으면 안드로이드에서 한글 조합 중에 커서가 튄다.
  const selectionRef = useRef<Selection>({ start: 0, end: 0 });
  const [pendingSelection, setPendingSelection] = useState<Selection | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftReminder, setDraftReminder] = useState<number | null>(null);
  const [picking, setPicking] = useState<Picking>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  // 방금 지운 메모 하나만 되돌릴 수 있다. 모달 위라 대시보드 토스트가 가려져 안쪽에 둔다.
  const [undo, setUndo] = useState<(() => void) | null>(null);
  const listRef = useRef<FlatList<Memo>>(null);
  const inputRef = useRef<TextInput>(null);

  // 리마인더를 눌러 들어왔으면 그 메모를 펼치고 그 자리로 — 한 번만 (체크할 때마다 튀지 않게).
  // 앱이 꺼져 있다 알림으로 켜지면 메모 복원보다 먼저 열릴 수 있어, 찾을 때까지는 memos가 바뀔 때마다 다시 본다.
  const focusedFor = useRef<string | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!visible || !focusId) { focusedFor.current = null; return; }
    if (focusedFor.current === focusId) return;
    const index = memos.findIndex((m) => m.id === focusId);
    if (index < 0) return;
    focusedFor.current = focusId;
    setExpanded((prev) => new Set(prev).add(focusId));
    const frame = requestAnimationFrame(() => listRef.current?.scrollToIndex({ index, viewPosition: 0, animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [visible, focusId, memos]);
  useEffect(() => () => { if (retryTimer.current) clearTimeout(retryTimer.current); }, []);

  const resetComposer = () => {
    setDraft('');
    selectionRef.current = { start: 0, end: 0 };
    setEditingId(null);
    setDraftReminder(null);
    if (picking?.target === 'draft') setPicking(null);
  };

  const handleSave = () => {
    if (editingId) {
      if (updateMemo(editingId, draft)) resetComposer();
      return;
    }
    // 고른 알림 시각이 쓰는 사이에 지났으면 저장하지 않고 다시 고르게 한다 — 조용히 안 울리면 안 된다
    if (draftReminder && draftReminder <= Date.now()) {
      setPickerError('알림 시각이 지났어요. 다시 골라 주세요.');
      setPicking({ target: 'draft' });
      return;
    }
    if (addMemo(draft, draftReminder ?? undefined)) { resetComposer(); setNotice(null); }
  };

  const handleEdit = (memo: Memo) => {
    // 고치고 있는 그 메모를 다시 누르면 입력칸으로 돌아가기만 한다 (고친 글을 원문으로 되돌리지 않게)
    if (editingId === memo.id) {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    // 쓰던 것(새 글·고른 알림, 또는 고치던 메모의 바뀐 글)이 있으면 덮어쓰기 전에 묻는다
    const original = editingId ? memos.find((m) => m.id === editingId)?.text : undefined;
    const unsaved = editingId
      ? draft.trim() !== (original ?? '').trim()
      : !!draft.trim() || draftReminder !== null;
    if (unsaved) {
      Alert.alert('쓰던 메모가 있어요', '버리고 이 메모를 고칠까요?', [
        { text: '계속 쓰기', style: 'cancel' },
        { text: '버리고 고치기', style: 'destructive', onPress: () => startEdit(memo) },
      ]);
      return;
    }
    startEdit(memo);
  };

  const startEdit = (memo: Memo) => {
    setDraftReminder(null);
    setNotice(null);
    setPickerError(null);
    setEditingId(memo.id);
    setDraft(memo.text);
    selectionRef.current = { start: memo.text.length, end: memo.text.length };
    setPicking(null);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleDelete = (id: string) => {
    // 고치던 메모를 지우면 고친 글은 남겨 새 메모로 저장할 수 있게 한다 (되돌리기는 원래 메모만 살린다)
    if (editingId === id) setEditingId(null);
    const restore = deleteMemo(id);
    setUndo(() => restore);
  };

  const handleExport = async (list: Memo[]) => {
    const result = await MemoExport.share(list);
    setNotice(result === 'shared' ? null : EXPORT_MESSAGE[result]);
  };

  const handleClose = () => {
    // 고치던 중이면 그만둔다 — 다시 열었을 때(다른 메모의 알림으로도) 예전 메모에 덮어쓰지 않게
    if (editingId) resetComposer();
    setUndo(null);
    setNotice(null);
    setPicking(null);
    onClose();
  };

  const applyTool = (tool: (typeof TOOLS)[number]) => {
    const next = tool.apply(draft, selectionRef.current);
    setDraft(next.text.slice(0, MEMO_TEXT_MAX));
    selectionRef.current = next.selection;
    setPendingSelection(next.selection);
    inputRef.current?.focus();
  };

  const pickReminder = (at: number | null) => {
    // 고르는 사이 시각이 지났으면 걸지 않는다 — 조용히 안 울리면 안 된다. 안내는 열린 고르기 칸 안에
    // (목록 아래쪽 메모면 위의 안내 줄이 화면 밖이라 안 보인다)
    if (at !== null && at <= Date.now()) {
      setPickerError('알림 시각이 지났어요. 다시 골라 주세요.');
      return;
    }
    setPickerError(null);
    if (picking?.target === 'draft') setDraftReminder(at);
    if (picking?.target === 'memo') setMemoReminder(picking.id, at);
    setPicking(null);
  };

  const now = Date.now();
  const composerHeader = (
    <View>
      <View style={styles.inputBox}>
        <TextInput
          ref={inputRef}
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          selection={pendingSelection ?? undefined}
          onSelectionChange={(e: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
            selectionRef.current = e.nativeEvent.selection;
            if (pendingSelection) setPendingSelection(null); // 한 번 적용됐으면 놓아준다
          }}
          placeholder={'잊기 전에 적어 두세요\n- [ ] 할 일   # 제목   **굵게**'}
          placeholderTextColor={Role.placeholder}
          multiline
          maxLength={MEMO_TEXT_MAX}
          autoFocus={!focusId}
          accessibilityLabel={editingId ? '메모 고치기' : '메모 입력'}
        />
        <View style={styles.tools}>
          {TOOLS.map((tool) => (
            <Pressable
              key={tool.label}
              style={({ pressed }) => [styles.tool, pressed && styles.pressed]}
              onPress={() => applyTool(tool)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`${tool.a11y} 넣기`}
            >
              <Text style={styles.toolText}>{tool.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.composerFooter}>
          {editingId ? (
            <Text style={styles.meta}>고치는 중 — 알림은 메모의 [알림]에서</Text>
          ) : (
            <Pressable
              style={({ pressed }) => [styles.reminderChip, draftReminder ? styles.reminderChipOn : null, pressed && styles.pressed]}
              onPress={() => { setPickerError(null); setPicking(picking?.target === 'draft' ? null : { target: 'draft' }); }}
              accessibilityRole="button"
              accessibilityLabel={draftReminder ? `알림 ${formatReminder(draftReminder)}, 바꾸기` : '알림 추가'}
            >
              <Bell size={14} color={draftReminder ? Role.actionText : Role.textSub} />
              <Text style={[styles.reminderChipText, draftReminder ? styles.reminderChipTextOn : null]}>
                {draftReminder ? formatReminder(draftReminder) : '알림'}
              </Text>
            </Pressable>
          )}
          <View style={styles.footerButtons}>
            {editingId ? <Button label="취소" variant="neutral" size="sm" pill onPress={resetComposer} /> : null}
            <Button label={editingId ? '고치기' : '저장'} size="sm" pill onPress={handleSave} disabled={!draft.trim()} />
          </View>
        </View>
        {picking?.target === 'draft' ? (
          <ReminderPicker current={draftReminder} error={pickerError} onPick={pickReminder} onCancel={() => { setPicking(null); setPickerError(null); }} />
        ) : null}
      </View>

      {undo ? (
        <View style={styles.noticeRow}>
          <Text style={styles.noticeText}>메모를 지웠어요.</Text>
          <Button label="되돌리기" variant="text" size="sm" onPress={() => { undo(); setUndo(null); }} />
        </View>
      ) : null}
      {notice ? (
        <View style={styles.noticeRow}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        // Android 15+는 화면이 가장자리까지 그려져(edge-to-edge) 키보드가 떠도 창이 줄지 않는다 —
        // 두 플랫폼 모두 키보드 높이만큼 밀어 올린다 (2026-11-30 에뮬레이터에서 시트가 키보드에 가려짐)
        behavior="padding">
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>메모</Text>
            <View style={styles.headerRight}>
              {memos.length > 1 ? (
                <Button label="모두 .md로" variant="text" size="sm" onPress={() => handleExport(memos)} accessibilityLabel="메모 모두 마크다운 파일로 내보내기" />
              ) : null}
              <Pressable onPress={handleClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="메모 닫기">
                <X size={20} color={Role.textMuted} />
              </Pressable>
            </View>
          </View>

          <FlatList
            ref={listRef}
            data={memos}
            keyExtractor={(m) => m.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.list}
            ListHeaderComponent={composerHeader}
            ListEmptyComponent={<Text style={styles.empty}>아직 메모가 없어요.</Text>}
            // 아직 그려지지 않은 줄이면 한 번만 다시 시도한다 (목록이 줄었으면 범위 안으로)
            onScrollToIndexFailed={({ index }) => {
              if (retryTimer.current) return;
              retryTimer.current = setTimeout(() => {
                retryTimer.current = null;
                const last = useAppStore.getState().memos.length - 1;
                if (last >= 0) listRef.current?.scrollToIndex({ index: Math.min(index, last), animated: true });
              }, 250);
            }}
            renderItem={({ item }) => (
              <MemoRow
                memo={item}
                now={now}
                highlighted={item.id === focusId || item.id === editingId}
                expanded={expanded.has(item.id)}
                onToggleExpand={() => setExpanded((prev) => {
                  const next = new Set(prev);
                  if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
                  return next;
                })}
                // 고치는 중인 메모는 목록에서 체크하지 않는다 — 저장할 때 입력칸의 글이 체크를 덮어쓴다
                onToggleCheck={editingId === item.id ? undefined : (line) => updateMemo(item.id, toggleCheckbox(item.text, line))}
                onEdit={() => handleEdit(item)}
                onReminder={() => { setPickerError(null); setPicking(picking?.target === 'memo' && picking.id === item.id ? null : { target: 'memo', id: item.id }); }}
                onExport={() => handleExport([item])}
                onDelete={() => handleDelete(item.id)}
                picker={picking?.target === 'memo' && picking.id === item.id
                  ? <ReminderPicker current={item.remindAt ?? null} error={pickerError} onPick={pickReminder} onCancel={() => { setPicking(null); setPickerError(null); }} />
                  : null}
              />
            )}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface RowProps {
  memo: Memo;
  now: number;
  highlighted: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleCheck?: (line: number) => void;
  onEdit: () => void;
  onReminder: () => void;
  onExport: () => void;
  onDelete: () => void;
  picker: React.ReactNode;
}

function MemoRow({ memo, now, highlighted, expanded, onToggleExpand, onToggleCheck, onEdit, onReminder, onExport, onDelete, picker }: RowProps) {
  const styles = useStyles();
  const { Role } = useTheme();
  const long = countBlocks(memo.text) > COLLAPSED_BLOCKS;
  const progress = checkboxProgress(memo.text);
  const reminderLabel = memo.remindAt
    ? memo.remindAt > now ? `알림 ${formatReminder(memo.remindAt, new Date(now))}` : '알림 끝남'
    : null;

  return (
    <View style={[styles.row, highlighted && styles.rowHighlighted]}>
      <View style={styles.rowTop}>
        <View style={styles.rowText}>
          <MarkdownView text={memo.text} onToggle={onToggleCheck} maxBlocks={long && !expanded ? COLLAPSED_BLOCKS : undefined} />
          {long ? (
            <Pressable onPress={onToggleExpand} hitSlop={8} accessibilityRole="button">
              <Text style={styles.more}>{expanded ? '접기' : '더 보기'}</Text>
            </Pressable>
          ) : null}
        </View>
        <Pressable onPress={onDelete} hitSlop={10} accessibilityRole="button" accessibilityLabel="메모 지우기">
          <X size={16} color={Role.textMuted} />
        </Pressable>
      </View>
      <View style={styles.rowMeta}>
        <Text style={styles.meta}>
          {formatMemoTime(memo.createdAt)}
          {progress.total > 0 ? ` · ${progress.done}/${progress.total}` : ''}
          {reminderLabel ? ` · ${reminderLabel}` : ''}
        </Text>
        <View style={styles.rowActions}>
          <Button label="수정" variant="text" size="sm" onPress={onEdit} accessibilityLabel="메모 수정" />
          <Button label="알림" variant="text" size="sm" onPress={onReminder} accessibilityLabel="메모 알림 정하기" />
          <Button label=".md" variant="text" size="sm" onPress={onExport} accessibilityLabel="이 메모를 마크다운 파일로 내보내기" />
        </View>
      </View>
      {picker}
    </View>
  );
}

// 알림 시각 고르기 — 자주 쓰는 시각 + 직접(오늘·내일·모레 + 시각)
function ReminderPicker({ current, error, onPick, onCancel }: {
  current: number | null; error: string | null; onPick: (at: number | null) => void; onCancel: () => void;
}) {
  const styles = useStyles();
  const now = new Date();
  const [custom, setCustom] = useState(false);
  // 정확한 알람이 꺼져 있으면 몇 분 늦게 울릴 수 있다 — 고르기 전에 알려준다
  const [exact, setExact] = useState(true);
  useEffect(() => { isExactAlarmPermitted().then(setExact).catch(() => {}); }, []);
  const [day, setDay] = useState(0);
  const [time, setTime] = useState('09:00');
  const customAt = customReminder(now, day, time);

  return (
    <View style={styles.picker}>
      {error ? <Text style={styles.pickerError} accessibilityLiveRegion="polite">{error}</Text> : null}
      {!exact ? (
        <View style={styles.exactRow}>
          <Text style={[styles.meta, styles.exactText]}>'알람 및 리마인더'가 꺼져 있어 몇 분 늦게 울릴 수 있어요.</Text>
          <Button label="켜기" variant="text" size="sm" onPress={() => NotificationService.openExactAlarmSettings()} />
        </View>
      ) : null}
      {!custom ? (
        <>
          <View style={styles.pickerChips}>
            {reminderPresets(now).map((p) => (
              <Button key={p.id} label={p.label} variant="soft" size="sm" pill onPress={() => onPick(p.at)} />
            ))}
            <Button label="직접 정하기" variant="soft" size="sm" pill onPress={() => setCustom(true)} style={styles.outlined} />
          </View>
          <View style={styles.pickerFooter}>
            {current ? <Button label="알림 끄기" variant="text" size="sm" onPress={() => onPick(null)} textStyle={styles.danger} /> : <View />}
            <Button label="닫기" variant="text" size="sm" onPress={onCancel} />
          </View>
        </>
      ) : (
        <>
          <View style={styles.pickerChips}>
            {['오늘', '내일', '모레'].map((label, i) => (
              <Button key={label} label={label} variant={day === i ? 'primary' : 'soft'} size="sm" pill onPress={() => setDay(i)} />
            ))}
          </View>
          <TimeInput value={time} onChange={setTime} compact />
          <Text style={styles.meta}>{customAt ? formatReminder(customAt) : '이미 지난 시각이에요'}</Text>
          <View style={styles.pickerFooter}>
            <Button label="뒤로" variant="text" size="sm" onPress={() => setCustom(false)} />
            <Button label="이 시각에 알림" size="sm" pill disabled={!customAt} onPress={() => customAt && onPick(customAt)} />
          </View>
        </>
      )}
    </View>
  );
}

// 오늘이면 시각만, 아니면 날짜와 시각.
export function formatMemoTime(ms: number, now = new Date()): string {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? `오늘 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

const useStyles = makeStyles(({ Role }) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.4)' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: Role.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingBottom: Space.lg,
  },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Space.xl, paddingTop: 18, paddingBottom: Space.sm,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  title: { fontSize: FontSize.heading, fontWeight: '700', color: Role.text },
  inputBox: { gap: Space.sm },
  input: {
    minHeight: 96, maxHeight: 220,
    paddingHorizontal: Space.md, paddingVertical: 10,
    borderRadius: Radius.md, backgroundColor: Role.surfaceSoft,
    fontSize: FontSize.body, color: Role.text, textAlignVertical: 'top',
  },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.xs },
  tool: {
    minHeight: 32, paddingHorizontal: 10, justifyContent: 'center',
    borderRadius: Radius.sm, borderWidth: 1, borderColor: Role.border,
  },
  toolText: { fontSize: FontSize.label, color: Role.textSub, fontWeight: '600' },
  pressed: { opacity: 0.7 },
  composerFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.sm },
  footerButtons: { flexDirection: 'row', gap: Space.sm },
  reminderChip: {
    flexDirection: 'row', alignItems: 'center', gap: Space.xs, minHeight: 32,
    paddingHorizontal: 10, borderRadius: Radius.pill, backgroundColor: Role.surfaceSoft,
  },
  reminderChipOn: { backgroundColor: Role.actionSoft },
  reminderChipText: { fontSize: FontSize.label, color: Role.textSub },
  reminderChipTextOn: { color: Role.actionText, fontWeight: '600' },
  noticeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Space.sm },
  noticeText: { fontSize: FontSize.caption, color: Role.textSub, flexShrink: 1 },
  list: { paddingHorizontal: Space.xl, paddingTop: Space.sm },
  empty: { marginTop: Space.md, fontSize: FontSize.label, color: Role.textMuted },
  row: { paddingVertical: Space.md, borderBottomWidth: 1, borderBottomColor: Role.border, gap: Space.xs },
  rowHighlighted: { backgroundColor: Role.actionSoft, marginHorizontal: -Space.sm, paddingHorizontal: Space.sm, borderRadius: Radius.md },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.md },
  rowText: { flex: 1 },
  more: { marginTop: Space.xs, fontSize: FontSize.label, color: Role.actionText, fontWeight: '600' },
  rowMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.sm },
  rowActions: { flexDirection: 'row', gap: Space.md },
  meta: { fontSize: FontSize.caption, color: Role.textMuted, flexShrink: 1 },
  picker: { marginTop: Space.sm, padding: Space.md, borderRadius: Radius.md, backgroundColor: Role.surfaceSoft, gap: Space.sm },
  pickerChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  pickerFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  danger: { color: Role.dangerText },
  pickerError: { fontSize: FontSize.label, color: Role.dangerText },
  exactRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  exactText: { flex: 1 },
  // 고르기 칸이 옅은 회색이라 같은 색 버튼은 모양이 안 보인다 — 테두리로 구분 (2026-11-30 에뮬레이터)
  outlined: { borderWidth: 1, borderColor: Role.border, backgroundColor: Role.surface },
}));
