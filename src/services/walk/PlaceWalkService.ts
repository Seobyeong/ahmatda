// 아맞다 — 다음 장소까지 걸어서 몇 분, 언제 나가면 되나 (utils/walkSpeed.ts)
//
// 장소 이름(일정의 장소 칸, 자유 입력)을 좌표로 바꾸는 건 기기 지오코더(expo-location geocodeAsync)다.
// 이 장소 글자는 OS의 지오코딩 서비스(Android: Google, iOS: Apple)로 간다 — 아맞다 서버는 없다.
// 개인정보처리방침에 적을 것 (docs/결제-잠금-설계.md 3장 4번과 같이).
//   - 앱 화면에서만 부른다 (Expo 문서: 백그라운드 지오코딩은 권장하지 않음)
//   - 같은 글자는 기기에 기억해 다시 묻지 않는다 (찾지 못한 것도 7일 동안)
//   - Android는 위치 권한이 있어야 지오코딩을 쓸 수 있다 — 없으면 조용히 건너뛴다

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { getCurrentCoords } from '@/utils/location';
import { HomeGeofence } from '@/services/departure/homeGeofence';
import {
  STANDARD_SPEED_MPS, distanceM, leaveTime, personalSpeed, walkMinutes, type Point,
} from '@/utils/walkSpeed';
import type { TransitRoute } from '@/services/transit/transit';
import { isLocationConsented } from '@/legal/consent';
import { STOP_RADIUS_M } from '@/services/transit/walkMeasure';

export const PLACE_GEOCODE_KEY = 'place_geocode_v1';
const CACHE_MAX = 50;
const FOUND_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const POSITION_TIMEOUT_MS = 5000;

interface CacheEntry {
  at: number;
  point: Point | null; // null = 찾지 못함
}

let cache: Record<string, CacheEntry> | null = null;
// 한 번에 하나만 묻는다 (Expo 문서: 한꺼번에 많이 부르면 오류)
let inflight: Promise<unknown> = Promise.resolve();

// 위치 동의 철회 때 (services/legal/locationConsent.ts) — 저장된 것은 그쪽이 지운다
export function forgetPlaceCache(): void {
  cache = null;
}

async function loadCache(): Promise<Record<string, CacheEntry>> {
  if (cache) return cache;
  try {
    cache = JSON.parse((await AsyncStorage.getItem(PLACE_GEOCODE_KEY)) ?? '{}') as Record<string, CacheEntry>;
  } catch {
    cache = {};
  }
  return cache;
}

// 오래된 것을 그 자리에서 지운다 — 객체를 새로 만들면 기다리던 조회가 옛 객체에 써서 결과가 사라진다
async function saveCache(): Promise<void> {
  if (!cache) return;
  const stale = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(CACHE_MAX);
  for (const [key] of stale) delete cache[key];
  await AsyncStorage.setItem(PLACE_GEOCODE_KEY, JSON.stringify(cache)).catch(() => {});
}

async function geocodePlace(text: string): Promise<Point | null> {
  const key = text.trim();
  if (!key) return null;
  const store = await loadCache();
  const hit = store[key];
  if (hit && Date.now() - hit.at < (hit.point ? FOUND_TTL_MS : MISS_TTL_MS)) return hit.point;

  const permission = await Location.getForegroundPermissionsAsync().catch(() => null);
  if (!permission?.granted) return null;

  const run = inflight.then(async () => {
    const results = await Location.geocodeAsync(key).catch(() => null);
    // 오류(네트워크 등)는 기억하지 않는다 — 다음에 다시 묻는다. 결과가 빈 것만 "못 찾음".
    if (results === null) return null;
    const first = results[0];
    const point = first ? { lat: first.latitude, lon: first.longitude } : null;
    // 기다리는 사이 위치 동의를 철회했으면 기억하지 않는다 (철회 때 지운 것을 다시 쓰지 않게)
    if (!(await isLocationConsented())) return point;
    store[key] = { at: Date.now(), point };
    await saveCache();
    return point;
  });
  inflight = run.catch(() => {});
  return run;
}

// 정류장 측정으로 구한 내 걸음 속도 — 버스 경로·집 좌표가 없거나 기록이 모자라면 null
export async function myWalkSpeed(route: TransitRoute | null): Promise<number | null> {
  if (!route) return null;
  const home = await HomeGeofence.getHomeCoords().catch(() => null);
  if (!home) return null;
  // 도착은 정류장 둘레(반경 STOP_RADIUS_M) 가장자리에서 잡힌다 — 그만큼 덜 걸은 것 (walkMeasure.ts)
  return personalSpeed(Math.max(0, distanceM(home, route.stop) - STOP_RADIUS_M), route.walkSamplesSec);
}

export interface PlaceWalk {
  minutes: number;
  leaveAt: string | null; // "HH:mm" — 일정 시각에 5분 일찍 닿으려면
  personal: boolean;      // 내 걸음으로 계산했나 (아니면 보통 걸음)
}

// 다음 장소 일정까지 — 걸어갈 거리가 아니거나 위치를 모르면 null
export async function estimatePlaceWalk(
  place: string, eventTime: string, route: TransitRoute | null
): Promise<PlaceWalk | null> {
  if (!(await isLocationConsented())) return null;
  const dest = await geocodePlace(place);
  if (!dest) return null;
  // 지금 있는 곳에서 — 모르면(실내에서 위치가 안 잡히면 오래 걸려서 잠깐만 기다린다) 집에서
  const here = await Promise.race([
    getCurrentCoords(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), POSITION_TIMEOUT_MS)),
  ]);
  const origin = here ?? (await HomeGeofence.getHomeCoords().catch(() => null));
  if (!origin) return null;
  const speed = await myWalkSpeed(route);
  const minutes = walkMinutes(distanceM(origin, dest), speed ?? STANDARD_SPEED_MPS);
  if (minutes === null) return null;
  return { minutes, leaveAt: leaveTime(eventTime, minutes), personal: speed !== null };
}
