// 반복 놓침 짚기 (docs/캐릭터-설계.md 5.2) — 이번 주 여러 번 놓친 물건을 출발 전·마지막 확인 알림 제목에서
// 한 번 짚는다. 새 알림은 만들지 않는다. 드물게 말해야 잔소리가 되지 않는다:
//   - 기준: 최근 7일 2번 이상 놓침 ("이번 주 N번 놓침" 뱃지와 같은 기준)
//   - 같은 물건은 7일에 한 번, 하루에 짚는 건 한 가지
// 그날 한 번 고른 물건은 그날 내내 같다 — 알림을 다시 예약해도 제목이 바뀌지 않게.

import { FORGOTTEN_BADGE_THRESHOLD, FORGOTTEN_WINDOW_DAYS } from './forgotten';

export interface ForgetNudge {
  date: string;  // "YYYY-MM-DD" — 짚은 날
  label: string;
}

export const FORGET_NUDGE_KEEP = 30;

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((new Date(ay, am - 1, ad).getTime() - new Date(by, bm - 1, bd).getTime()) / 86_400_000);
}

// unchecked: 이 알림이 말하는 안 챙긴 물건 (급한 순). 짚을 게 없으면 null.
export function pickForgetNudge(
  unchecked: readonly string[],
  counts: ReadonlyMap<string, number>,
  nudges: readonly ForgetNudge[],
  today: string
): { label: string; times: number } | null {
  const todays = nudges.find((n) => n.date === today);
  if (todays) {
    // 오늘 이미 고른 물건이 있으면 그것만 — 이미 챙겼으면 오늘은 더 짚지 않는다.
    const times = counts.get(todays.label) ?? 0;
    return unchecked.includes(todays.label) && times >= FORGOTTEN_BADGE_THRESHOLD
      ? { label: todays.label, times }
      : null;
  }

  const recentlyNudged = new Set(
    nudges
      .filter((n) => {
        const age = daysBetween(today, n.date);
        return age >= 0 && age < FORGOTTEN_WINDOW_DAYS;
      })
      .map((n) => n.label)
  );
  let best: { label: string; times: number } | null = null;
  for (const label of unchecked) {
    const times = counts.get(label) ?? 0;
    if (times < FORGOTTEN_BADGE_THRESHOLD || recentlyNudged.has(label)) continue;
    // 가장 많이 놓친 것, 같으면 급한 순(앞)
    if (!best || times > best.times) best = { label, times };
  }
  return best;
}

// 오늘 짚은 기록을 더한다. 이미 오늘 것이 있으면 그대로 (하루 한 가지).
export function withForgetNudge(nudges: readonly ForgetNudge[], label: string, today: string): ForgetNudge[] {
  if (nudges.some((n) => n.date === today)) return [...nudges];
  return [...nudges, { date: today, label }].slice(-FORGET_NUDGE_KEEP);
}
