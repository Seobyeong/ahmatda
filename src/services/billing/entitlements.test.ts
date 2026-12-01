import { FREE_TRIP_LIMIT, canUse, effectiveVoiceId } from './entitlements';

const none = { active: [] as string[] };
const plus = { active: ['plus'] };
const family = { active: ['plus', 'family'] };

describe('canUse — 말투', () => {
  it('기본·직접 쓰기·무료 캐릭터는 누구나', () => {
    expect(canUse('voice:basic', none)).toBe(true);
    expect(canUse('voice:custom', none)).toBe(true);
    expect(canUse('voice:friend', none)).toBe(true);
  });

  it('나머지 캐릭터는 플러스나 그 캐릭터 단품', () => {
    expect(canUse('voice:mom', none)).toBe(false);
    expect(canUse('voice:mom', plus)).toBe(true);
    expect(canUse('voice:mom', { active: ['character_mom'] })).toBe(true);
    expect(canUse('voice:secretary', { active: ['character_mom'] })).toBe(false);
  });

  it('목소리는 무료 캐릭터라도 플러스나 단품', () => {
    expect(canUse('voiceAudio:friend', none)).toBe(false);
    expect(canUse('voiceAudio:friend', { active: ['character_friend'] })).toBe(true);
    expect(canUse('voiceAudio:mom', plus)).toBe(true);
  });
});

describe('canUse — 여행 짐', () => {
  it(`무료는 끝나지 않은 여행 ${FREE_TRIP_LIMIT}개까지 만든다`, () => {
    expect(canUse('trips.create', { active: [], openTrips: 0 })).toBe(true);
    expect(canUse('trips.create', { active: [], openTrips: FREE_TRIP_LIMIT })).toBe(false);
  });

  it('플러스는 제한 없음', () => {
    expect(canUse('trips.create', { active: ['plus'], openTrips: 10 })).toBe(true);
  });
});

describe('canUse — 구독 기능', () => {
  it('플러스 기능', () => {
    for (const f of ['sync', 'serverAi', 'nfc', 'watch', 'mirror'] as const) {
      expect(canUse(f, none)).toBe(false);
      expect(canUse(f, plus)).toBe(true);
    }
  });

  it('가족 기능은 가족 구독만', () => {
    expect(canUse('family', plus)).toBe(false);
    expect(canUse('sharedChecklist', plus)).toBe(false);
    expect(canUse('family', family)).toBe(true);
    expect(canUse('sharedChecklist', family)).toBe(true);
  });

  it('캐릭터 단품은 구독 기능을 열지 않는다', () => {
    expect(canUse('sync', { active: ['character_mom'] })).toBe(false);
  });
});

describe('effectiveVoiceId', () => {
  it('쓸 수 있으면 그대로', () => {
    expect(effectiveVoiceId('mom', ['plus'])).toBe('mom');
    expect(effectiveVoiceId('friend', [])).toBe('friend');
    expect(effectiveVoiceId('custom', [])).toBe('custom');
  });

  it('잠겼으면 기본 말투 (구독이 끝난 경우)', () => {
    expect(effectiveVoiceId('mom', [])).toBe('basic');
    expect(effectiveVoiceId('secretary', ['character_mom'])).toBe('basic');
  });

  it('없으면 기본', () => {
    expect(effectiveVoiceId(undefined, [])).toBe('basic');
  });
});
