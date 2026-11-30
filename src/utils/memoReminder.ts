// 아맞다 — 메모 리마인더 시각 (순수 함수)

export interface ReminderPreset {
  id: string;
  label: string;
  at: number; // ms
}

function at(base: Date, dayOffset: number, h: number, m = 0): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, m, 0, 0);
  return d;
}

// 자주 쓰는 시각 — 이미 지난 "오늘 저녁"은 뺀다
export function reminderPresets(now: Date): ReminderPreset[] {
  const out: ReminderPreset[] = [
    { id: 'in1h', label: '1시간 뒤', at: now.getTime() + 60 * 60_000 },
  ];
  const evening = at(now, 0, 19);
  if (evening.getTime() - now.getTime() > 30 * 60_000) out.push({ id: 'tonight', label: '오늘 저녁 7시', at: evening.getTime() });
  out.push({ id: 'tomorrow', label: '내일 아침 9시', at: at(now, 1, 9).getTime() });
  return out;
}

// 날짜(오늘부터 며칠 뒤) + "HH:mm" → ms. 지난 시각이면 null.
export function customReminder(now: Date, dayOffset: number, hm: string): number | null {
  const m = hm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const t = at(now, dayOffset, Number(m[1]), Number(m[2])).getTime();
  return t > now.getTime() ? t : null;
}

// "오늘 19:00" / "내일 09:00" / "12/3(수) 09:00"
export function formatReminder(ms: number, now = new Date()): string {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(now)) / 86_400_000);
  if (days === 0) return `오늘 ${hm}`;
  if (days === 1) return `내일 ${hm}`;
  const wd = '일월화수목금토'[d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${wd}) ${hm}`;
}

export const MEMO_REMINDER_PREFIX = 'memo-reminder-';
export function memoReminderId(memoId: string): string {
  return `${MEMO_REMINDER_PREFIX}${memoId}`;
}
