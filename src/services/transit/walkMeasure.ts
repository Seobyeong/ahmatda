// 아맞다 — 집 → 정류장 도보 시간 자동 측정 규칙 (순수 함수, docs/경로-기억-설계.md 10장 결정 2)
//
// 시작: 집 Wi-Fi 이탈(현관 근처에서 끊긴다 — 집 반경 지오펜스 150m보다 나가는 순간에 가깝다)
// 끝:   정류장 둘레 지오펜스 진입
// 정류장 원 가장자리에서 진입이 잡히므로 실제보다 조금 이르고, 지오펜스 이벤트는 보통 늦게 온다 —
// 둘이 대략 상쇄된다고 보고 보정하지 않는다. 실기기에서 확인할 것 (docs 10장 남은 확인).

import type { DepartureSignal } from '../departure/decide';

export const MIN_WALK_SEC = 30;
export const MAX_WALK_SEC = 30 * 60;

// 집에서 정류장 원까지 이만큼은 떨어져 있어야 잰다 — 너무 가까우면 집 안에서 이미 "정류장 진입"이 된다.
export const STOP_RADIUS_M = 100;
export const MIN_STOP_DISTANCE_M = STOP_RADIUS_M + 80;

// 정류장 진입 하나로 도보 시간(초)을 만든다. 쓸 수 없으면 null.
export function walkSampleFrom(signals: DepartureSignal[], enterAt: number): number | null {
  let exitAt: number | null = null;
  for (const s of [...signals].sort((a, b) => a.at - b.at)) {
    if (s.at > enterAt) break;
    // 폴링이 본 이탈은 시각이 최대 15분 늦어 도보 시간이 짧게 잡힌다 — 그 외출은 재지 않는다
    if (s.type === 'wifiExit') exitAt = s.polled ? null : s.at;
    else if (s.type === 'wifiReturn') exitAt = null; // 다시 집 Wi-Fi에 붙었으면 그 외출은 끝난 것
  }
  if (exitAt === null) return null;
  const sec = Math.round((enterAt - exitAt) / 1000);
  return sec >= MIN_WALK_SEC && sec <= MAX_WALK_SEC ? sec : null;
}
