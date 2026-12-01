// 버스 정류장 등록 (설정 > 버스) — docs/경로-기억-설계.md 10장
// 흐름: 집 근처 정류장 고르기 → 타는 노선 고르기(여러 개) → 도보 시간 확인. 앱이 먼저 제안하고
// 사용자는 확인·수정만 한다(제품 원칙 2). 저장하는 건 정류장·노선 id와 도보 시간 숫자뿐이다.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View, type StyleProp, type TextStyle } from 'react-native';
import * as Location from 'expo-location';
import { Check } from 'lucide-react-native';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../constants/theme';
import { useAppStore } from '../store';
import { Button } from './ui';
import { HomeGeofence } from '../services/departure/homeGeofence';
import { isLocationConsented } from '../legal/consent';
import { TransitKeyError, TransitService, type NearbyStop } from '../services/transit/TransitService';
import { estimateWalkSec, formatDuration, typicalWalkSec, worstWalkSec, type TransitLine } from '../services/transit/transit';
import { myWalkSpeed } from '../services/walk/PlaceWalkService';
import { speedVsStandardPct } from '../utils/walkSpeed';

type Step =
  | { kind: 'idle' }
  | { kind: 'loading'; message: string }
  | { kind: 'stops'; stops: NearbyStop[]; fromHome: boolean }
  | { kind: 'lines'; stop: NearbyStop; lines: TransitLine[]; picked: string[] }
  | { kind: 'walk'; stop: NearbyStop; lines: TransitLine[]; walkSec: number };

const WALK_STEP_SEC = 30;

function errorMessage(e: unknown): string {
  if (e instanceof TransitKeyError) {
    return e.message === 'gyeonggi'
      ? '경기 버스 정보를 쓸 수 없어요. 공공데이터포털에서 경기도 정류소·버스도착 활용신청을 확인해주세요.'
      : '버스 정보를 쓸 수 없어요. 공공데이터포털에서 서울 정류소·버스도착 활용신청을 확인해주세요.';
  }
  return '버스 정보를 가져오지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요.';
}

async function searchOrigin(): Promise<{ lat: number; lon: number; fromHome: boolean } | 'noConsent' | null> {
  if (!(await isLocationConsented())) return 'noConsent';
  const home = await HomeGeofence.getHomeCoords();
  if (home) return { ...home, fromHome: true };
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) return null;
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { lat: pos.coords.latitude, lon: pos.coords.longitude, fromHome: false };
}

