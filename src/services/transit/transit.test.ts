import {
  addWalkSample,
  adviseLeave,
  estimateWalkSec,
  formatDuration,
  parseGyeonggiArrivals,
  parseSeoulArrMsg,
  parseSeoulArrivals,
  transitStatusView,
  typicalWalkSec,
  WALK_SAMPLE_LIMIT,
  worstWalkSec,
} from './transit';

describe('parseSeoulArrMsg', () => {
  it('분·초를 읽는다', () => {
    expect(parseSeoulArrMsg('6분후[2번째 전]')).toBe(360);
    expect(parseSeoulArrMsg('5분1초후[3번째 전]')).toBe(301);
    expect(parseSeoulArrMsg('40초후[1번째 전]')).toBe(40);
  });
  it('곧 도착은 30초', () => {
    expect(parseSeoulArrMsg('곧 도착')).toBe(30);
  });
  it('차가 없으면 null', () => {
    expect(parseSeoulArrMsg('출발대기')).toBeNull();
    expect(parseSeoulArrMsg('운행종료')).toBeNull();
    expect(parseSeoulArrMsg('')).toBeNull();
    expect(parseSeoulArrMsg(undefined)).toBeNull();
  });
});

describe('parseSeoulArrivals', () => {
  // 2026-11-30 실제 응답(getStationByUid 02503)에서 필요한 필드만 옮겼다
  const body = {
    msgHeader: { headerCd: '0' },
    msgBody: {
      itemList: [
        { busRouteId: '100900003', rtNm: '종로09', traTime1: '377', traTime2: '0', arrmsg1: '6분후[2번째 전]', arrmsg2: '출발대기', isLast1: '0' },
        { busRouteId: '100100118', rtNm: '472', traTime1: '0', traTime2: '0', arrmsg1: '곧 도착', arrmsg2: '9분2초후[5번째 전]', isLast1: '1' },
        { busRouteId: '100100001', rtNm: '01A', traTime1: '0', traTime2: '0', arrmsg1: '운행종료', arrmsg2: '운행종료' },
      ],
    },
  };
  it('노선마다 다음 차들을 초로 준다', () => {
    expect(parseSeoulArrivals(body)).toEqual([
      { lineId: '100900003', lineName: '종로09', etaSec: [377], isLast: undefined },
      { lineId: '100100118', lineName: '472', etaSec: [30, 542], isLast: true },
      { lineId: '100100001', lineName: '01A', etaSec: [], isLast: undefined },
    ]);
  });
  it('결과 없음(itemList null)이면 빈 배열', () => {
    expect(parseSeoulArrivals({ msgBody: { itemList: null } })).toEqual([]);
    expect(parseSeoulArrivals(null)).toEqual([]);
  });
});

describe('parseGyeonggiArrivals', () => {
  it('predictTimeSec를 쓰고, 빈 문자열은 차 없음', () => {
    const body = {
      response: {
        msgBody: {
          busArrivalList: [
            { routeId: 200000283, routeName: '3000(예약)', predictTime1: '', predictTimeSec1: '', predictTime2: '', predictTimeSec2: '' },
            { routeId: 200000115, routeName: '7770', predictTime1: 7, predictTimeSec1: 431, predictTime2: 22, predictTimeSec2: '' },
          ],
        },
      },
    };
    expect(parseGyeonggiArrivals(body)).toEqual([
      { lineId: '200000283', lineName: '3000(예약)', etaSec: [] },
      { lineId: '200000115', lineName: '7770', etaSec: [431, 1320] },
    ]);
  });
  it('노선 하나가 객체로 와도 읽는다', () => {
    const body = { response: { msgBody: { busArrivalList: { routeId: 1, routeName: '10', predictTimeSec1: 60 } } } };
    expect(parseGyeonggiArrivals(body)).toEqual([{ lineId: '1', lineName: '10', etaSec: [60] }]);
  });
});

