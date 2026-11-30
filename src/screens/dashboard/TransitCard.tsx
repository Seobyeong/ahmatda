// 홈 — "지금 나가면 탄다" (docs/경로-기억-설계.md 10장)
//
// 표시 예산: 출발 감시 창(출발 30분 전 ~) 안에서만 크게, 자동으로 새로 고친다. 창 밖에서는
// 한 줄 + [도착 보기]로 눌렀을 때만 조회한다 — 서울 버스 API 한도(개발계정 1,000건/일)를 모두가 나눠 쓴다.
// 판단은 services/transit/transit.ts의 adviseLeave가 하고, 여기서는 문구만 정한다.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Bus, RefreshCw } from 'lucide-react-native';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../../constants/theme';
import { scheduleOf, useAppStore } from '../../store';
import { currentWindow } from '../../utils/schedule';
import { TransitService } from '../../services/transit/TransitService';
import { TransitStatusService } from '../../services/transit/TransitStatusService';
import {
  adviseLeave,
  formatDuration,
  typicalWalkSec,
  worstWalkSec,
  type ArrivalSnapshot,
  type LeaveAdvice,
} from '../../services/transit/transit';

const AUTO_REFRESH_MS = 60_000; // 창 안에서 새로 고치는 간격 — 45분 창이면 하루 45건쯤
const TICK_MS = 5_000;          // 남은 시간 글자만 다시 그리는 간격 (조회 아님)
const STALE_MS = 5 * 60_000;    // 이보다 오래된 조회는 버린다 — 버스는 금방 바뀐다

