// 아맞다 — 잠금화면 버스 알림 + 홈 위젯 버스 줄 (docs/경로-기억-설계.md 10장)
//
// 출발 감시 창(출발 30분 전 ~) 동안만 띄운다. 남은 시간은 시스템 시계(알림 Chronometer, 위젯
// Chronometer)가 세서 앱이 꺼져 있어도 줄어든다. 버스 도착 자체는 다시 조회해야 바뀌므로 아래 때마다 새로 고친다:
//   - 출발 알림이 울릴 때 (DELIVERED 이벤트 / 같은 시각의 백그라운드 태스크)
//   - 알림의 [새로 고침] (앱을 열지 않고 백그라운드에서)
//   - 앱 홈 카드가 조회할 때마다 (같은 결과를 그대로 넘겨받아 추가 호출 없음)
//   - 15분 백그라운드 폴링이 창 안에서 돌 때
//   - 집을 나섰을 때 한 번 ("472번 6분 후 도착"으로 바뀜). 정류장에 닿으면 내린다.
// 앱이 계속 조회하는 상시 서비스는 두지 않는다 — 배터리, Play 포그라운드 서비스 정책, API 한도(서울 1,000건/일).

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, { AndroidImportance, AndroidVisibility } from '@notifee/react-native';
import { setWidgetTransit } from '../../../modules/ahmatda-widget';
import { currentWindow } from '@/utils/schedule';
import { TransitService } from './TransitService';
import {
  adviseLeave,
  transitStatusView,
  typicalWalkSec,
  worstWalkSec,
  type ArrivalSnapshot,
  type StatusMode,
  type TransitRoute,
} from './transit';

export const TRANSIT_STATUS_ID = 'transit-status';
export const TRANSIT_REFRESH_ACTION = 'transit-refresh';
const CHANNEL_TRANSIT = 'ahmatda-transit';
// 오늘 어디까지 왔는지 — 앱 프로세스가 바뀌어도(백그라운드 태스크) 알아야 한다
//   before 나가기 전 / enroute 집을 나섬(외출 확정) / arrived 정류장에 닿음(오늘은 더 띄우지 않음)
// 한 방향으로만 간다. 물건 가지러 집에 돌아와도 enroute로 남아 "N분 후 도착"을 보여준다 — 틀린 정보는
// 아니고, 집 Wi-Fi·반경 신호 하나로 모드를 뒤집으면 GPS가 흔들릴 때 왔다 갔다 해서 뺐다 (2026-11-30 리뷰).
const MODE_KEY = 'transit_status_mode'; // { date, mode }
type DayMode = StatusMode | 'arrived';

function todayString(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

async function readMode(): Promise<DayMode> {
  try {
    const raw = await AsyncStorage.getItem(MODE_KEY);
    const saved = raw ? (JSON.parse(raw) as { date: string; mode: DayMode }) : null;
    return saved?.date === todayString() ? saved.mode : 'before';
  } catch {
    return 'before';
  }
}

async function loadState() {
  const { useAppStore, whenHydrated, scheduleOf } = await import('@/store');
  await whenHydrated();
  const state = useAppStore.getState();
  return { state, schedule: scheduleOf(state) };
}

// 같은 런타임 안에서 두 군데가 동시에 띄우고 지우지 않게 줄 세운다
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}

async function writeMode(mode: DayMode): Promise<void> {
  await AsyncStorage.setItem(MODE_KEY, JSON.stringify({ date: todayString(), mode })).catch(() => {});
}

// iOS는 알림을 시간 지나 스스로 내리는 수단(timeoutAfter)이 없어 지난 버스 시각이 남는다 — 알림은 Android만.
// (홈 위젯도 Android 전용이라 iOS는 앱 화면 카드만 보여준다)
const NOTIFY_PLATFORM = Platform.OS === 'android';

