// 배터리 확인 (2026-12-01) — 나갈 때 휴대폰 배터리가 낮으면 그날 체크리스트에 "보조배터리"를 넣는다.
//
// 출발 알림은 미리 예약해 두는 알림이라 울릴 때의 배터리를 알 수 없다. 그래서 출발 감시 창 안에서
// (출발 30분 전 백그라운드 확인, 그 시간대에 앱을 열었을 때) 잰 값으로 정한다.
//   - 30% 아래로 재면 그날 항목을 넣는다 (사유 칸: "배터리 23%")
//   - 넣은 뒤 50% 이상으로 충전됐고 아직 안 챙겼으면 조용히 뺀다 — 필요 없는 물건으로 "아직 1개 남음"이 가지 않게
//   - 30~50% 사이는 그대로 (오르내림에 항목이 깜빡이지 않게)

export const BATTERY_LOW = 0.3;
export const BATTERY_RECOVERED = 0.5;

export const BATTERY_ITEM_LABELS = ['보조배터리', '충전기'] as const;
export type BatteryItemLabel = (typeof BATTERY_ITEM_LABELS)[number];
export const DEFAULT_BATTERY_ITEM: BatteryItemLabel = '보조배터리';

export interface BatteryLow {
  date: string;    // "YYYY-MM-DD" — 그날만
  percent: number; // 0~100, 사유 칸에 보이는 값
}

// level: 0~1 (expo-battery getBatteryLevelAsync). 모르면 -1 — 그때는 바꾸지 않는다.
// itemChecked: 그날 배터리 항목을 이미 챙겼는지 (챙긴 것은 빼지 않는다)
export function nextBatteryLow(
  prev: BatteryLow | null,
  level: number,
  today: string,
  itemChecked: boolean
): BatteryLow | null {
  const current = prev?.date === today ? prev : null;
  if (!Number.isFinite(level) || level < 0 || level > 1) return current;
  const percent = Math.round(level * 100);
  if (level < BATTERY_LOW) {
    // 같은 값이면 그대로 돌려준다 — 새 객체면 체크리스트를 다시 조립하고 알림을 다시 건다
    return current?.percent === percent ? current : { date: today, percent };
  }
  if (level >= BATTERY_RECOVERED && current && !itemChecked) return null;
  return current;
}

export function batteryBadge(low: BatteryLow): string {
  return `배터리 ${low.percent}%`;
}