export function TransitSettings({ titleStyle }: { titleStyle: StyleProp<TextStyle> }) {
  const styles = useStyles();
  const { Role } = useTheme();
  const route = useAppStore((s) => s.transitRoute);
  // 내 걸음 — 정류장 기록이 3번 모이면 보통 걸음과 비교해 보여 준다 (다음 장소까지 시간에 쓴다)
  const [speedPct, setSpeedPct] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    myWalkSpeed(route)
      .then((s) => {
        if (!cancelled) setSpeedPct(s === null ? null : speedVsStandardPct(s));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [route]);
  const setTransitRoute = useAppStore((s) => s.setTransitRoute);
  const showToast = useAppStore((s) => s.showToast);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);

  const findStops = async () => {
    setError(null);
    setStep({ kind: 'loading', message: '근처 정류장을 찾는 중…' });
    try {
      const origin = await searchOrigin();
      if (origin === 'noConsent') {
        setError('위치 이용 동의를 철회한 상태예요. 설정 > 고급 > 약관 및 정책에서 다시 동의해 주세요.');
        setStep({ kind: 'idle' });
        return;
      }
      if (!origin) {
        setError('위치 권한이 있어야 근처 정류장을 찾을 수 있어요.');
        setStep({ kind: 'idle' });
        return;
      }
      const stops = await TransitService.findNearbyStops(origin.lat, origin.lon);
      if (stops.length === 0) {
        setError('500m 안에서 정류장을 찾지 못했어요. 지금은 서울·경기 버스만 돼요.');
        setStep({ kind: 'idle' });
        return;
      }
      setStep({ kind: 'stops', stops, fromHome: origin.fromHome });
    } catch (e) {
      setError(errorMessage(e));
      setStep({ kind: 'idle' });
    }
  };

  const pickStop = async (stop: NearbyStop) => {
    setError(null);
    setStep({ kind: 'loading', message: `${stop.name} 노선을 불러오는 중…` });
    try {
      const lines = await TransitService.getLines(stop);
      if (lines.length === 0) {
        // 경기 정류장은 도착 목록에서 노선을 얻어서, 버스가 안 다니는 시간엔 비어 있을 수 있다
        setError(stop.provider === 'gyeonggi'
          ? '지금은 이 정류장의 노선을 볼 수 없어요. 버스가 다니는 시간에 다시 시도해주세요.'
          : '이 정류장을 지나는 노선을 찾지 못했어요. 다른 정류장을 골라주세요.');
        setStep({ kind: 'idle' });
        return;
      }
      // 같은 정류장을 다시 고르면 예전에 고른 노선을 그대로 체크해 둔다
      const picked = route?.stop.stationId === stop.stationId ? route.lines.map((l) => l.id) : [];
      setStep({ kind: 'lines', stop, lines, picked });
    } catch (e) {
      setError(errorMessage(e));
      setStep({ kind: 'idle' });
    }
  };

  const save = (stop: NearbyStop, lines: TransitLine[], walkSec: number) => {
    const { distanceM: _d, ...stopOnly } = stop;
    const sameStop = route?.stop.stationId === stop.stationId;
    setTransitRoute({
      stop: stopOnly,
      lines,
      walkEstimateSec: walkSec,
      // 같은 정류장이면 그동안 잰 도보 기록과 "오늘 쟀음" 표시를 살린다 (다시 등록으로 하루 두 번 재지 않게)
      walkSamplesSec: sameStop ? route.walkSamplesSec : [],
      ...(sameStop && route.lastSampleDate ? { lastSampleDate: route.lastSampleDate } : {}),
    });
    setStep({ kind: 'idle' });
    showToast(`${stop.name} · ${lines.map((l) => l.name).join(', ')}번을 등록했어요`, null, 'success');
  };

  return (
    <View>
      <Text style={titleStyle}>버스 정류장</Text>
      <Text style={styles.desc}>
        집 근처 정류장과 타는 버스를 정해 두면, 출발할 때 "지금 나가면 탄다"를 알려드려요. 걸음이 느린 날을 기준으로 계산해요.
      </Text>

      {route && step.kind === 'idle' ? (
        <View style={styles.box}>
          <Text style={styles.stopName}>{route.stop.name}{route.stop.provider === 'gyeonggi' ? ' (경기)' : ''}</Text>
          <Text style={styles.sub}>{route.lines.map((l) => l.name).join(' · ')}</Text>
          <Text style={styles.sub}>
            정류장까지 평소 {formatDuration(typicalWalkSec(route))} · 느린 날 {formatDuration(worstWalkSec(route))}
            {route.walkSamplesSec.length > 0 ? ` (기록 ${route.walkSamplesSec.length}번)` : ' (거리로 추정)'}
          </Text>
          {speedPct !== null ? (
            <Text style={styles.sub}>
              내 걸음: {Math.abs(speedPct) < 5 ? '보통 걸음' : `보통보다 ${Math.abs(speedPct)}% ${speedPct > 0 ? '빠름' : '느림'}`} — 일정 장소까지 걷는 시간에 써요
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Button size="sm" variant="soft" pill label="다시 등록" onPress={findStops} />
            <Button
              size="sm" variant="neutral" pill label="지우기"
              onPress={() => { setTransitRoute(null); showToast('버스 정류장을 지웠어요'); }}
            />
          </View>
        </View>
      ) : null}

      {!route && step.kind === 'idle' ? (
        <Button
          label={TransitService.hasKey() ? '집 근처 정류장 찾기' : 'API 키가 없어 쓸 수 없어요'}
          onPress={findStops}
          disabled={!TransitService.hasKey()}
          variant="soft"
        />
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {step.kind === 'loading' ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Role.actionText} />
          <Text style={styles.sub}>{step.message}</Text>
        </View>
      ) : null}

      {step.kind === 'stops' ? (
        <View style={styles.box}>
          <Text style={styles.stepTitle}>
            {step.fromHome ? '등록한 집' : '지금 위치'}에서 가까운 정류장이에요. 타는 곳을 골라주세요.
          </Text>
          {step.stops.map((stop) => (
            <Pressable
              key={stop.stationId}
              style={({ pressed }) => [styles.option, pressed && styles.pressed]}
              onPress={() => pickStop(stop)}
              accessibilityRole="button"
              accessibilityLabel={`${stop.name}, ${stop.distanceM}미터`}
            >
              <Text style={styles.optionText}>{stop.name}{stop.provider === 'gyeonggi' ? ' (경기)' : ''}</Text>
              <Text style={styles.sub}>{stop.distanceM}m</Text>
            </Pressable>
          ))}
          <Button size="sm" variant="text" label="취소" onPress={() => setStep({ kind: 'idle' })} />
        </View>
      ) : null}

      {step.kind === 'lines' ? (
        <View style={styles.box}>
          <Text style={styles.stepTitle}>{step.stop.name}에서 타는 버스를 모두 골라주세요. 먼저 오는 차로 계산해요.</Text>
          {step.stop.provider === 'gyeonggi' ? (
            <Text style={styles.sub}>경기 정류장은 지금 운행 중인 노선만 보여요. 타는 버스가 없으면 낮에 다시 골라주세요.</Text>
          ) : null}
          <View style={styles.chips}>
            {step.lines.map((line) => {
              const on = step.picked.includes(line.id);
              return (
                <Pressable
                  key={line.id}
                  style={[styles.chip, on && styles.chipOn]}
                  onPress={() => setStep({
                    ...step,
                    picked: on ? step.picked.filter((id) => id !== line.id) : [...step.picked, line.id],
                  })}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${line.name}번`}
                >
                  {on ? <Check size={14} color={Role.onAction} /> : null}
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{line.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.actions}>
            <Button size="sm" variant="neutral" pill label="뒤로" onPress={findStops} />
            <Button
              size="sm" pill label="다음"
              disabled={step.picked.length === 0}
              onPress={() => {
                const sameStop = route?.stop.stationId === step.stop.stationId;
                setStep({
                  kind: 'walk',
                  stop: step.stop,
                  lines: step.lines.filter((l) => step.picked.includes(l.id)),
                  walkSec: sameStop ? route.walkEstimateSec : estimateWalkSec(step.stop.distanceM),
                });
              }}
            />
          </View>
        </View>
      ) : null}

      {step.kind === 'walk' ? (
        <View style={styles.box}>
          <Text style={styles.stepTitle}>
            집에서 {step.stop.name}까지 느린 날 걸리는 시간이에요. 현관을 나서서 정류장에 서기까지로 맞춰주세요.
          </Text>
          <View style={styles.stepper}>
            <Button
              size="sm" variant="neutral" pill label="−30초"
              disabled={step.walkSec <= WALK_STEP_SEC}
              onPress={() => setStep({ ...step, walkSec: Math.max(WALK_STEP_SEC, step.walkSec - WALK_STEP_SEC) })}
            />
            <Text style={styles.walkValue} accessibilityLiveRegion="polite">{formatDuration(step.walkSec)}</Text>
            <Button
              size="sm" variant="neutral" pill label="+30초"
              onPress={() => setStep({ ...step, walkSec: step.walkSec + WALK_STEP_SEC })}
            />
          </View>
          <Text style={styles.sub}>
            나가는 날마다 실제 걸린 시간을 재서 맞춰 가요(위치 '항상 허용'일 때). 처음엔 직선거리 {step.stop.distanceM}m로 넉넉하게 잡았어요.
          </Text>
          <View style={styles.actions}>
            <Button size="sm" variant="neutral" pill label="뒤로" onPress={() => pickStop(step.stop)} />
            <Button size="sm" pill label="저장" onPress={() => save(step.stop, step.lines, step.walkSec)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ Role }) => ({
  desc: { fontSize: FontSize.label, color: Role.textSub, marginBottom: Space.md, lineHeight: 19 },
  box: { backgroundColor: Role.surfaceSoft, borderRadius: Radius.lg, padding: Space.lg, gap: Space.sm, marginBottom: Space.md },
  stopName: { fontSize: FontSize.heading, fontWeight: '700', color: Role.text },
  sub: { fontSize: FontSize.label, color: Role.textMuted, lineHeight: 19 },
  stepTitle: { fontSize: FontSize.body, color: Role.text, fontWeight: '600', lineHeight: 21 },
  actions: { flexDirection: 'row', gap: Space.sm, justifyContent: 'flex-end', marginTop: Space.xs },
  error: { fontSize: FontSize.label, color: Role.dangerText, marginTop: Space.sm, lineHeight: 19 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingVertical: Space.md },
  option: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    minHeight: 48, paddingHorizontal: Space.md, borderRadius: Radius.md, backgroundColor: Role.surface,
  },
  optionText: { fontSize: FontSize.body, color: Role.text, flexShrink: 1 },
  pressed: { opacity: 0.8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: Space.xs, minHeight: 40,
    paddingHorizontal: 14, borderRadius: Radius.pill, backgroundColor: Role.surface,
    borderWidth: 1, borderColor: Role.border,
  },
  chipOn: { backgroundColor: Role.action, borderColor: Role.action },
  chipText: { fontSize: FontSize.label, color: Role.text, fontWeight: '600' },
  chipTextOn: { color: Role.onAction },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Space.lg, paddingVertical: Space.sm },
  walkValue: { fontSize: FontSize.title, fontWeight: '700', color: Role.text, minWidth: 90, textAlign: 'center' },
}));
