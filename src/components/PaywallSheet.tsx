import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../constants/theme';
import { Mascot } from './Mascot';
import { Button } from './ui';
import { useAppStore } from '../store';
import { VOICES } from '../constants/alertVoices';
import { FREE_TRIP_LIMIT, type Feature } from '../services/billing/entitlements';
import { NotificationService } from '../services/notification/NotificationService';
import type { AlertVoiceId } from '../types';

// 결제 화면 — 잠긴 것을 눌렀을 때만 열린다 (docs/결제-잠금-설계.md 2.1: 조르지 않는다).
// 앱 전체에 하나만 있고 store.paywall로 연다 (App.tsx). 무엇 때문에 열었는지에 따라 첫 줄이 다르다.
//
// 결제 연결(RevenueCat)은 3단계 — 그 전까지 구매·복원 버튼은 "준비 중"으로 꺼 둔다.
export const PURCHASES_READY = false;

// 지금 플러스로 열리는 것 — 아직 없는 기능은 약속하지 않는다.
const PLUS_NOW = ['모든 캐릭터 말투', '여행 짐 목록 개수 제한 없음'];

function voiceOf(feature: Feature): AlertVoiceId | null {
  return feature.startsWith('voice:') ? (feature.slice('voice:'.length) as AlertVoiceId) : null;
}

function leadFor(feature: Feature): string {
  const voice = voiceOf(feature);
  if (voice) {
    const label = VOICES.find((v) => v.id === voice)?.label ?? '이 캐릭터';
    return `'${label}' 말투는 플러스를 구독하거나 이 캐릭터만 따로 사면 쓸 수 있어요. 산 캐릭터는 계속 남아요.`;
  }
  if (feature === 'trips.create') {
    return `무료로는 여행 짐 목록을 ${FREE_TRIP_LIMIT}개까지 만들 수 있어요. 지금 있는 목록은 그대로 쓸 수 있어요.`;
  }
  return '플러스로 쓸 수 있는 기능이에요.';
}

export function PaywallSheet() {
  const styles = useStyles();
  const { Role } = useTheme();
  const open = useAppStore((s) => s.paywall);
  const close = useAppStore((s) => s.closePaywall);
  const showToast = useAppStore((s) => s.showToast);
  // 닫히는 동안에도 내용을 그대로 둔다 — 바로 비우면 내려가는 동작 없이 사라진다
  const [feature, setFeature] = useState<Feature | null>(open);
  useEffect(() => {
    if (open) setFeature(open);
  }, [open]);

  if (!feature) return null;
  const voice = voiceOf(feature);

  const preview = () => {
    if (!voice) return;
    NotificationService.previewVoice(voice).catch(() =>
      showToast('알림을 보낼 수 없어요. 알림 권한을 확인해 주세요.', null, 'error')
    );
  };

  return (
    <Modal visible={open !== null} animationType="slide" transparent onRequestClose={close}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissArea} onPress={close} accessibilityLabel="닫기" />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Mascot mood="happy" size={44} />
            <Text style={styles.title} accessibilityRole="header">플러스로 열려요</Text>
            <Pressable onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel="닫기">
              <X size={20} color={Role.textMuted} />
            </Pressable>
          </View>
          <Text style={styles.lead}>{leadFor(feature)}</Text>

          <View style={styles.benefits}>
            {PLUS_NOW.map((b) => (
              <View key={b} style={styles.benefit}>
                <Check size={16} color={Role.actionText} />
                <Text style={styles.benefitText}>{b}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.note}>외출 감지·긴급 알림·체크리스트·날씨는 지금처럼 무료예요.</Text>

          {voice ? (
            <Button label="이 말투로 알림 미리 받아 보기" variant="soft" size="sm" onPress={preview} style={styles.preview} />
          ) : null}

          {/* 3단계(RevenueCat)에서 스토어 상품과 가격으로 채운다 */}
          <Button
            label={PURCHASES_READY ? '플러스 구독하기' : '결제는 준비 중이에요'}
            onPress={() => {}}
            disabled={!PURCHASES_READY}
            style={styles.buy}
          />
          {voice ? (
            <Button
              label={PURCHASES_READY ? '이 캐릭터만 사기' : '캐릭터 단품도 준비 중이에요'}
              variant="soft"
              onPress={() => {}}
              disabled={!PURCHASES_READY}
            />
          ) : null}
          <Button label="구매 복원" variant="text" size="sm" onPress={() => {}} disabled={!PURCHASES_READY} style={styles.restore} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ Role }) => ({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: Role.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Space.xl,
    paddingTop: 18,
    paddingBottom: 32,
    gap: Space.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
  },
  title: {
    flex: 1,
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Role.text,
  },
  lead: {
    fontSize: FontSize.label,
    lineHeight: 19,
    color: Role.textSub,
  },
  benefits: {
    marginTop: Space.xs,
    gap: Space.xs,
  },
  benefit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  benefitText: {
    fontSize: FontSize.body,
    color: Role.textStrong,
  },
  note: {
    fontSize: FontSize.caption,
    color: Role.textMuted,
  },
  preview: {
    alignSelf: 'flex-start',
  },
  buy: {
    marginTop: Space.sm,
  },
  restore: {
    alignSelf: 'center',
  },
}));
