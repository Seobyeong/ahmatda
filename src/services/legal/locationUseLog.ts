// 위치정보 이용·제공사실 확인자료 (위치정보법 제16조 제2항, 위치기반서비스 이용약관 제5조)
//
// 위치정보를 앱 밖으로 보낸 사실을 기기 안에 자동으로 남긴다 — 날짜·목적·받는 곳·그날 횟수만, 좌표는 남기지 않는다.
// 날씨처럼 하루에 여러 번 부르는 것은 날마다 한 줄로 모은다. 6개월이 지나면 지운다.
// 이용자는 설정 > 고급 > 약관 및 정책에서 본다 (제24조 열람). 위치 동의를 철회하면 지운다.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { isLocationConsented } from '@/legal/consent';

const KEY = 'location_use_log_v1';
// [시행령상 보존 기간 확인 후 확정] — 약관 제5조와 같아야 한다
export const KEEP_DAYS = 183;

export interface LocationUseEntry {
  date: string;      // "YYYY-MM-DD"
  purpose: string;   // "날씨", "미세먼지", "버스 정류장 찾기"
  recipient: string; // "기상청", "한국환경공단", "서울시·경기도 버스정보"
  method: string;    // 보낸 값의 형태 — "격자번호", "시도 이름", "약 100m로 반올림한 좌표"
  count: number;
}

export const LOCATION_USES = {
  weather: { purpose: '날씨', recipient: '기상청 (공공데이터포털)', method: '약 5km 격자번호' },
  air: { purpose: '미세먼지', recipient: '한국환경공단 에어코리아', method: '시도 이름' },
  busStops: { purpose: '버스 정류장 찾기', recipient: '서울시·경기도 버스정보', method: '약 100m로 반올림한 좌표' },
} as const;

let chain: Promise<unknown> = Promise.resolve();

function today(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// 순수 — 기록 하나 더하기 + 오래된 것 지우기 (테스트 대상)
export function addUse(
  log: readonly LocationUseEntry[], use: Omit<LocationUseEntry, 'date' | 'count'>, now: Date
): LocationUseEntry[] {
  const date = today(now);
  const cutoff = today(new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_DAYS));
  const kept = log.filter((e) => e.date >= cutoff);
  const i = kept.findIndex((e) => e.date === date && e.purpose === use.purpose && e.recipient === use.recipient);
  if (i >= 0) return kept.map((e, j) => (j === i ? { ...e, count: e.count + 1 } : e));
  return [...kept, { ...use, date, count: 1 }];
}

async function read(): Promise<LocationUseEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LocationUseEntry[]) : [];
  } catch {
    return [];
  }
}

export const LocationUseLog = {
  // 보낸 뒤에 부른다. 실패해도 조용히 — 기록 때문에 기능이 멈추면 안 된다.
  record(use: Omit<LocationUseEntry, 'date' | 'count'>): Promise<void> {
    const run = chain.then(async () => {
      // 철회한 동안 앱은 지금 위치를 쓰지 않는다(서울 기본 좌표 등) — 개인위치정보가 아니라 남기지 않는다
      if (!(await isLocationConsented())) return;
      const next = addUse(await read(), use, new Date());
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
    });
    chain = run.catch(() => {});
    return run.catch(() => {});
  },

  // 최근 것이 위로
  async list(): Promise<LocationUseEntry[]> {
    const log = await read();
    return [...log].sort((a, b) => b.date.localeCompare(a.date) || a.purpose.localeCompare(b.purpose));
  },

  clear(): Promise<void> {
    const run = chain.then(() => AsyncStorage.removeItem(KEY));
    chain = run.catch(() => {});
    return run.catch(() => {});
  },
};
