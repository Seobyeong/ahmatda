import { useEffect, useState } from 'react';
import { useTheme } from '@/constants/theme';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAppStore } from '@/store';
import { OnboardingScreen } from '@/screens/OnboardingScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { ConsentScreen } from '@/screens/ConsentScreen';
import { needsConsent } from '@/legal/consent';

export type SettingsSection = 'time' | 'checklist' | 'weather' | 'departure' | 'transit' | 'display' | 'connect' | 'advanced';

export type RootStackParamList = {
  Onboarding: undefined;
  Dashboard:  undefined;
  // section이 없으면 묶음 목록, 있으면 그 묶음만
  Settings:   { section?: SettingsSection } | undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

// AsyncStorage 복원(persist rehydration)은 비동기라 첫 렌더 시점엔
// onboarded가 항상 기본값(false)이다. 복원이 끝나기 전에 분기하면
// 이미 온보딩을 마친 사용자에게도 Onboarding 화면이 잠깐 보인다.
function useStoreHydrated(): boolean {
  const [hydrated, setHydrated] = useState(() => useAppStore.persist.hasHydrated());

  useEffect(() => {
    if (useAppStore.persist.hasHydrated()) {
      setHydrated(true);
      return;
    }
    return useAppStore.persist.onFinishHydration(() => setHydrated(true));
  }, []);

  return hydrated;
}

export default function AppNavigator() {
  const { Colors } = useTheme();
  const hydrated = useStoreHydrated();
  const onboarded = useAppStore(state => state.userSettings.onboarded);
  const consentNeeded = useAppStore(state => needsConsent(state.legalConsent));

  if (!hydrated) {
    // 빈 바탕 대신 대시보드 모양의 실루엣을 보여 준다 (복원은 보통 순식간이지만 기기가 느리면 길어진다)
    return <LoadingSkeleton />;
  }

  // 약관 동의가 먼저 — 처음 시작할 때와, 다시 동의받아야 하는 약관 버전이 나왔을 때 (legal/consent.ts)
  if (consentNeeded) {
    return <ConsentScreen />;
  }

  return (
    <NavigationContainer>
      <Stack.Navigator
        // 화면이 넘어가는 동안 비치는 바탕도 테마를 따른다 (어두운 화면에서 흰 번쩍임 방지)
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.bgDefault } }}
      >
        {!onboarded ? (
          <Stack.Screen name="Onboarding" component={OnboardingScreen} />
        ) : (
          <>
            <Stack.Screen name="Dashboard" component={DashboardScreen} />
            <Stack.Screen name="Settings" component={SettingsScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
