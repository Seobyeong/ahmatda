import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronRight } from 'lucide-react-native';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../constants/theme';
import { Mascot } from '../components/Mascot';
import { Button } from '../components/ui';
import { LegalDocModal, type LegalDocId } from '../components/LegalDocModal';
import { useAppStore } from '../store';
import { HomeGeofence } from '../services/departure/homeGeofence';
import { StopGeofence } from '../services/transit/stopGeofence';
import { AwayPlaceService } from '../services/departure/AwayPlaceService';

// 약관 동의 — 처음 시작할 때(온보딩 전), 그리고 다시 동의받아야 하는 약관 버전이 나왔을 때 (legal/consent.ts).
// 위치를 쓰는 기능이 앱의 중심(날씨 지역·외출 감지)이라 위치기반서비스 동의도 필수로 받고, 철회는 설정에서 한다
// (위치기반서비스 이용약관 제7조). 개인정보처리방침은 동의가 아니라 확인(고지)이다.
type Key = 'age14' | 'terms' | 'location';

const ITEMS: Array<{ key: Key; label: string; doc: LegalDocId | null }> = [
  { key: 'age14', label: '[필수] 만 14세 이상이에요', doc: null },
  { key: 'terms', label: '[필수] 이용약관에 동의해요', doc: 'terms' },
  { key: 'location', label: '[필수] 위치기반서비스 이용약관과 개인위치정보 이용에 동의해요', doc: 'location' },
];

export function ConsentScreen() {
  const styles = useStyles();
  const { Role } = useTheme();
  const insets = useSafeAreaInsets();
  const acceptLegal = useAppStore((s) => s.acceptLegal);
  const renewing = useAppStore((s) => s.legalConsent !== null);
  const [checked, setChecked] = useState<Record<Key, boolean>>({ age14: false, terms: false, location: false });
  const [doc, setDoc] = useState<LegalDocId | null>(null);

  const all = ITEMS.every((i) => checked[i.key]);
  // 동의 화면이 떠 있는 동안 멈춰 둔 위치 기능(업데이트로 다시 동의받는 경우)을 바로 다시 건다
  const accept = () => {
    acceptLegal();
    HomeGeofence.sync().catch(() => {});
    StopGeofence.sync(useAppStore.getState().transitRoute?.stop ?? null).catch(() => {});
    AwayPlaceService.tick();
  };
  const toggle = (key: Key) => setChecked((c) => ({ ...c, [key]: !c[key] }));
  const toggleAll = () => setChecked({ age14: !all, terms: !all, location: !all });

  return (
    <View style={[styles.screen, { paddingTop: insets.top + Space.xl }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Mascot mood="happy" size={72} />
        <Text style={styles.title} accessibilityRole="header">
          {renewing ? '약관이 바뀌었어요' : '시작하기 전에 확인해 주세요'}
        </Text>
        <Text style={styles.lead}>
          아맞다는 체크리스트와 기록을 휴대폰 안에만 저장해요. 날씨 지역과 집을 나서는 순간을 알기 위해 위치를 쓰지만,
          위치를 저희 서버로 보내지 않아요.
        </Text>

        <Pressable
          style={[styles.row, styles.allRow]}
          onPress={toggleAll}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: all }}
        >
          <Box on={all} />
          <Text style={styles.allLabel}>모두 동의해요</Text>
        </Pressable>

        {ITEMS.map((item) => (
          <View key={item.key} style={styles.row}>
            <Pressable
              style={styles.rowMain}
              onPress={() => toggle(item.key)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: checked[item.key] }}
            >
              <Box on={checked[item.key]} />
              <Text style={styles.label}>{item.label}</Text>
            </Pressable>
            {item.doc ? (
              <Pressable
                onPress={() => setDoc(item.doc)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`${item.label.replace(/^\[필수\] /, '')} 전문 보기`}
              >
                <ChevronRight size={20} color={Role.textMuted} />
              </Pressable>
            ) : null}
          </View>
        ))}

        <Pressable onPress={() => setDoc('privacy')} style={styles.privacy} accessibilityRole="button">
          <Text style={styles.privacyText}>개인정보처리방침 보기</Text>
          <ChevronRight size={16} color={Role.actionText} />
        </Pressable>
        <Text style={styles.note}>위치 이용 동의는 나중에 설정 &gt; 고급 &gt; 약관 및 정책에서 언제든 철회할 수 있어요.</Text>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Space.lg }]}>
        <Button label={renewing ? '동의하고 계속하기' : '동의하고 시작하기'} onPress={accept} disabled={!all} />
      </View>

      <LegalDocModal doc={doc} onClose={() => setDoc(null)} />
    </View>
  );
}

function Box({ on }: { on: boolean }) {
  const styles = useStyles();
  const { Role } = useTheme();
  return (
    <View style={[styles.box, on && styles.boxOn]}>
      {on ? <Check size={16} color={Role.onAction} strokeWidth={3} /> : null}
    </View>
  );
}

const useStyles = makeStyles(({ Role }) => ({
  screen: {
    flex: 1,
    backgroundColor: Role.bg,
  },
  content: {
    paddingHorizontal: Space.xl,
    paddingBottom: Space.xl,
    gap: Space.md,
  },
  title: {
    marginTop: Space.sm,
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Role.text,
  },
  lead: {
    fontSize: FontSize.body,
    lineHeight: 22,
    color: Role.textSub,
    marginBottom: Space.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: 48,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
  },
  allRow: {
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    backgroundColor: Role.surface,
  },
  allLabel: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Role.text,
  },
  label: {
    flex: 1,
    fontSize: FontSize.body,
    color: Role.textStrong,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: Radius.sm,
    borderWidth: 2,
    borderColor: Role.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: {
    backgroundColor: Role.action,
    borderColor: Role.action,
  },
  privacy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
  },
  privacyText: {
    fontSize: FontSize.label,
    fontWeight: '600',
    color: Role.actionText,
  },
  note: {
    fontSize: FontSize.caption,
    lineHeight: 17,
    color: Role.textMuted,
  },
  footer: {
    paddingHorizontal: Space.xl,
    paddingTop: Space.md,
  },
}));
