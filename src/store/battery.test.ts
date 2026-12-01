jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

import { useAppStore } from './index';

const initial = useAppStore.getState();
const battery = () => useAppStore.getState().checklist.find((i) => i.icon === 'battery');

beforeEach(() => {
  useAppStore.setState(initial, true);
  useAppStore.getState().startNewDay();
});

describe('배터리 항목', () => {
  it('30% 아래면 보조배터리가 들어가고, 충전되면(안 챙겼으면) 빠진다', () => {
    useAppStore.getState().applyBatteryLevel(0.23);
    expect(battery()).toMatchObject({ label: '보조배터리', badge: '배터리 23%', tier: 1 });

    useAppStore.getState().applyBatteryLevel(0.6);
    expect(battery()).toBeUndefined();
  });

  it('챙겼으면 충전돼도 남는다', () => {
    useAppStore.getState().applyBatteryLevel(0.2);
    useAppStore.getState().toggleCheck(battery()!.id);
    useAppStore.getState().applyBatteryLevel(0.9);
    expect(battery()).toMatchObject({ checked: true });
  });

  it('지우면 다음에도 넣지 않는다 (날씨 항목처럼)', () => {
    useAppStore.getState().applyBatteryLevel(0.2);
    useAppStore.getState().deleteItem(battery()!.id);
    expect(useAppStore.getState().userSettings.disabledWeatherItems).toContain('보조배터리');
    useAppStore.getState().applyBatteryLevel(0.1);
    expect(battery()).toBeUndefined();
  });

  it('이름을 바꾸면 새 이름으로, 꺼 둔 상태도 따라간다', () => {
    useAppStore.getState().applyBatteryLevel(0.2);
    useAppStore.getState().setBatteryItemLabel('충전기');
    expect(battery()).toMatchObject({ label: '충전기' });

    useAppStore.getState().setWeatherItemEnabled('충전기', false);
    useAppStore.getState().setBatteryItemLabel('보조배터리');
    const disabled = useAppStore.getState().userSettings.disabledWeatherItems;
    expect(disabled).toContain('보조배터리');
    expect(disabled).not.toContain('충전기');
  });
});
