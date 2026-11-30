import React from 'react';
import { Image } from 'react-native';

// 아맞다 캐릭터 — 안테나 달린 하얀 친구, 보라 크로스백 (2026-12-01, 그린 그림으로 교체).
// 평소 화면은 도구처럼 조용하게 두고, 상태 화면과 묻는 순간에만 나온다.
// 그림은 보라 배경이 들어간 정사각형이라 둥근 모서리 스티커로 보여 준다.
// (앱 색상을 따라 바뀌지 않는다 — 배경 투명 그림을 받으면 뒤 색을 메인 색으로 바꿀 수 있다.)
export type MascotMood =
  | 'logo'     // 앱 아이콘과 같은 당황(이마탁) — 왼쪽 위 로고
  | 'oops'     // 당황(이마탁) — 안 챙기고 나갔을 때
  | 'idle'     // 기본 — 빈 목록, 불러오는 중
  | 'curious'  // 호기심 — 앱이 묻는 순간 (공휴일 질문 등)
  | 'happy'    // 기쁨 — 다 챙김, 설정 끝
  | 'sorry'    // 좌절 — 실패, 오류
  | 'hurry';   // 긴급 — 알람, 나갈 시간

const IMAGES = {
  oops: require('../../assets/mascot/oops.png'),
  idle: require('../../assets/mascot/idle.png'),
  curious: require('../../assets/mascot/curious.png'),
  happy: require('../../assets/mascot/happy.png'),
  sorry: require('../../assets/mascot/sorry.png'),
  hurry: require('../../assets/mascot/hurry.png'),
} as const;

interface MascotProps {
  mood?: MascotMood;
  size?: number;
}

export function Mascot({ mood = 'idle', size = 72 }: MascotProps) {
  const source = IMAGES[mood === 'logo' ? 'oops' : mood];
  return (
    // 장식이라 화면 낭독기는 건너뛴다 — 옆의 글이 같은 내용을 말한다.
    <Image
      source={source}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      fadeDuration={0}
    />
  );
}
