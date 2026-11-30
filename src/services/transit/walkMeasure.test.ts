import { walkSampleFrom } from './walkMeasure';

const MIN = 60_000;

describe('walkSampleFrom', () => {
  const enterAt = 100 * MIN;

  it('마지막 Wi-Fi 이탈부터 정류장 진입까지', () => {
    expect(walkSampleFrom([{ type: 'wifiExit', at: enterAt - 6 * MIN }], enterAt)).toBe(360);
  });

  it('다시 집 Wi-Fi에 붙었다가 나갔으면 나중 이탈부터', () => {
    const signals = [
      { type: 'wifiExit' as const, at: enterAt - 20 * MIN },
      { type: 'wifiReturn' as const, at: enterAt - 15 * MIN },
      { type: 'wifiExit' as const, at: enterAt - 5 * MIN },
    ];
    expect(walkSampleFrom(signals, enterAt)).toBe(300);
  });

  it('이탈 뒤 집 Wi-Fi로 돌아온 채면 재지 않는다', () => {
    const signals = [
      { type: 'wifiExit' as const, at: enterAt - 10 * MIN },
      { type: 'wifiReturn' as const, at: enterAt - 8 * MIN },
    ];
    expect(walkSampleFrom(signals, enterAt)).toBeNull();
  });

  it('너무 짧거나 길면 버린다 (외출이 아니거나 다른 데 들렀음)', () => {
    expect(walkSampleFrom([{ type: 'wifiExit', at: enterAt - 10_000 }], enterAt)).toBeNull();
    expect(walkSampleFrom([{ type: 'wifiExit', at: enterAt - 45 * MIN }], enterAt)).toBeNull();
  });

  it('진입 뒤의 신호는 보지 않는다', () => {
    expect(walkSampleFrom([{ type: 'wifiExit', at: enterAt + MIN }], enterAt)).toBeNull();
  });

  it('폴링이 뒤늦게 본 이탈로는 재지 않는다', () => {
    expect(walkSampleFrom([{ type: 'wifiExit', at: enterAt - 2 * MIN, polled: true }], enterAt)).toBeNull();
  });

  it('위치 신호는 시작으로 쓰지 않는다', () => {
    expect(walkSampleFrom([{ type: 'locationExit', at: enterAt - 5 * MIN }], enterAt)).toBeNull();
  });
});
