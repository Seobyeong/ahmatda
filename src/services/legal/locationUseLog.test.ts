jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

import { KEEP_DAYS, LOCATION_USES, addUse } from './locationUseLog';

const now = new Date(2026, 11, 1, 9, 0);

describe('addUse', () => {
  it('같은 날 같은 목적은 한 줄로 모은다', () => {
    let log = addUse([], LOCATION_USES.weather, now);
    log = addUse(log, LOCATION_USES.weather, now);
    log = addUse(log, LOCATION_USES.busStops, now);
    expect(log).toEqual([
      { ...LOCATION_USES.weather, date: '2026-12-01', count: 2 },
      { ...LOCATION_USES.busStops, date: '2026-12-01', count: 1 },
    ]);
  });

  it(`${KEEP_DAYS}일이 지난 기록은 지운다`, () => {
    const old = { ...LOCATION_USES.air, date: '2026-05-01', count: 3 };
    const recent = { ...LOCATION_USES.air, date: '2026-11-30', count: 1 };
    expect(addUse([old, recent], LOCATION_USES.weather, now)).toEqual([
      recent,
      { ...LOCATION_USES.weather, date: '2026-12-01', count: 1 },
    ]);
  });

  it('좌표는 남기지 않는다', () => {
    const [entry] = addUse([], LOCATION_USES.busStops, now);
    expect(Object.keys(entry).sort()).toEqual(['count', 'date', 'method', 'purpose', 'recipient']);
  });
});
