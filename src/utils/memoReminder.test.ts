import { customReminder, formatReminder, reminderPresets } from './memoReminder';

describe('reminderPresets', () => {
  it('아침엔 1시간 뒤·오늘 저녁·내일 아침', () => {
    const now = new Date(2026, 11, 1, 10, 0);
    expect(reminderPresets(now).map((p) => p.id)).toEqual(['in1h', 'tonight', 'tomorrow']);
    expect(new Date(reminderPresets(now)[2].at)).toEqual(new Date(2026, 11, 2, 9, 0));
  });
  it('저녁 7시가 가까우면 "오늘 저녁"은 뺀다', () => {
    const now = new Date(2026, 11, 1, 18, 45);
    expect(reminderPresets(now).map((p) => p.id)).toEqual(['in1h', 'tomorrow']);
  });
});

describe('customReminder', () => {
  const now = new Date(2026, 11, 1, 10, 0);
  it('날짜 + 시각', () => {
    expect(customReminder(now, 2, '08:30')).toBe(new Date(2026, 11, 3, 8, 30).getTime());
  });
  it('지난 시각이나 잘못된 형식은 null', () => {
    expect(customReminder(now, 0, '09:00')).toBeNull();
    expect(customReminder(now, 0, '9시')).toBeNull();
  });
});

describe('formatReminder', () => {
  const now = new Date(2026, 11, 1, 10, 0); // 화요일
  it('오늘·내일·그 뒤', () => {
    expect(formatReminder(new Date(2026, 11, 1, 19, 0).getTime(), now)).toBe('오늘 19:00');
    expect(formatReminder(new Date(2026, 11, 2, 9, 0).getTime(), now)).toBe('내일 09:00');
    expect(formatReminder(new Date(2026, 11, 3, 9, 0).getTime(), now)).toBe('12/3(목) 09:00');
  });
});