// 지금 저장된 정류장·노선·도보 시간으로 그린다 — 호출한 쪽이 들고 있던 예전 route를 쓰지 않게.
async function show(snapshot: ArrivalSnapshot, forStop: string): Promise<void> {
  const { state, schedule } = await loadState();
  const route = state.transitRoute;
  const mode = await readMode();
  if (!route || stopKeyOf(route) !== forStop || mode === 'arrived' || !currentWindow(schedule, new Date())) {
    await clearAll();
    return;
  }
  const notify = NOTIFY_PLATFORM && state.userSettings.alertPreference !== 'minimal';
  const now = Date.now();
  const advice = adviseLeave(
    snapshot,
    route.lines.map((l) => l.id),
    { worstSec: worstWalkSec(route), typicalSec: typicalWalkSec(route) },
    now,
  );
  const view = transitStatusView(advice, mode === 'enroute' ? 'enroute' : 'before', snapshot.fetchedAt);
  setWidgetTransit(view);
  if (!notify) {
    await notifee.cancelNotification(TRANSIT_STATUS_ID).catch(() => {});
    return;
  }
  await notifee.displayNotification({
    id: TRANSIT_STATUS_ID,
    title: view.title,
    body: view.body,
    android: {
      channelId: CHANNEL_TRANSIT,
      // 잠금화면에서 내용까지 보이게. 정류장 이름은 문구에 넣지 않았다 (transitStatusView 설명).
      visibility: AndroidVisibility.PUBLIC,
      pressAction: { id: 'default', launchActivity: 'default' },
      ongoing: false,
      autoCancel: false,
      onlyAlertOnce: true,
      ...(view.countdownTo
        ? { showChronometer: true, chronometerDirection: 'down' as const, timestamp: view.countdownTo }
        : { showTimestamp: false }),
      timeoutAfter: Math.max(60_000, view.expiresAt - now),
      // launchActivity가 없어 앱을 열지 않고 백그라운드 이벤트로 처리된다 (잠금을 풀지 않고 누를 수 있게)
      actions: [{ title: '새로 고침', pressAction: { id: TRANSIT_REFRESH_ACTION } }],
    },
  });
}

// from 중 하나일 때만 to로 바꾼다. 바꿨으면 true.
async function transition(from: DayMode[], to: DayMode): Promise<boolean> {
  if (!from.includes(await readMode())) return false;
  await writeMode(to);
  return true;
}

async function clearAll(): Promise<void> {
  setWidgetTransit(null);
  await notifee.cancelNotification(TRANSIT_STATUS_ID).catch(() => {});
}

export const TransitStatusService = {
  async setupChannel(): Promise<void> {
    // 소리·진동 없이 잠금화면에 보이게 (sound를 안 주면 소리 없음 — notifee AndroidChannel.sound 설명)
    await notifee.createChannel({
      id: CHANNEL_TRANSIT,
      name: '버스 도착',
      importance: AndroidImportance.DEFAULT,
      visibility: AndroidVisibility.PUBLIC,
      vibration: false,
    });
  },

  // 새로 조회해서 띄운다. 창 밖이거나, 정류장이 없거나, 오늘 이미 정류장에 닿았으면 내린다.
  refresh(opts: { force?: boolean } = {}): Promise<void> {
    return serialized(async () => {
      const { state, schedule } = await loadState();
      const route = state.transitRoute;
      if (!route || !state.userSettings.onboarded || !currentWindow(schedule, new Date())
        || (await readMode()) === 'arrived') {
        await clearAll();
        return;
      }
      let snapshot: ArrivalSnapshot;
      try {
        snapshot = await TransitService.getArrivals(route.stop, { force: opts.force });
      } catch {
        return; // 못 가져오면 있던 것을 그대로 둔다 (timeoutAfter·위젯 알람이 낡은 정보를 내린다)
      }
      await show(snapshot, stopKeyOf(route)!);
    });
  },

  // 앱 홈 카드가 이미 조회한 결과를 넘긴다 — 같은 정보로 알림·위젯도 맞춘다 (추가 호출 없음)
  publish(stop: TransitRoute['stop'], snapshot: ArrivalSnapshot): Promise<void> {
    return serialized(() => show(snapshot, `${stop.provider}:${stop.stationId}`));
  },

  // 집을 나섰을 때 — "몇 시에 나가라" 대신 "몇 분 뒤 도착"으로 바꿔 한 번 새로 고친다.
  // 모드 읽고 쓰기는 onArrived와 같은 줄에 세운다 — 사이에 끼어 'arrived'를 덮어쓰지 않게.
  async onDeparted(): Promise<void> {
    const changed = await serialized(() => transition(['before'], 'enroute'));
    if (changed) await TransitStatusService.refresh();
  },

  // 정류장에 닿았을 때 — 오늘은 다시 띄우지 않는다 (15분 폴링·홈 카드가 되살리지 않게)
  onArrived(): Promise<void> {
    return serialized(async () => {
      await writeMode('arrived');
      await clearAll();
    });
  },

  // 정류장을 지웠거나 바꿨을 때
  clear(): Promise<void> {
    return serialized(clearAll);
  },
};

function stopKeyOf(route: TransitRoute | null): string | null {
  return route ? `${route.stop.provider}:${route.stop.stationId}` : null;
}
