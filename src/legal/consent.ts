// 약관 동의 (legal/terms-of-service.ko.md, legal/location-terms.ko.md)
//
// 처음 시작할 때(그리고 약관을 다시 동의받아야 하는 버전으로 바꿨을 때) 동의 화면을 띄운다 — AppNavigator.
// 위치기반서비스 동의는 철회할 수 있다(위치정보법 제24조). 철회하면 앱은 위치를 쓰지 않고, 남은 좌표와
// 이용·제공 기록을 지운다 (services/legal/locationConsent.ts LocationConsent.withdraw). 다시 동의하면 이어서 쓴다.

// 다시 동의를 받아야 할 만큼 약관이 바뀌면(이용자에게 불리하거나 위치를 새로 쓰는 변경) 올린다.
// 글자만 고친 변경은 올리지 않는다 — 고지만 하면 된다 (약관 제3조).
export const LEGAL_VERSION = '2026-12-01';

export interface LegalConsent {
  version: string;   // 동의한 약관 버전 (LEGAL_VERSION)
  at: number;        // 동의한 시각 (ms)
  age14: true;       // 만 14세 이상 확인
  location: boolean; // 위치기반서비스 이용 동의 — 철회하면 false
  locationAt: number; // 위치 동의·철회를 마지막으로 바꾼 시각
}

export function needsConsent(consent: LegalConsent | null | undefined): boolean {
  return !consent || consent.version !== LEGAL_VERSION;
}

// 위치를 써도 되나 — 아직 동의하지 않았거나(업데이트로 동의 화면이 떠 있는 동안도), 옛 버전에만 동의했거나,
// 철회했으면 false. 앱 시작·백그라운드에서 도는 지오펜스·머문 곳 감지도 이걸 본다.
// 스토어를 늦게 불러온다: utils/location 같은 바닥 모듈이 스토어를 직접 가져오면 순환 참조가 생긴다.
export async function isLocationConsented(): Promise<boolean> {
  const { useAppStore, whenHydrated } = await import('@/store');
  await whenHydrated();
  const consent = useAppStore.getState().legalConsent;
  return !needsConsent(consent) && consent!.location;
}
