// 아맞다 — 외출 판정을 실제 알림에 잇는 곳 (docs/외출-감지-재설계.md 3장, 6단계)
//
// 신호 출처는 넷이다: 걷기 시작(네이티브 모듈), 집 반경 이탈·재진입(지오펜스 태스크),
// 집 Wi-Fi 이탈·복귀(Wi-Fi 리스너·백그라운드 폴링), [떠나기](store). 어느 쪽에서 신호가 들어오든
// evaluate()를 부르면 전부 모아 decideDeparture로 판정하고, 확정이면 긴급 알림을 보낸다.
//
// 판정이 "후보"에 머물면(예: Wi-Fi만 끊기고 걷기·위치가 아직 안 옴) 안전장치 시각에 한 번 더
// 본다. 이 타이머는 앱 프로세스가 살아 있을 때만 돈다 — 죽어 있으면 15분 백그라운드 폴링이
// 같은 판정을 다시 한다 (안전장치는 2시간 안의 Wi-Fi 상태를 보므로 늦어도 놓치지 않는다).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NotificationService } from '@/services/notification/NotificationService';
import { getTodayString } from '@/utils/time';
import { currentWindow } from '@/utils/schedule';
import type { ChecklistItem } from '@/types';
import type { HomePresence } from '@/services/wifi/presence';
import { sortByUrgency } from '@/utils/departureSnapshot';
import { decideDeparture, WIFI_FALLBACK_MS, type DepartureSignal, type SignalAvailability } from './decide';
import { SignalLog } from './signalLog';
import { HomeGeofence } from './homeGeofence';
import { markOutingToday } from '@/services/nightly/outingLog';
import { TransitStatusService } from '@/services/transit/TransitStatusService';
import { currentHomeWifi, peekHomeWifi } from '@/services/wifi/homeWifi';
import { getWalkingStarts, hasMotionPermission, isMotionSupported } from '../../../modules/ahmatda-motion';

// 기존 Wi-Fi 단독 감지와 같은 키 — 업데이트 당일 이미 알린 사용자에게 다시 울리지 않게.
const ALERT_DATE_KEY = 'wifi_alert_date';
// 외출이 확정된 날 (다 챙기고 나가서 알림이 없던 날 포함) — Wi-Fi 리스너가 더 돌 이유가 없다.
const DEPARTED_DATE_KEY = 'departure_confirmed_date';
const RECHECK_SLACK_MS = 5_000;

let recheckTimer: ReturnType<typeof setTimeout> | null = null;

// 확정이 어느 경로(Wi-Fi·지오펜스·걷기·재확인 타이머·폴링)에서 났든 앱 화면 쪽에 알린다 —
// 토스트와 Wi-Fi 리스너 정리. 앱 프로세스가 살아 있을 때만 의미가 있다.
type DepartedListener = (unchecked: ChecklistItem[]) => void;
const listeners = new Set<DepartedListener>();

// 판정이 겹치면(지오펜스와 Wi-Fi 리스너가 거의 동시에) 둘 다 "아직 안 알림"을 읽고 두 번 울린다.
let running: Promise<ChecklistItem[] | null> = Promise.resolve(null);

async function getAvailability(): Promise<SignalAvailability> {
  const [walking, location] = await Promise.all([
    isMotionSupported() ? hasMotionPermission() : Promise.resolve(false),
    HomeGeofence.isAvailable(),
  ]);
  return { walking, location };
}

// 판정 재료 — evaluateOnce와 진단 화면이 같이 쓴다
// learn=false — 진단 화면: 집 Wi-Fi를 배우거나 위치를 켜지 않고 상태만 본다 (열어 봤다고 상태가 바뀌면 안 된다)
async function gatherInputs(leaveIntent: { date: string; at: number } | null, learn = true) {
  const [signals, availability, homeWifiNow] = await Promise.all([
    collectSignals(leaveIntent), getAvailability(), learn ? currentHomeWifi() : peekHomeWifi(),
  ]);
  return { signals, availability, homeWifiNow };
}

async function collectSignals(leaveIntent: { date: string; at: number } | null): Promise<DepartureSignal[]> {
  const signals: DepartureSignal[] = [...(await SignalLog.getAll())];
  for (const at of getWalkingStarts()) signals.push({ type: 'walking', at });
  if (leaveIntent && leaveIntent.date === getTodayString()) {
    signals.push({ type: 'leaveIntent', at: leaveIntent.at });
  }
  return signals;
}

