// 위치기반서비스 동의 철회·재동의 (위치기반서비스 이용약관 제7조, 위치정보법 제24조)
//
// 철회하면: 앱이 위치를 쓰지 않는다(utils/location·집 등록·머문 곳 감지가 isLocationConsented를 본다),
// 기기에 남은 집·머문 곳·정류장 좌표, 장소 좌표 기억, 이용·제공 기록을 지우고 지오펜스를 푼다.
// 휴대폰의 위치 권한은 앱이 끌 수 없어서 그대로다 — 화면에서 설정으로 가는 길을 함께 안내한다.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { HOME_COORDS_KEY, HomeGeofence } from '@/services/departure/homeGeofence';
import { AwayPlaceService } from '@/services/departure/AwayPlaceService';
import { StopGeofence } from '@/services/transit/stopGeofence';
import { PLACE_GEOCODE_KEY, forgetPlaceCache } from '@/services/walk/PlaceWalkService';
import { LocationUseLog } from './locationUseLog';

export const LocationConsent = {
  async withdraw(): Promise<void> {
    const { useAppStore } = await import('@/store');
    useAppStore.getState().setLocationConsent(false);
    useAppStore.getState().setTransitRoute(null);
    forgetPlaceCache();
    await AsyncStorage.multiRemove([HOME_COORDS_KEY, PLACE_GEOCODE_KEY]).catch(() => {});
    await Promise.all([
      HomeGeofence.sync().catch(() => false),
      StopGeofence.sync(null).catch(() => false),
      AwayPlaceService.resetForTest().catch(() => {}),
      LocationUseLog.clear(),
    ]);
  },

  async restore(): Promise<void> {
    const { useAppStore } = await import('@/store');
    useAppStore.getState().setLocationConsent(true);
  },
};
