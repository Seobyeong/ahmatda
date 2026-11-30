import { isEventOnDay } from './calendarDay';

// 2026-12-07 월요일, 12-08 화요일
const MON = new Date(2026, 11, 7);
const TUE = new Date(2026, 11, 8);
const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();

describe('isEventOnDay', () => {
  test('안드로이드 종일 일정(UTC 자정)은 그날만 — 다음 날로 새지 않는다', () => {
    const ev = { allDay: true, startDate: '2026-12-07T00:00:00.000Z', endDate: '2026-12-08T00:00:00.000Z' };
    expect(isEventOnDay(ev, MON)).toBe(true);
    expect(isEventOnDay(ev, TUE)).toBe(false);
  });

  test('iOS 종일 일정(기기 시간 자정)도 그날만', () => {
    const ev = { allDay: true, startDate: local(7, 0), endDate: local(8, 0) };
    expect(isEventOnDay(ev, MON)).toBe(true);
    expect(isEventOnDay(ev, TUE)).toBe(false);
  });

  test('여러 날 종일 일정은 끝 날짜 전날까지', () => {
    const ev = { allDay: true, startDate: '2026-12-07T00:00:00.000Z', endDate: '2026-12-09T00:00:00.000Z' };
    expect(isEventOnDay(ev, MON)).toBe(true);
    expect(isEventOnDay(ev, TUE)).toBe(true);
    expect(isEventOnDay(ev, new Date(2026, 11, 9))).toBe(false);
  });

  test('자정을 넘기는 일정은 시작한 날 것', () => {
    const ev = { startDate: local(7, 22), endDate: local(8, 1) };
    expect(isEventOnDay(ev, MON)).toBe(true);
    expect(isEventOnDay(ev, TUE)).toBe(false);
  });

  test('자정에 끝나는 일정은 다음 날에 안 나온다', () => {
    const ev = { startDate: local(7, 23), endDate: local(8, 0) };
    expect(isEventOnDay(ev, TUE)).toBe(false);
  });

  test('평범한 일정', () => {
    const ev = { startDate: local(8, 9), endDate: local(8, 18) };
    expect(isEventOnDay(ev, MON)).toBe(false);
    expect(isEventOnDay(ev, TUE)).toBe(true);
  });
});