// 판정이 다시 볼 시각을 알려 주면(규칙 10 — [떠나기] 뒤 끊김이 이어지는지) 그때, 아니면 Wi-Fi 안전장치 시각에.
function scheduleRecheck(recheckAt?: number): void {
  if (recheckTimer) clearTimeout(recheckTimer);
  const delay = recheckAt === undefined
    ? WIFI_FALLBACK_MS
    : Math.min(WIFI_FALLBACK_MS, Math.max(0, recheckAt - Date.now()));
  recheckTimer = setTimeout(() => {
    recheckTimer = null;
    DepartureService.evaluate().catch(() => {});
  }, delay + RECHECK_SLACK_MS);
  // 규칙 10 기다림은 몇 분 단위라 15분 폴링으로는 늦다 — 앱이 뒤에 있어 타이머가 멈춰도 그 시각에 깨운다.
  // (순환 참조를 피해 늦게 불러온다: BackgroundTaskService → WifiMonitorService → 여기)
  if (recheckAt !== undefined) {
    import('@/services/backgroundTask/BackgroundTaskService')
      .then(({ BackgroundTaskService }) => BackgroundTaskService.scheduleDepartureRecheck(recheckAt + RECHECK_SLACK_MS))
      .catch(() => {});
  }
}

async function evaluateOnce(): Promise<ChecklistItem[] | null> {
  // 지오펜스·걷기는 앱이 화면 없이 깨어난 상태에서도 들어온다. 복원 전 기본값을 읽으면
  // 출발 시각·체크리스트가 전부 틀린다 (leave.ts와 같은 이유).
  const { useAppStore, whenHydrated, scheduleOf } = await import('@/store');
  await whenHydrated();
  // 위젯에서 챙긴 것부터 반영한다 — 위젯으로 챙긴 우산을 "안 챙김"으로 알리지 않게 (C3)
  const { applyWidgetChecks } = await import('@/services/widget/widgetChecks');
  await applyWidgetChecks().catch(() => 0);

  const { userSettings, leaveIntent } = useAppStore.getState();
  if (!userSettings.onboarded) return null;
  // 출발 감시 창(출발 30분 전 ~ +2시간) 밖의 이탈은 오늘 출발이 아니다 — 저녁 산책 등.
  // 쉬는 날·오늘 건너뛴 날은 창이 없다 (알림만 쉰다, 2026-11-18 결정).
  if (currentWindow(scheduleOf(useAppStore.getState()), new Date()) === null) return null;

  const today = getTodayString();
  if ((await AsyncStorage.getItem(ALERT_DATE_KEY)) === today) return null;

  const { signals, availability, homeWifiNow } = await gatherInputs(leaveIntent);
  const decision = decideDeparture(signals, availability, Date.now(), homeWifiNow);
  if (decision.status === 'candidate') scheduleRecheck(decision.recheckAt);
  if (decision.status !== 'confirmed') return null;

  if (recheckTimer) { clearTimeout(recheckTimer); recheckTimer = null; }
  await AsyncStorage.setItem(DEPARTED_DATE_KEY, today);
  // 자기 전 정리가 "오늘 외출함"으로 보게 (착장 피드백을 붙인다)
  await markOutingToday(decision.at);

  // 집을 나섰으니 잠금화면 출발 상태는 내린다 (다 챙기고 나간 날도 포함)
  await NotificationService.clearDepartureStatus();
  // 버스 알림은 남기되 "몇 분 뒤 도착"으로 바꾼다 — 정류장 가는 길에 볼 수 있게. 조회(네트워크)가
  // 긴급 알림을 늦추지 않게 먼저 시작만 하고, 끝나기 전에 돌아가지 않도록 아래에서 기다린다
  // (지오펜스·폴링 같은 백그라운드 태스크는 이 함수가 끝나면 프로세스가 멈출 수 있다).
  const transitDone = TransitStatusService.onDeparted().catch(() => {});

  // 앱을 오늘 한 번도 안 열었으면 checklist는 아직 어제 것이다. 그대로 쓰면 어제 항목으로 알리고
  // 어제 라벨을 오늘 "놓침"으로 기록한다. buildChecklist가 아니라 startNewDay인 이유는
  // 당일 한정 상태(todayFeedback 등)까지 함께 넘겨야 해서다.
  try {
    if (useAppStore.getState().checklistDate !== today) {
      useAppStore.getState().startNewDay();
    }

    // 꼭 챙김이 맨 앞 — 알림 제목의 {물건}과 본문 첫 줄이 꼭 챙길 것이 된다.
    const unchecked = sortByUrgency(useAppStore.getState().checklist.filter((i) => !i.checked));
    if (unchecked.length === 0) {
      listeners.forEach((l) => l([]));
      return null;
    }

    await NotificationService.triggerUrgentAlert(unchecked);
    await AsyncStorage.setItem(ALERT_DATE_KEY, today);
    // "자주 까먹는 항목" 학습 — 최근 7일간 2회 이상 놓친 항목에 "이번 주 N번 놓침" 뱃지가 붙는다.
    useAppStore.getState().recordForgotten(unchecked.map((i) => i.label));
    listeners.forEach((l) => l(unchecked));
    return unchecked;
  } finally {
    // 외출 확정은 하루 한 번이라 판정 줄이 더 기다리는 건 이때뿐이다. 버스 쪽 줄에 앞선 조회가 있어도
    // 판정이 오래 막히지 않게 상한을 둔다 (넘으면 버스 갱신은 뒤에서 마저 돈다).
    await Promise.race([transitDone, new Promise<void>((resolve) => setTimeout(resolve, TRANSIT_WAIT_MS))]);
  }
}

