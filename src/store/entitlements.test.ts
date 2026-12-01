jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

import { activeEntitlements, effectiveVoice, restoredEntitlements, useAppStore } from './index';

const empty = { active: [], verifiedAt: null };
const settings = (alertVoice: string) => ({ userSettings: { alertVoice } }) as never;

describe('restoredEntitlements — 잠금 전 데이터', () => {
  it('잠금 전에 고른 캐릭터는 선물로 열어 둔다', () => {
    const ent = restoredEntitlements(settings('mom'), empty);
    expect(ent.legacy).toEqual(['character_mom']);
    expect(effectiveVoice({ entitlements: ent, userSettings: { alertVoice: 'mom' } } as never)).toBe('mom');
  });

  it('무료 말투를 골랐으면 선물 없음', () => {
    expect(restoredEntitlements(settings('friend'), empty).legacy).toBeUndefined();
  });

  it('이미 권한 기록이 있는 데이터(잠금 뒤)는 선물을 새로 주지 않는다', () => {
    const persisted = { userSettings: { alertVoice: 'mom' }, entitlements: empty } as never;
    expect(restoredEntitlements(persisted, empty).legacy).toBeUndefined();
  });
});

describe('restoredEntitlements — 권한 흉내', () => {
  it('개발 빌드(테스트 환경)에서는 흉내 권한을 그대로 둔다', () => {
    const persisted = { entitlements: { active: ['plus'], verifiedAt: 1, fake: true } } as never;
    expect(restoredEntitlements(persisted, empty).active).toEqual(['plus']);
  });
});

describe('setEntitlements', () => {
  it('스토어 권한이 바뀌어도 선물 캐릭터는 남는다', () => {
    useAppStore.setState({ entitlements: { active: [], verifiedAt: null, legacy: ['character_mom'] } });
    useAppStore.getState().setEntitlements(['plus']);
    const state = useAppStore.getState();
    expect(state.entitlements.legacy).toEqual(['character_mom']);
    expect(activeEntitlements(state)).toEqual(['plus', 'character_mom']);
  });
});

describe('약관 동의', () => {
  it('동의하면 현재 버전·위치 동의가 남고, 위치만 철회·재동의할 수 있다', () => {
    const { needsConsent } = require('../legal/consent');
    expect(needsConsent(useAppStore.getState().legalConsent)).toBe(true);
    useAppStore.getState().acceptLegal();
    const c = useAppStore.getState().legalConsent!;
    expect(needsConsent(c)).toBe(false);
    expect(c).toMatchObject({ age14: true, location: true });

    useAppStore.getState().setLocationConsent(false);
    expect(useAppStore.getState().legalConsent).toMatchObject({ location: false, version: c.version });
    expect(needsConsent(useAppStore.getState().legalConsent)).toBe(false);
  });
});
