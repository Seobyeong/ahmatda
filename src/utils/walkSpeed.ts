// 내 걸음 속도 (docs/표시계층-확장-구상.md 5장) — 체감온도의 Δt처럼 "모두에게 같은 값 × 개인 계수".
//
// 재는 수단: 집 → 버스 정류장 도보 시간 자동 측정(services/transit/walkMeasure.ts). 거리는 집과 정류장
// 좌표의 직선거리. 기록이 MIN_SAMPLES번 모이기 전에는 보통 걸음으로 계산한다.
// 쓰는 곳: 대시보드 "다음 장소" 줄 — "걸어서 약 12분 · 9:43엔 나가요". 길찾기 엔진은 만들지 않는다
// (직선거리 × 돌아가는 길 비율로 어림한다). 걸어갈 만한 거리일 때만 말한다.

export interface Point {
  lat: number;
  lon: number;
}

// 보통 걸음 (약 4.3km/h) — 계수 1.0의 기준. transit.ts estimateWalkSec의 1.0m/s와 다르다:
// 그쪽은 버스를 놓치지 않으려고 일부러 느린 걸음을 쓰는 "최악" 추정이고, 여기는 평균이다.
export const STANDARD_SPEED_MPS = 1.2;
// 길은 직선보다 돌아간다 (transit.ts estimateWalkSec과 같은 값)
export const DETOUR = 1.3;
// 현관·엘리베이터·신호 대기
export const DOOR_SEC = 60;
// 기록이 이만큼 모여야 내 걸음으로 친다
export const MIN_SAMPLES = 3;
// 이보다 멀면 걸어서 갈 곳으로 보지 않는다 (직선거리)
export const MAX_WALK_DISTANCE_M = 2000;
// 일정 시작 전에 이만큼 일찍 도착하게
export const ARRIVE_EARLY_MIN = 5;
// 잘못 잰 기록이 계수를 망치지 않게
const MIN_SPEED_MPS = 0.6;
const MAX_SPEED_MPS = 2.2;
// 정류장이 이보다 가까우면 문 앞 시간에 묻혀서 속도를 알 수 없다
const MIN_MEASURE_DISTANCE_M = 150;

export function distanceM(a: Point, b: Point): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// 잰 도보 시간으로 내 걸음 속도(m/s). 쓸 수 없으면 null — 보통 걸음으로 계산한다.
// 중앙값을 쓴다: 신호를 오래 기다린 날·뛰어간 날에 흔들리지 않게.
export function personalSpeed(stopDistanceM: number, samplesSec: readonly number[]): number | null {
  const samples = samplesSec.filter((s) => Number.isFinite(s) && s > 0);
  if (samples.length < MIN_SAMPLES || stopDistanceM < MIN_MEASURE_DISTANCE_M) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const walking = Math.max(30, median - DOOR_SEC);
  const speed = (stopDistanceM * DETOUR) / walking;
  return Math.min(MAX_SPEED_MPS, Math.max(MIN_SPEED_MPS, speed));
}

// 보통 걸음 대비 % — "보통보다 15% 빠름". 0이면 보통.
export function speedVsStandardPct(speed: number): number {
  return Math.round((speed / STANDARD_SPEED_MPS - 1) * 100);
}

// 걸어서 몇 분 (올림). 걸어갈 거리가 아니면 null.
export function walkMinutes(straightM: number, speed: number = STANDARD_SPEED_MPS): number | null {
  if (!Number.isFinite(straightM) || straightM > MAX_WALK_DISTANCE_M) return null;
  return Math.max(1, Math.ceil((DOOR_SEC + (straightM * DETOUR) / speed) / 60));
}

// 일정 시각("HH:mm")에 ARRIVE_EARLY_MIN분 일찍 도착하려면 나갈 시각 "HH:mm". 자정을 넘겨 앞으로 가면 null.
export function leaveTime(eventHHmm: string, walkMin: number): string | null {
  const [h, m] = eventHHmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const total = h * 60 + m - walkMin - ARRIVE_EARLY_MIN;
  if (total < 0) return null;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
