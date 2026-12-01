import { batteryBadge, nextBatteryLow } from './battery';

const today = '2026-12-01';

describe('nextBatteryLow', () => {
  it('30% 아래면 그날 항목', () => {
    expect(nextBatteryLow(null, 0.23, today, false)).toEqual({ date: today, percent: 23 });
  });

  it('30% 이상이면 넣지 않는다', () => {
    expect(nextBatteryLow(null, 0.3, today, false)).toBeNull();
    expect(nextBatteryLow(null, 0.8, today, false)).toBeNull();
  });

  it('넣은 뒤 50% 이상 충전됐고 안 챙겼으면 뺀다', () => {
    const prev = { date: today, percent: 20 };
    expect(nextBatteryLow(prev, 0.55, today, false)).toBeNull();
  });

  it('이미 챙겼으면 충전돼도 남긴다', () => {
    const prev = { date: today, percent: 20 };
    expect(nextBatteryLow(prev, 0.9, today, true)).toBe(prev);
  });

  it('30~50% 사이에선 그대로 (깜빡이지 않게)', () => {
    const prev = { date: today, percent: 25 };
    expect(nextBatteryLow(prev, 0.4, today, false)).toBe(prev);
    expect(nextBatteryLow(null, 0.4, today, false)).toBeNull();
  });

  it('같은 값이면 같은 객체 (다시 조립하지 않게)', () => {
    const prev = { date: today, percent: 23 };
    expect(nextBatteryLow(prev, 0.23, today, false)).toBe(prev);
    expect(nextBatteryLow(prev, 0.21, today, false)).toEqual({ date: today, percent: 21 });
  });

  it('어제 것은 무시한다', () => {
    const yesterday = { date: '2026-11-30', percent: 10 };
    expect(nextBatteryLow(yesterday, 0.4, today, false)).toBeNull();
    expect(nextBatteryLow(yesterday, 0.2, today, false)).toEqual({ date: today, percent: 20 });
  });

  it('배터리를 모르면(-1) 바꾸지 않는다', () => {
    const prev = { date: today, percent: 20 };
    expect(nextBatteryLow(prev, -1, today, false)).toBe(prev);
    expect(nextBatteryLow(null, -1, today, false)).toBeNull();
  });
});

describe('batteryBadge', () => {
  it('사유 칸 문구', () => {
    expect(batteryBadge({ date: today, percent: 23 })).toBe('배터리 23%');
  });
});
