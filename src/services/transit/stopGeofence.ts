// 아맞다 — 정류장 둘레 지오펜스로 집 → 정류장 도보 시간을 잰다 (docs/경로-기억-설계.md 10장 결정 2)
//
// homeGeofence.ts와 같은 방식(expo-location v57 지오펜싱 + 최상위 defineTask)이고 태스크만 따로다.
// App.tsx가 맨 위에서 import해야 백그라운드에서 깨어날 때 태스크가 정의돼 있다.
// 위치 '항상 허용'이 없으면 걸지 않는다 — 그때는 등록 때 정한 도보 시간만 쓴다.
// 저장하는 것: 잰 시간(초 숫자)뿐. 진입 시각·좌표는 남기지 않는다.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { SignalLog } from '../departure/signalLog';
import { isLocationConsented } from '@/legal/consent';
import { currentWindow } from '@/utils/schedule';
import { HomeGeofence } from '../departure/homeGeofence';
import { MIN_STOP_DISTANCE_M, STOP_RADIUS_M, walkSampleFrom } from './walkMeasure';
import type { TransitStop } from './transit';

export const STOP_GEOFENCE_TASK = 'ahmatda-stop-geofence';
const REGISTERED_KEY = 'stop_geofence_registered'; // { stationId, at }
// 걸자마자 OS가 지금 상태를 한 번 보낸다(homeGeofence.ts 설명) — 그건 진입이 아니다.
// 집 지오펜스와 달리 프로세스 시작 시각은 보지 않는다: 앱이 꺼져 있을 때 OS가 진입을 전하려고
// 앱을 띄우면 그 진짜 진입까지 버려진다. 프로세스 재시작 때 다시 걸리며 오는 가짜 진입은
// walkSampleFrom이 "30분 안의 집 Wi-Fi 이탈"을 요구해서 대부분 걸러진다.
const REGISTER_GRACE_MS = 60 * 1000;

interface GeofenceTaskData {
  eventType: Location.GeofencingEventType;
  region: Location.LocationRegion;
}

function today(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

TaskManager.defineTask<GeofenceTaskData>(STOP_GEOFENCE_TASK, async ({ data, error }) => {
  if (error || !data || data.eventType !== Location.GeofencingEventType.Enter) return;
  const now = Date.now();
  try {
    const raw = await AsyncStorage.getItem(REGISTERED_KEY);
    const registeredAt = raw ? (JSON.parse(raw).at as number) : 0;
    if (now - registeredAt < REGISTER_GRACE_MS) return;

    // 동적 import — store는 무겁고, 백그라운드에선 복원을 기다려야 한다
    const { useAppStore, whenHydrated, scheduleOf } = await import('@/store');
    await whenHydrated();
    const route = useAppStore.getState().transitRoute;
    if (!route || route.stop.stationId !== data.region.identifier) return;

    // 출발 감시 창 안에서 정류장에 닿았으면 버스 알림·위젯 줄은 할 일을 다 했다 — 오늘은 다시 띄우지 않는다.
    // (창 밖에서 정류장 옆을 지나가는 건 버스를 타러 온 게 아니다)
    if (currentWindow(scheduleOf(useAppStore.getState()), new Date(now))) {
      const { TransitStatusService } = await import('./TransitStatusService');
      await TransitStatusService.onArrived();
    }

    const sec = walkSampleFrom(await SignalLog.getAll(), now);
    if (sec === null) return;
    // 하루 한 번 표시(lastSampleDate)는 기록과 같은 저장 값에 들어간다 — 따로 두면 저장이 끝나기 전에
    // 프로세스가 죽을 때 "오늘 쟀음"만 남고 기록은 사라진다
    useAppStore.getState().recordWalkSample(sec, today(now));
  } catch {
    // 조용히 — 측정 실패는 다음 외출에 다시
  }
});

async function hasBothPermissions(): Promise<boolean> {
  const [fg, bg] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
  ]);
  return fg.granted && bg.granted;
}

export const StopGeofence = {
  // 등록한 정류장에 맞춰 걸거나 푼다. 앱 시작·포그라운드 복귀·정류장 등록 직후에 부른다.
  // 반환: 자동 측정이 켜졌는지
  async sync(stop: TransitStop | null): Promise<boolean> {
    try {
      const started = await Location.hasStartedGeofencingAsync(STOP_GEOFENCE_TASK);
      const home = await HomeGeofence.getHomeCoords();
      const usable = !!stop && (await hasBothPermissions()) && (await isLocationConsented())
        // 집이 등록돼 있으면 너무 가까운 정류장은 재지 않는다 (집 안에서 진입이 잡힘)
        && (!home || distanceM(home, stop) >= MIN_STOP_DISTANCE_M);

      if (!usable) {
        if (started) await Location.stopGeofencingAsync(STOP_GEOFENCE_TASK);
        await AsyncStorage.removeItem(REGISTERED_KEY);
        return false;
      }

      const raw = await AsyncStorage.getItem(REGISTERED_KEY);
      const registered = raw ? (JSON.parse(raw) as { stationId: string }) : null;
      if (started && registered?.stationId === stop.stationId) return true;

      await AsyncStorage.setItem(REGISTERED_KEY, JSON.stringify({ stationId: stop.stationId, at: Date.now() }));
      await Location.startGeofencingAsync(STOP_GEOFENCE_TASK, [{
        identifier: stop.stationId,
        latitude: stop.lat,
        longitude: stop.lon,
        radius: STOP_RADIUS_M,
        notifyOnEnter: true,
        notifyOnExit: false,
      }]);
      return true;
    } catch {
      return false;
    }
  },
};