describe('도보 시간', () => {
  it('거리 추정은 넉넉하게, 30초 단위 올림', () => {
    expect(estimateWalkSec(300)).toBe(450);  // 300×1.3 + 60 = 450
    expect(estimateWalkSec(0)).toBe(60);
  });
  it('기록이 적으면 추정값과 기록 중 느린 쪽', () => {
    expect(worstWalkSec({ walkEstimateSec: 400, walkSamplesSec: [300, 350] })).toBe(400);
    expect(worstWalkSec({ walkEstimateSec: 400, walkSamplesSec: [300, 480] })).toBe(480);
  });
  it('기록이 모이면 90번째 백분위 — 한 번 튄 기록에 끌려가지 않는다', () => {
    const samples = [300, 310, 320, 330, 340, 350, 360, 370, 380, 900];
    expect(worstWalkSec({ walkEstimateSec: 600, walkSamplesSec: samples })).toBe(380);
  });
  it('평소 시간은 중앙값', () => {
    expect(typicalWalkSec({ walkEstimateSec: 500, walkSamplesSec: [] })).toBe(400);
    expect(typicalWalkSec({ walkEstimateSec: 500, walkSamplesSec: [300, 340, 320] })).toBe(320);
  });
  it('기록은 최근 것만 남긴다', () => {
    const many = Array.from({ length: WALK_SAMPLE_LIMIT }, (_, i) => i + 1);
    const next = addWalkSample(many, 999);
    expect(next).toHaveLength(WALK_SAMPLE_LIMIT);
    expect(next[next.length - 1]).toBe(999);
    expect(next[0]).toBe(2);
  });
});

describe('adviseLeave', () => {
  const walk = { worstSec: 300, typicalSec: 240 };
  const now = 1_000_000;
  const snap = (lines: { id: string; name: string; eta: number[] }[], fetchedAt = now) => ({
    fetchedAt,
    lines: lines.map((l) => ({ lineId: l.id, lineName: l.name, etaSec: l.eta })),
  });

  it('최악 도보 + 1분 안쪽에 오는 차면 지금 나가라', () => {
    const a = adviseLeave(snap([{ id: 'a', name: '472', eta: [400] }]), ['a'], walk, now);
    expect(a.status).toBe('leaveNow');
    expect(a.target).toEqual({ lineName: '472', etaSec: 400, leaveInSec: 40 });
  });

  it('여유가 있으면 몇 분 뒤에 나가면 되는지', () => {
    const a = adviseLeave(snap([{ id: 'a', name: '472', eta: [900] }]), ['a'], walk, now);
    expect(a.status).toBe('wait');
    expect(a.target?.leaveInSec).toBe(540);
  });

  it('첫 차는 늦었으면 다음 차로, 서두르면 탈 수 있는 차는 따로 알려준다', () => {
    const a = adviseLeave(snap([{ id: 'a', name: '472', eta: [330, 1200] }]), ['a'], walk, now);
    expect(a.target?.etaSec).toBe(1200);
    expect(a.runFor).toEqual({ lineName: '472', etaSec: 330, leaveInSec: -30 });
  });

  it('평소 걸음으로도 못 닿는 차는 "뛰면"에 넣지 않는다', () => {
    const a = adviseLeave(snap([{ id: 'a', name: '472', eta: [200, 1200] }]), ['a'], walk, now);
    expect(a.runFor).toBeNull();
  });

  it('고른 노선만 보고, 여러 노선이면 먼저 탈 수 있는 차', () => {
    const a = adviseLeave(
      snap([{ id: 'a', name: '472', eta: [1500] }, { id: 'b', name: '421', eta: [800] }, { id: 'c', name: '9', eta: [500] }]),
      ['a', 'b'], walk, now,
    );
    expect(a.target?.lineName).toBe('421');
  });

  it('조회 뒤 흐른 시간만큼 줄여서 본다', () => {
    const a = adviseLeave(snap([{ id: 'a', name: '472', eta: [900] }], now - 120_000), ['a'], walk, now);
    expect(a.target?.etaSec).toBe(780);
  });

  it('차 정보가 없으면 noBus', () => {
    const a = adviseLeave(snap([{ id: 'a', name: '472', eta: [] }]), ['a'], walk, now);
    expect(a.status).toBe('noBus');
    expect(a.target).toBeNull();
  });
});

