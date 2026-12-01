// 아맞다 — 무엇이 열려 있나 (docs/결제-잠금-설계.md 2장)
//
// 잠금은 여기 한 곳에서 정한다. 화면·알림은 canUse(기능)만 묻고, 구독 여부를 직접 보지 않는다.
// 권한(entitlement) id는 RevenueCat에 만든 것과 같다:
//   plus              플러스·가족 구독
//   family            가족 구독
//   character_<id>    캐릭터 단품 (구독을 끊어도 남는다)
//
// 원칙: 핵심 기능(외출 감지·긴급 알림·체크리스트·날씨·꼭 챙김·버스·위젯·알람·메모·반응 문구·수습 안내·
// 직접 쓰기·BYOK AI)은 여기 넣지 않는다 — 표에 없으면 잠글 수 없다.

import type { AlertVoiceId } from '@/types';

export type Feature =
  | `voice:${AlertVoiceId}`      // 말투 캐릭터
  | `voiceAudio:${AlertVoiceId}` // 캐릭터 목소리 (TTS, 아직 없음)
  | 'trips.create'               // 여행 짐 목록 새로 만들기
  | 'sync'                       // 여러 기기 동기화 (아직 없음)
  | 'serverAi'                   // 키 없이 쓰는 AI (아직 없음)
  | 'nfc' | 'watch' | 'mirror'   // 연동 기기 (아직 없음)
  | 'family' | 'sharedChecklist';// 가족 (아직 없음)

// 권한 흉내(진단 화면)를 쓸 수 있는 빌드 — 개발 빌드나 EXPO_PUBLIC_BILLING_TEST=1 시험용 빌드만.
// 정식 빌드에서는 흉내로 넣은 권한을 시작할 때 버린다 (store merge).
export const BILLING_TEST = __DEV__ || process.env.EXPO_PUBLIC_BILLING_TEST === '1';

// 무료로 열린 말투 — 기본, 직접 쓰기, 캐릭터 1명 (docs/수익-모델-설계.md 6장 2번, 바꾸려면 여기만)
export const FREE_VOICES: readonly AlertVoiceId[] = ['basic', 'custom', 'friend'];
// 무료로 동시에 가질 수 있는 여행 짐 목록 (끝나지 않은 것)
export const FREE_TRIP_LIMIT = 1;

export interface EntitlementContext {
  active: readonly string[];  // 지금 가진 권한 id
  openTrips?: number;          // 끝나지 않은 여행 수 (trips.create 판단용)
}

function has(ctx: EntitlementContext, id: string): boolean {
  return ctx.active.includes(id);
}

export function canUse(feature: Feature, ctx: EntitlementContext): boolean {
  const plus = has(ctx, 'plus');
  if (feature.startsWith('voice:')) {
    const id = feature.slice('voice:'.length) as AlertVoiceId;
    return FREE_VOICES.includes(id) || plus || has(ctx, `character_${id}`);
  }
  if (feature.startsWith('voiceAudio:')) {
    const id = feature.slice('voiceAudio:'.length);
    return plus || has(ctx, `character_${id}`);
  }
  switch (feature) {
    case 'trips.create':
      return plus || (ctx.openTrips ?? 0) < FREE_TRIP_LIMIT;
    case 'family':
    case 'sharedChecklist':
      return has(ctx, 'family');
    default:
      return plus;
  }
}

// 알림이 실제로 쓸 말투 — 고른 말투가 잠겨 있으면(구독이 끝났거나 아직 안 산 캐릭터) 기본 말투.
// 고른 설정은 지우지 않는다: 다시 구독하면 그대로 돌아온다 (있던 것을 빼앗지 않는다).
export function effectiveVoiceId(voice: AlertVoiceId | undefined, active: readonly string[]): AlertVoiceId {
  const id = voice ?? 'basic';
  return canUse(`voice:${id}`, { active }) ? id : 'basic';
}
