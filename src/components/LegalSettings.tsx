import { useState } from 'react';
import { Alert, Linking, Modal, Pressable, ScrollView, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, X } from 'lucide-react-native';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../constants/theme';
import { LEGAL_DOCS, LegalDocModal, type LegalDocId } from './LegalDocModal';
import { useAppStore } from '../store';
import { LocationConsent } from '../services/legal/locationConsent';
import { LocationUseLog, type LocationUseEntry } from '../services/legal/locationUseLog';

// 설정 > 고급 > 약관 및 정책 — 약관 보기, 위치 이용 동의 철회·재동의(위치정보법 제24조),
// 위치정보 이용·제공 기록 열람(제16조 제2항·제24조 제3항).
export function LegalSettings({ titleStyle }: { titleStyle: StyleProp<TextStyle> }) {
  const styles = useStyles();
  const { Role } = useTheme();
  const consent = useAppStore((s) => s.legalConsent);
  const showToast = useAppStore((s) => s.showToast);
  const [doc, setDoc] = useState<LegalDocId | null>(null);
  const [log, setLog] = useState<LocationUseEntry[] | null>(null);
  const locationOn = consent?.location !== false;

  const withdraw = () => {
    Alert.alert(
      '위치 이용 동의를 철회할까요?',
      '날씨는 서울 기준으로 보이고, 집을 나서는 순간 감지·버스 정류장·걷는 시간이 멈춰요. 휴대폰에 남은 집·정류장 좌표와 위치 이용 기록도 지워요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '철회',
          style: 'destructive',
          onPress: () => {
            LocationConsent.withdraw()
              .then(() => showToast('위치 이용 동의를 철회했어요. 휴대폰 위치 권한도 끄려면 설정에서 꺼 주세요.', null, 'info'))
              .catch(() => showToast('철회하지 못했어요. 다시 시도해 주세요.', null, 'error'));
          },
        },
      ]
    );
  };

  const restore = () => {
    LocationConsent.restore()
      .then(() => showToast('위치 이용에 다시 동의했어요. 집은 다시 등록해 주세요.'))
      .catch(() => showToast('다시 동의하지 못했어요. 다시 시도해 주세요.', null, 'error'));
  };

  const openLog = () => {
    LocationUseLog.list().then(setLog).catch(() => setLog([]));
  };

  const agreedAt = consent ? new Date(consent.at).toLocaleDateString('ko-KR') : null;

  return (
    <View>
      <Text style={titleStyle}>약관 및 정책</Text>
      {(Object.keys(LEGAL_DOCS) as LegalDocId[]).map((id) => (
        <Pressable key={id} style={styles.link} onPress={() => setDoc(id)} accessibilityRole="button">
          <Text style={styles.linkText}>{LEGAL_DOCS[id].title}</Text>
          <ChevronRight size={18} color={Role.textMuted} />
        </Pressable>
      ))}
      <Pressable style={styles.link} onPress={openLog} accessibilityRole="button">
        <Text style={styles.linkText}>위치정보 이용·제공 기록</Text>
        <ChevronRight size={18} color={Role.textMuted} />
      </Pressable>

      <View style={styles.box}>
        <Text style={styles.status}>
          {agreedAt ? `${agreedAt}에 동의했어요. ` : ''}
          위치 이용: {locationOn ? '동의함' : '철회함 — 위치를 쓰지 않아요'}
        </Text>
        <View style={styles.actions}>
          {locationOn ? (
            <Pressable onPress={withdraw} hitSlop={10} accessibilityRole="button">
              <Text style={styles.danger}>위치 이용 동의 철회</Text>
            </Pressable>
          ) : (
            <Pressable onPress={restore} hitSlop={10} accessibilityRole="button">
              <Text style={styles.action}>위치 이용에 다시 동의</Text>
            </Pressable>
          )}
          <Pressable onPress={() => Linking.openSettings().catch(() => {})} hitSlop={10} accessibilityRole="button">
            <Text style={styles.action}>휴대폰 위치 권한 설정</Text>
          </Pressable>
        </View>
        <Text style={styles.help}>잠시 멈추려면 휴대폰 설정에서 위치 권한을 끄면 돼요. 다시 켜면 이어서 써요.</Text>
      </View>

      <LegalDocModal doc={doc} onClose={() => setDoc(null)} />
      <UseLogModal entries={log} onClose={() => setLog(null)} />
    </View>
  );
}

function UseLogModal({ entries, onClose }: { entries: LocationUseEntry[] | null; onClose: () => void }) {
  const styles = useStyles();
  const { Role } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={entries !== null} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modal, { paddingTop: insets.top }]}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle} accessibilityRole="header">위치정보 이용·제공 기록</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="닫기">
            <X size={22} color={Role.textMuted} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={[styles.modalContent, { paddingBottom: insets.bottom + Space.xxl }]}>
          <Text style={styles.help}>
            위치를 앱 밖으로 보낸 날과 목적·받는 곳이에요. 좌표는 기록하지 않고, 6개월이 지나면 지워요.
          </Text>
          {entries && entries.length === 0 ? <Text style={styles.status}>아직 기록이 없어요.</Text> : null}
          {entries?.map((e) => (
            <View key={`${e.date}|${e.purpose}|${e.recipient}`} style={styles.entry}>
              <Text style={styles.entryTitle}>{e.date} · {e.purpose} · {e.count}번</Text>
              <Text style={styles.entrySub}>{e.recipient} — {e.method}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ Role }) => ({
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  linkText: {
    fontSize: FontSize.body,
    color: Role.textStrong,
  },
  box: {
    marginTop: Space.sm,
    padding: Space.md,
    borderRadius: Radius.md,
    backgroundColor: Role.surfaceSoft,
    gap: Space.sm,
  },
  status: {
    fontSize: FontSize.label,
    lineHeight: 19,
    color: Role.textSub,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.lg,
  },
  action: {
    fontSize: FontSize.label,
    fontWeight: '600',
    color: Role.actionText,
  },
  danger: {
    fontSize: FontSize.label,
    fontWeight: '600',
    color: Role.dangerText,
  },
  help: {
    fontSize: FontSize.caption,
    lineHeight: 17,
    color: Role.textMuted,
  },
  modal: {
    flex: 1,
    backgroundColor: Role.surface,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.xl,
    paddingVertical: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: Role.border,
  },
  modalTitle: {
    flex: 1,
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Role.text,
  },
  modalContent: {
    paddingHorizontal: Space.xl,
    paddingTop: Space.lg,
    gap: Space.md,
  },
  entry: {
    gap: 2,
  },
  entryTitle: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Role.textStrong,
  },
  entrySub: {
    fontSize: FontSize.caption,
    color: Role.textMuted,
  },
}));