export function TransitCard({ style }: { style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  const { Role } = useTheme();
  const route = useAppStore((s) => s.transitRoute);
  const scheduleJson = useAppStore((s) => JSON.stringify(scheduleOf(s)));
  const focused = useIsFocused();

  const [now, setNow] = useState(Date.now());
  const [snapshot, setSnapshot] = useState<ArrivalSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);

  const inWindow = !!currentWindow(JSON.parse(scheduleJson), new Date(now));
  const stopKey = route ? `${route.stop.provider}:${route.stop.stationId}` : null;

  // 조회 중에 정류장을 바꾸면 예전 정류장 결과가 늦게 도착해도 버린다
  const currentStop = useRef(stopKey);
  currentStop.current = stopKey;

  const load = useCallback(async () => {
    if (!route) return;
    const requestedFor = stopKey;
    setLoading(true);
    try {
      const result = await TransitService.getArrivals(route.stop);
      if (currentStop.current !== requestedFor) return;
      setSnapshot(result);
      // 같은 결과로 잠금화면 알림·홈 위젯도 맞춘다 (감시 창 안일 때만, 추가 조회 없음)
      TransitStatusService.publish(route.stop, result).catch(() => {});
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setNow(Date.now());
    }
    // 정류장이 바뀔 때만 함수를 새로 만든다 (도보 기록이 늘 때마다 다시 조회하지 않게)
  }, [stopKey]);

  // 정류장을 바꾸면 예전 정류장 결과를 지운다
  useEffect(() => { setSnapshot(null); setFailed(false); }, [stopKey]);

  // 창 안 + 화면이 보일 때만 자동 조회
  const auto = !!route && inWindow && focused && active;
  useEffect(() => {
    if (!auto) return;
    load();
    const timer = setInterval(load, AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [auto, load]);

  // 시계 — 결과가 있으면 남은 시간 글자를 자주, 없으면 감시 창이 시작되는지 1분마다 본다
  const showing = !!snapshot && now - snapshot.fetchedAt < STALE_MS;
  const hasSnapshot = !!snapshot;
  useEffect(() => {
    if (!focused || !active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), hasSnapshot ? TICK_MS : 60_000);
    return () => clearInterval(timer);
  }, [hasSnapshot, focused, active]);

  if (!route) return null;

  const lineNames = route.lines.map((l) => l.name).join(' · ');
  const advice: LeaveAdvice | null = showing
    ? adviseLeave(snapshot!, route.lines.map((l) => l.id), { worstSec: worstWalkSec(route), typicalSec: typicalWalkSec(route) }, now)
    : null;

  // 창 밖이고 아직 안 봤으면 한 줄만
  if (!advice && !inWindow) {
    return (
      <View style={[styles.lightRow, style]}>
        <Bus size={18} color={Role.textMuted} />
        <View style={styles.lightText}>
          <Text style={styles.lightTitle} numberOfLines={1}>{route.stop.name}</Text>
          <Text style={styles.sub} numberOfLines={1}>{failed ? '버스 정보를 못 가져왔어요' : lineNames}</Text>
        </View>
        <Pressable
          onPress={load}
          disabled={loading}
          hitSlop={10}
          style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${route.stop.name} 버스 도착 보기`}
        >
          <Text style={styles.smallButtonText}>{loading ? '보는 중…' : '도착 보기'}</Text>
        </Pressable>
      </View>
    );
  }

  const { headline, detail, tone } = describe(advice, lineNames, failed, loading);
  const toneStyle = tone === 'go' ? styles.cardGo : tone === 'warn' ? styles.cardWarn : styles.cardCalm;

  return (
    <View style={[styles.card, toneStyle, style]} accessibilityLiveRegion="polite">
      <View style={styles.headerRow}>
        <Bus size={18} color={Role.textSub} />
        <Text style={styles.stopText} numberOfLines={1}>{route.stop.name} · {lineNames}</Text>
        <Pressable
          onPress={load}
          disabled={loading}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="버스 도착 새로 보기"
        >
          <RefreshCw size={16} color={Role.actionText} />
        </Pressable>
      </View>
      <Text style={styles.headline}>{headline}</Text>
      {detail.map((line) => <Text key={line} style={styles.sub}>{line}</Text>)}
    </View>
  );
}

function describe(
  advice: LeaveAdvice | null,
  lineNames: string,
  failed: boolean,
  loading: boolean,
): { headline: string; detail: string[]; tone: 'go' | 'warn' | 'calm' } {
  if (!advice) {
    if (failed) return { headline: '버스 정보를 못 가져왔어요', detail: ['인터넷 연결을 확인하고 새로 고쳐주세요.'], tone: 'calm' };
    return { headline: loading ? '버스 도착을 보는 중…' : `${lineNames} 도착을 볼게요`, detail: [], tone: 'calm' };
  }
  const walk = `정류장까지 느린 날 ${formatDuration(advice.worstWalkSec)} 기준`;
  const run = advice.runFor
    ? [`서두르면 ${advice.runFor.lineName}번(${formatDuration(advice.runFor.etaSec)} 후)도 탈 수 있어요`]
    : [];

  if (advice.status === 'noBus' || !advice.target) {
    return { headline: '곧 탈 수 있는 버스 정보가 없어요', detail: [...run, '운행 전이거나 다음 차가 아직 출발 전이에요.'], tone: 'warn' };
  }
  const t = advice.target;
  if (advice.status === 'leaveNow') {
    return {
      headline: `지금 나가면 ${t.lineName}번 탄다`,
      detail: [`버스 ${formatDuration(t.etaSec)} 후 도착 · ${walk}`, ...run],
      tone: 'go',
    };
  }
  return {
    headline: `${formatDuration(t.leaveInSec)} 뒤에 나가면 ${t.lineName}번 탄다`,
    detail: [`버스 ${formatDuration(t.etaSec)} 후 도착 · ${walk}`, ...run],
    tone: 'calm',
  };
}

const useStyles = makeStyles(({ Role }) => ({
  lightRow: {
    flexDirection: 'row', alignItems: 'center', gap: Space.md,
    paddingVertical: Space.md, paddingHorizontal: Space.lg,
    backgroundColor: Role.surfaceSoft, borderRadius: Radius.lg,
  },
  lightText: { flex: 1 },
  lightTitle: { fontSize: FontSize.body, color: Role.text, fontWeight: '600' },
  smallButton: {
    minHeight: 36, paddingHorizontal: 14, borderRadius: Radius.pill,
    backgroundColor: Role.actionSoft, justifyContent: 'center',
  },
  smallButtonText: { fontSize: FontSize.label, color: Role.actionText, fontWeight: '600' },
  pressed: { opacity: 0.8 },
  card: { borderRadius: Radius.lg, padding: Space.lg, gap: Space.xs },
  cardGo: { backgroundColor: Role.doneSoft },
  cardWarn: { backgroundColor: Role.warnSoft },
  cardCalm: { backgroundColor: Role.surfaceSoft },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  stopText: { flex: 1, fontSize: FontSize.label, color: Role.textSub },
  headline: { fontSize: FontSize.title, fontWeight: '700', color: Role.text, marginTop: Space.xs },
  sub: { fontSize: FontSize.label, color: Role.textMuted, lineHeight: 19 },
}));