const TRANSIT_WAIT_MS = 8000;

export const DepartureService = {
  // 신호가 들어올 때마다 부른다. 알림을 보냈으면 안 챙긴 항목을, 아니면 null을 돌려준다.
  evaluate(): Promise<ChecklistItem[] | null> {
    const next = running.then(evaluateOnce, evaluateOnce);
    running = next.catch(() => null);
    return next;
  },

  // 외출 확정 시 호출 (안 챙긴 게 없으면 빈 배열). 해제 함수를 돌려준다.
  onDeparted(listener: DepartedListener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },

  // 오늘 이미 외출이 확정됐는지 — Wi-Fi 리스너를 다시 걸지 않으려고 본다.
  async hasDepartedToday(): Promise<boolean> {
    return (await AsyncStorage.getItem(DEPARTED_DATE_KEY)) === getTodayString();
  },

  // 진단 화면용 — 지금 판정에 들어가는 신호·사용 가능 여부·판정 결과와, 실제 알림 전에 거르는 조건을
  // 알림 없이 본다. 판정 재료는 evaluateOnce와 같은 gatherInputs를 쓴다.
  async inspect(): Promise<{
    signals: DepartureSignal[];
    availability: SignalAvailability;
    homeWifiNow: HomePresence;
    decision: ReturnType<typeof decideDeparture>;
    inWindow: boolean;
    alertedDate: string | null;
    departedDate: string | null;
  }> {
    const { useAppStore, whenHydrated, scheduleOf } = await import('@/store');
    await whenHydrated();
    const { leaveIntent } = useAppStore.getState();
    const [{ signals, availability, homeWifiNow }, alertedDate, departedDate] = await Promise.all([
      gatherInputs(leaveIntent, false),
      AsyncStorage.getItem(ALERT_DATE_KEY),
      AsyncStorage.getItem(DEPARTED_DATE_KEY),
    ]);
    return {
      signals, availability, homeWifiNow,
      decision: decideDeparture(signals, availability, Date.now(), homeWifiNow),
      inWindow: currentWindow(scheduleOf(useAppStore.getState()), new Date()) !== null, alertedDate, departedDate,
    };
  },

  // 진단 화면의 "테스트 기록 지우기" — 오늘 알림 보냄·외출 확정 표시를 지워 같은 날 다시 시험할 수 있게.
  // 판정과 같은 줄에 세운다 — 진행 중인 판정이 지운 뒤에 다시 써 넣지 않게.
  resetForTest(): Promise<void> {
    const work = async () => {
      DepartureService.cancelRecheck();
      await AsyncStorage.multiRemove([ALERT_DATE_KEY, DEPARTED_DATE_KEY]);
      return null;
    };
    const next = running.then(work, work);
    running = next.catch(() => null);
    return next.then(() => {});
  },

  // 앱 언마운트 시
  cancelRecheck(): void {
    if (recheckTimer) { clearTimeout(recheckTimer); recheckTimer = null; }
  },
};
