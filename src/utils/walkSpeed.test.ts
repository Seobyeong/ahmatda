import {
  DETOUR, DOOR_SEC, MAX_WALK_DISTANCE_M, STANDARD_SPEED_MPS,
  distanceM, leaveTime, personalSpeed, speedVsStandardPct, walkMinutes,
} from './walkSpeed';

describe('distanceM', () => {
  it('위도 0.001도 ≈ 111m', () => {
    expect(distanceM({ lat: 37.5, lon: 127 }, { lat: 37.501, lon: 127 })).toBeCloseTo(111, 0);
  });
});

describe('personalSpeed', () => {
  it(`기록이 3번 모이기 전엔 null (보통 걸음)`, () => {
    expect(personalSpeed(500, [300, 320])).toBeNull();
  });

  it('중앙값으로 계산한다 — 문 앞 시간을 빼고', () => {
    // 500m 직선 → 650m 길, 중앙값 360초 - 60 = 300초 걷기 → 약 2.17m/s
    const s = personalSpeed(500, [340, 360, 900])!;
    expect(s).toBeCloseTo((500 * DETOUR) / (360 - DOOR_SEC), 5);
  });

  it('기록이 짝수 개면 가운데 둘의 평균', () => {
    const s = personalSpeed(500, [200, 220, 600, 620])!;
    expect(s).toBeCloseTo((500 * DETOUR) / (410 - DOOR_SEC), 5);
  });

  it('말이 안 되는 값은 범위 안으로', () => {
    expect(personalSpeed(1000, [60, 60, 60])).toBe(2.2);
    expect(personalSpeed(200, [1800, 1800, 1800])).toBe(0.6);
  });

  it('정류장이 너무 가까우면 재지 않는다', () => {
    expect(personalSpeed(100, [120, 130, 140])).toBeNull();
  });
});

describe('speedVsStandardPct', () => {
  it('보통 대비 %', () => {
    expect(speedVsStandardPct(STANDARD_SPEED_MPS)).toBe(0);
    expect(speedVsStandardPct(STANDARD_SPEED_MPS * 1.15)).toBe(15);
    expect(speedVsStandardPct(STANDARD_SPEED_MPS * 0.8)).toBe(-20);
  });
});

describe('walkMinutes', () => {
  it('보통 걸음 — 600m 직선이면 약 12분', () => {
    // 60 + 780/1.2 = 710초 → 12분
    expect(walkMinutes(600)).toBe(12);
  });

  it('빠른 걸음이면 짧게', () => {
    expect(walkMinutes(600, 1.6)!).toBeLessThan(walkMinutes(600)!);
  });

  it('걸어갈 거리가 아니면 null', () => {
    expect(walkMinutes(MAX_WALK_DISTANCE_M + 1)).toBeNull();
  });
});

describe('leaveTime', () => {
  it('5분 일찍 도착하게', () => {
    expect(leaveTime('10:00', 12)).toBe('09:43');
  });

  it('자정 전으로 넘어가면 null', () => {
    expect(leaveTime('00:05', 12)).toBeNull();
  });
});
