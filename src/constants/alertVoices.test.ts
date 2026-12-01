import { VOICES, renderAlert, renderReaction, type AlertVars, type ReactionKind } from './alertVoices';

const vars: AlertVars = { items: ['우산', '노트북', '충전기'], count: 3, departureTime: '08:30' };
const none: AlertVars = { items: [], count: 0, departureTime: '08:30' };

describe('renderAlert — 캐릭터 말투', () => {
  it('기본 말투는 지금까지의 문구와 같다', () => {
    expect(renderAlert('urgent', 'basic', '', vars)).toEqual({ title: '아 맞다! 🚨', lead: '아직 안 챙긴 것이 있어요:' });
    expect(renderAlert('lastCheck', 'basic', '', vars).title).toBe('나가기 전에 3개 남았어요');
    expect(renderAlert('departure', 'basic', '', none).title).toBe('아맞다 🎒');
  });

  it('캐릭터마다 다르게, 물건은 두 개까지', () => {
    expect(renderAlert('urgent', 'friend', '', vars).title).toBe('야야 우산, 노트북 놓고 갔다!! 🚨');
    expect(renderAlert('urgent', 'mom', '', vars).title).toBe('또 우산, 노트북 두고 갔지! 🚨');
    expect(renderAlert('lastCheck', 'secretary', '', vars).title).toBe('나가시기 전에 3건 확인 부탁드립니다');
  });

  it('{물건} 문장인데 물건 이름을 모르면 기본 문장으로', () => {
    expect(renderAlert('urgent', 'friend', '', { ...vars, items: [] }).title).toBe('아 맞다! 🚨');
  });

  it('모든 캐릭터가 모든 알림 문구를 갖고, 빈칸이 남지 않는다', () => {
    const kinds = ['departure', 'lastCheck', 'urgent', 'placeLeave', 'nightly', 'nightlyPreview'] as const;
    VOICES.forEach((v) => kinds.forEach((k) => {
      const { title } = renderAlert(k, v.id, '', vars);
      expect(title.length).toBeGreaterThan(0);
      expect(title).not.toMatch(/\{.+?\}/);
    }));
  });
});

describe('renderAlert — 직접 쓰기', () => {
  const custom = '{물건} 챙겼어? {개수}개 남았다, {출발} 출발!';
  it('빈칸을 채워 제목으로, 본문 첫 줄은 없다', () => {
    expect(renderAlert('urgent', 'custom', custom, vars)).toEqual({ title: '우산, 노트북 챙겼어? 3개 남았다, 08:30 출발!', lead: null });
    expect(renderAlert('placeLeave', 'custom', custom, vars).lead).toBeNull();
  });
  it('물건이 없거나 자기 전 정리거나 문장이 비면 기본 말투', () => {
    expect(renderAlert('departure', 'custom', custom, none).title).toBe('아맞다 🎒');
    expect(renderAlert('nightly', 'custom', custom, vars).title).toBe('아맞다 — 오늘 하루 어땠나요?');
    expect(renderAlert('urgent', 'custom', '  ', vars).title).toBe('아 맞다! 🚨');
  });
});

describe('renderAlert — 특수 문자', () => {
  it('물건 이름의 $ 기호를 그대로 둔다', () => {
    const v = { items: ['$$ 현금', "a$&b"], count: 2, departureTime: '08:30' };
    expect(renderAlert('urgent', 'custom', '{물건} 챙겼어?', v).title).toBe("$$ 현금, a$&b 챙겼어?");
  });
});

describe('renderReaction — 반응 문구', () => {
  const kinds: ReactionKind[] = ['praise', 'praiseEssential', 'streak', 'repeatForget'];

  it('모든 캐릭터가 모든 반응 문구를 갖고, 빈칸이 남지 않는다', () => {
    for (const v of VOICES) {
      for (const k of kinds) {
        const text = renderReaction(k, v.id, { items: ['우산'], times: 3, days: 7 });
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/\{[^}]*\}/);
      }
    }
  });

  it('빈칸을 채운다', () => {
    expect(renderReaction('streak', 'basic', { days: 7 })).toContain('7일째');
    const nudge = renderReaction('repeatForget', 'friend', { items: ['우산'], times: 3 });
    expect(nudge).toContain('우산');
    expect(nudge).toContain('3');
  });

  it('꼭 챙김 물건이 없으면 물건 없는 칭찬으로', () => {
    expect(renderReaction('praiseEssential', 'mom', { items: [] })).toBe(renderReaction('praise', 'mom'));
  });

  it('기본 말투의 칭찬은 지금까지의 배너 문구와 같다', () => {
    expect(renderReaction('praise', 'basic')).toBe('이대로 나가면 돼요.');
  });

  it('직접 쓰기 말투는 기본 말투 문장으로', () => {
    for (const k of kinds) {
      expect(renderReaction(k, 'custom', { items: ['우산'], times: 2, days: 3 }))
        .toBe(renderReaction(k, 'basic', { items: ['우산'], times: 2, days: 3 }));
    }
  });
});
