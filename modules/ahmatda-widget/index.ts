// 홈 위젯 네이티브 모듈 (Android 전용, modules/ahmatda-widget/android).
// iOS·테스트 환경·모듈이 빌드에 안 들어간 개발 빌드에서는 조용히 아무것도 하지 않는다.
import { requireOptionalNativeModule } from 'expo';

interface AhmatdaWidgetNative {
  setSnapshot(json: string): void;
  setTransit?(json: string): void;
  consumeLeaveNonce?(nonce: string): boolean;
  takePendingChecks?(): string;
}

const native = requireOptionalNativeModule<AhmatdaWidgetNative>('AhmatdaWidget');

export function setWidgetSnapshot(snapshot: object): void {
  native?.setSnapshot(JSON.stringify(snapshot));
}

// 버스 한 줄 — null이면 지운다. 모듈이 예전 빌드라 함수가 없으면 아무것도 안 한다.
export function setWidgetTransit(view: { title: string; countdownTo: number | null; expiresAt: number } | null): void {
  try {
    native?.setTransit?.(view ? JSON.stringify(view) : '');
  } catch {
    // 위젯은 보조 표시 — 실패해도 조용히
  }
}

// 위젯 [떠나기] 링크의 n이 위젯이 발급한 값이면 true (한 번만). 다른 앱이 보낸 링크, 최근 앱 목록에서
// 다시 연 예전 링크는 false. 쓰고 나면 위젯이 새 값으로 다시 그려진다.
export function consumeLeaveNonce(nonce: string): boolean {
  try {
    return native?.consumeLeaveNonce?.(nonce) ?? false;
  } catch {
    return false;
  }
}

// 위젯 물건 줄 [챙김]으로 쌓인 것 (C3) — 가져가면 네이티브 쪽은 비운다. 모듈이 없거나 깨진 값이면 [].
export function takePendingWidgetChecks(): Array<{ label: string; date: string }> {
  try {
    const raw = native?.takePendingChecks?.() ?? '[]';
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is { label: string; date: string } => typeof x?.label === 'string' && typeof x?.date === 'string'
    );
  } catch {
    return [];
  }
}
