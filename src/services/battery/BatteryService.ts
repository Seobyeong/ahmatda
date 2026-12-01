// 아맞다 — 나갈 때 배터리 확인 (utils/battery.ts)
//
// 출발 감시 창(출발 30분 전부터) 안에서만 잰다 — 아침 7시에 25%여도 출발 전에 충전할 수 있어서,
// 나갈 때에 가까운 값으로 정한다. 부르는 곳: 출발 시각 백그라운드 확인(BackgroundTaskService),
// 앱을 열거나 돌아왔을 때(App.tsx). 권한이 필요 없고 네트워크를 쓰지 않는다.

import * as Battery from 'expo-battery';
import { currentWindow } from '@/utils/schedule';

export const BatteryService = {
  async check(): Promise<void> {
    const { useAppStore, scheduleOf, whenHydrated } = await import('@/store');
    await whenHydrated();
    const state = useAppStore.getState();
    if (!state.userSettings.onboarded) return;
    if (currentWindow(scheduleOf(state), new Date()) === null) return;
    const level = await Battery.getBatteryLevelAsync().catch(() => -1);
    useAppStore.getState().applyBatteryLevel(level);
  },
};
