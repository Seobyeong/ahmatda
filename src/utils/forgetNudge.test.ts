import { pickForgetNudge, withForgetNudge, FORGET_NUDGE_KEEP } from './forgetNudge';

const counts = (o: Record<string, number>) => new Map(Object.entries(o));

describe('pickForgetNudge', () => {
  it('최근 7일 2번 이상 놓친 물건을 고른다', () => {
    expect(pickForgetNudge(['지갑', '우산'], counts({ 우산: 2 }), [], '2026-12-01')).toEqual({ label: '우산', times: 2 });
  });

  it('1번만 놓친 물건은 짚지 않는다', () => {
    expect(pickForgetNudge(['우산'], counts({ 우산: 1 }), [], '2026-12-01')).toBeNull();
  });

  it('가장 많이 놓친 것, 같으면 앞의 것', () => {
    expect(pickForgetNudge(['지갑', '우산', '열쇠'], counts({ 지갑: 2, 우산: 3, 열쇠: 3 }), [], '2026-12-01'))
      .toEqual({ label: '우산', times: 3 });
  });

  it('챙긴 물건(목록에 없음)은 짚지 않는다', () => {
    expect(pickForgetNudge(['지갑'], counts({ 우산: 3 }), [], '2026-12-01')).toBeNull();
  });

  it('같은 물건은 7일 안에 다시 짚지 않는다', () => {
    const nudges = [{ date: '2026-11-25', label: '우산' }];
    expect(pickForgetNudge(['우산'], counts({ 우산: 3 }), nudges, '2026-12-01')).toBeNull();
    expect(pickForgetNudge(['우산'], counts({ 우산: 3 }), nudges, '2026-12-02')).toEqual({ label: '우산', times: 3 });
  });

  it('다른 물건은 7일 안이어도 짚는다', () => {
    const nudges = [{ date: '2026-11-29', label: '우산' }];
    expect(pickForgetNudge(['우산', '지갑'], counts({ 우산: 3, 지갑: 2 }), nudges, '2026-12-01'))
      .toEqual({ label: '지갑', times: 2 });
  });

  it('오늘 고른 물건이 있으면 그것만 — 다시 예약해도 같은 제목', () => {
    const nudges = [{ date: '2026-12-01', label: '지갑' }];
    expect(pickForgetNudge(['우산', '지갑'], counts({ 우산: 5, 지갑: 2 }), nudges, '2026-12-01'))
      .toEqual({ label: '지갑', times: 2 });
  });

  it('오늘 고른 물건을 챙겼으면 오늘은 더 짚지 않는다 (하루 한 가지)', () => {
    const nudges = [{ date: '2026-12-01', label: '지갑' }];
    expect(pickForgetNudge(['우산'], counts({ 우산: 5 }), nudges, '2026-12-01')).toBeNull();
  });
});

describe('withForgetNudge', () => {
  it('오늘 것을 더한다', () => {
    expect(withForgetNudge([], '우산', '2026-12-01')).toEqual([{ date: '2026-12-01', label: '우산' }]);
  });

  it('오늘 이미 있으면 그대로', () => {
    const nudges = [{ date: '2026-12-01', label: '지갑' }];
    expect(withForgetNudge(nudges, '우산', '2026-12-01')).toEqual(nudges);
  });

  it('오래된 것부터 버린다', () => {
    const many = Array.from({ length: FORGET_NUDGE_KEEP }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, label: 'x' }));
    const next = withForgetNudge(many, '우산', '2026-12-01');
    expect(next).toHaveLength(FORGET_NUDGE_KEEP);
    expect(next[next.length - 1]).toEqual({ date: '2026-12-01', label: '우산' });
  });
});