describe('formatDuration', () => {
  it('읽기 쉬운 단위', () => {
    expect(formatDuration(10)).toBe('곧');
    expect(formatDuration(47)).toBe('47초');
    expect(formatDuration(65)).toBe('1분');
    expect(formatDuration(100)).toBe('1분 30초');
    expect(formatDuration(170)).toBe('3분');
    expect(formatDuration(725)).toBe('12분');
  });
});

describe('transitStatusView', () => {
  // 2026-12-01 08:00:00 (로컬)
  const now = new Date(2026, 11, 1, 8, 0, 0).getTime();
  const walk = { worstSec: 300, typicalSec: 240 };
  const advise = (eta: number[]) =>
    adviseLeave({ fetchedAt: now, lines: [{ lineId: 'a', lineName: '472', etaSec: eta }] }, ['a'], walk, now);

  it('나가기 전: 나갈 시각까지 센다', () => {
    const v = transitStatusView(advise([900]), 'before', now);
    expect(v.title).toBe('08:09에 나가면 472번 탄다');
    expect(v.countdownTo).toBe(now + 540_000);
    // 나갈 시각 + 1분까지 (버스 일찍 오는 여유 안에선 아직 탈 수 있다)
    expect(v.expiresAt).toBe(now + 600_000);
    expect(v.body).toContain('08:15 도착');
    expect(v.body).toContain('08:00 기준');
  });

  it('곧 나가야 하면 "지금", 30초도 안 남았으면 시계 없이', () => {
    expect(transitStatusView(advise([400]), 'before', now).title).toBe('지금 나가면 472번 탄다');
    const v = transitStatusView(advise([370]), 'before', now);
    expect(v.countdownTo).toBeNull();
    expect(v.expiresAt).toBe(now + 70_000);
  });

  it('서두르면 탈 차를 덧붙인다', () => {
    expect(transitStatusView(advise([330, 1200]), 'before', now).body).toContain('서두르면 472번');
  });

  it('집을 나선 뒤에는 먼저 오는 차까지 센다', () => {
    const v = transitStatusView(advise([330, 1200]), 'enroute', now);
    expect(v.title).toBe('472번 5분 30초 후 도착');
    expect(v.countdownTo).toBe(now + 330_000);
  });

  it('걷는 중엔 집에서부터의 도보 시간보다 가까운 차도 보여준다', () => {
    // 평소 도보 240초보다 빨리 오는 차 — 나가기 전 기준으론 못 타지만 이미 걷는 중이면 탈 수 있다
    const v = transitStatusView(advise([180, 1200]), 'enroute', now);
    expect(v.title).toBe('472번 3분 후 도착');
    expect(v.body).toContain('다음 472번 08:20');
  });

  it('걷는 중에 1분 안에 오는 차뿐이면 정보 없음으로 (못 탈 차를 세지 않는다)', () => {
    const v = transitStatusView(advise([40]), 'enroute', now);
    expect(v.countdownTo).toBeNull();
  });

  it('걷는 중이라도 1분 안에 오는 차는 건너뛰고 다음 차를 센다', () => {
    const v = transitStatusView(advise([40, 600]), 'enroute', now);
    expect(v.title).toBe('472번 10분 후 도착');
    expect(v.expiresAt).toBe(now + 600_000);
  });

  it('차가 없으면 시계 없이 잠깐만', () => {
    const v = transitStatusView(advise([]), 'before', now);
    expect(v.countdownTo).toBeNull();
    expect(v.expiresAt).toBe(now + 10 * 60_000);
  });
});
