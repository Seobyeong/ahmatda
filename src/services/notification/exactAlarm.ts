// 아맞다 — 정확한 알람 권한에 따라 예약 방식 고르기
//
// notifee는 트리거에 alarmManager를 주면 정확한 알람(AlarmManager)으로 거는데, Android 12+에서 사용자가
// '알람 및 리마인더'(SCHEDULE_EXACT_ALARM)를 허용하지 않았으면 예약을 아예 하지 않는다 — 로그에
// "Missing SCHEDULE_EXACT_ALARM permission. Trigger not scheduled."만 남기고 조용히 넘어간다
// (2026-11-30 에뮬레이터에서 확인: 출발 알림·자기 전 정리·알람·메모 리마인더가 전부 안 걸려 있었다).
// 그래서 권한이 없으면 alarmManager를 빼고 건다 — 그러면 notifee가 WorkManager로 예약해 몇 분 늦을 수는
// 있어도 울리긴 한다. 권한이 생기거나 없어지면 예약을 다시 맞추도록 바뀜을 알린다(useExactAlarmEpoch).

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import notifee, { AndroidNotificationSetting } from '@notifee/react-native';

let last: boolean | null = null;
const listeners = new Set<() => void>();

export async function isExactAlarmPermitted(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const settings = await notifee.getNotificationSettings();
    // NOT_SUPPORTED(Android 11 이하)는 권한이 필요 없다는 뜻이라 허용과 같다
    return settings.android.alarm !== AndroidNotificationSetting.DISABLED;
  } catch {
    return false;
  }
}

// 트리거에 넣을 alarmManager — 권한이 없으면 undefined(= WorkManager로, 조금 늦을 수 있음)
export async function alarmManagerOption<T extends object>(option: T): Promise<T | undefined> {
  const permitted = await isExactAlarmPermitted();
  last = permitted;
  return permitted ? option : undefined;
}

// 앱이 앞으로 올 때 부른다 — 설정에서 권한을 켜고(끄고) 돌아왔으면 예약을 다시 맞추게 알린다
export async function checkExactAlarmChange(): Promise<void> {
  const now = await isExactAlarmPermitted();
  if (last !== null && now !== last) listeners.forEach((l) => l());
  last = now;
}

// 권한이 바뀔 때마다 1씩 오르는 값 — 예약하는 effect의 의존성에 넣는다
export function useExactAlarmEpoch(): number {
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const bump = () => setEpoch((n) => n + 1);
    listeners.add(bump);
    return () => { listeners.delete(bump); };
  }, []);
  return epoch;
}
