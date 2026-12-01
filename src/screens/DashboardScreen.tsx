import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { CalendarPlus, ChevronRight, Luggage, MapPin, Moon, Settings } from 'lucide-react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PURPOSES, detectPurposeFromEvents, findMatchingEvent, untaggedEvents } from '../constants/purposes';
import { FontSize, Radius, Space, makeStyles, useTheme } from '../constants/theme';
import { canUseFeature, scheduleOf, taggedPurposes, useAppStore } from '../store';
import { DirectionsService } from '../services/directions/DirectionsService';
import { estimatePlaceWalk, type PlaceWalk } from '../services/walk/PlaceWalkService';
import { buildSuggestions, type AiSuggestion } from '../services/ai/hints';
import { pickNextPlaceEvent } from '../utils/directions';
import { parseEventTime, toDateString } from '../utils/time';
import { describeToday, formatHm, nextAlert, referenceTimeOn } from '../utils/schedule';
import { AiSuggestionCard } from '../components/AiSuggestionCard';
import { Mascot } from '../components/Mascot';
import { PurposeSelector } from '../components/PurposeSelector';
import { Toast } from '../components/Toast';
import { TomorrowPreviewModal } from '../components/TomorrowPreviewModal';
import { MemoModal } from '../components/MemoModal';
import { AddEventSheet } from '../components/AddEventSheet';
import { Button } from '../components/ui';
import { TripSheet } from '../components/TripSheet';
import { tripWhen, upcomingTrips, type Trip } from '../utils/trip';
import type { RootStackParamList } from '../navigation/AppNavigator';
import type { PurposeId } from '../types';
import { ChecklistCard } from './dashboard/ChecklistCard';
import { LeaveBar } from './dashboard/LeaveBar';
import { StatusRow } from './dashboard/StatusRow';
import { HolidayQuestion } from './dashboard/HolidayQuestion';
import { WeatherBlock } from './dashboard/WeatherBlock';
import { TransitCard } from './dashboard/TransitCard';
import { useDashboardData } from './dashboard/useDashboardData';

// 대시보드 — 화면의 뼈대만 여기 있고, 덩어리마다 screens/dashboard/ 아래 파일로 나뉘어 있다.
//   useDashboardData  일정·날씨 불러오기, 날짜 바뀜, 체크리스트 다시 조립
//   StatusRow         외출까지 남은 시간
//   HolidayQuestion   오늘·내일이 공휴일이면 그날 어떻게 할지 묻기
//   WeatherBlock      날씨 요약과 자세히
//   ChecklistCard     체크리스트 (추가·음성·삭제)
//   LeaveBar          아래에 고정된 [떠나기]
export function DashboardScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Dashboard'>) {
  const { Role } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const scrollRef = useRef<ScrollView>(null);
  const checklistYRef = useRef(0);

  const { todayEvents, now, refreshing, refresh, usingFallbackLocation } = useDashboardData();

  const [leaveBarHeight, setLeaveBarHeight] = useState(0);
  const [memoVisible, setMemoVisible] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [tomorrowVisible, setTomorrowVisible] = useState(false);
  // 일정 추가 — 헤더 버튼, 공휴일 질문의 [일정 있어요]. 날짜를 주면 그 날짜로 연다.
  const [addEvent, setAddEvent] = useState<{ date: Date | null } | null>(null);
  // 여행 짐 (C5) — null이면 닫힘, tripId null이면 새로 만들기
  const [tripSheet, setTripSheet] = useState<{ tripId: string | null } | null>(null);
  // 끝나지 않은 여행 전부 (출발 순) — 멀리 있는 여행도 다시 열 수 있게
  const tripsJson = useAppStore((s) => JSON.stringify(upcomingTrips(s.trips, toDateString(now))));
  const shownTrips = JSON.parse(tripsJson) as Trip[];

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const checklist = useAppStore((s) => s.checklist);
  const purposeId = useAppStore((s) => s.purposeId);
  const autoDetected = useAppStore((s) => s.autoDetected);
  const autoDetectedEvent = useAppStore((s) => s.autoDetectedEvent);
  const userSettings = useAppStore((s) => s.userSettings);
  // 다음 출발 알림 시각 표시 — 오늘만 바꾸기·요일별 시간이 바뀌면 다시 그린다.
  const scheduleJson = useAppStore((s) => JSON.stringify(scheduleOf(s)));
  const toast = useAppStore((s) => s.toast);
  const toastAction = useAppStore((s) => s.toastAction);
  const toastTone = useAppStore((s) => s.toastTone);
  const scrollToChecklistRequested = useAppStore((s) => s.scrollToChecklistRequested);
  const tomorrowPreviewRequested = useAppStore((s) => s.tomorrowPreviewRequested);
  const aiEnabled = useAppStore((s) => s.ai.enabled);
  const aiHintCache = useAppStore((s) => s.ai.hintCache);

  const setAutoDetected = useAppStore((s) => s.setAutoDetected);
  const buildChecklist = useAppStore((s) => s.buildChecklist);
  const setPurpose = useAppStore((s) => s.setPurpose);
  const showToast = useAppStore((s) => s.showToast);
  const clearToast = useAppStore((s) => s.clearToast);
  const clearScrollToChecklistRequest = useAppStore((s) => s.clearScrollToChecklistRequest);
  const clearTomorrowPreviewRequest = useAppStore((s) => s.clearTomorrowPreviewRequest);
  const acceptAiSuggestion = useAppStore((s) => s.acceptAiSuggestion);
  const rejectAiSuggestion = useAppStore((s) => s.rejectAiSuggestion);

  useEffect(() => {
    // 알림(출발 알림/긴급 알림) 본문을 탭해서 앱을 열었을 때 체크리스트로 스크롤한다.
    // checklistYRef는 체크리스트 카드의 onLayout에서 채워지는데, 콜드스타트 직후에는
    // 아직 레이아웃 측정 전일 수 있어서 한 프레임 미뤄서 실행한다.
    if (!scrollToChecklistRequested) return;

    const frame = requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: checklistYRef.current, animated: true });
    });
    clearScrollToChecklistRequest();

    return () => cancelAnimationFrame(frame);
  }, [scrollToChecklistRequested, clearScrollToChecklistRequest]);

  // 메모 리마인더를 눌러 들어온 경우 — 메모 창을 그 메모로 연다
  const memoRequested = useAppStore((s) => s.memoRequested);
  const clearMemoRequest = useAppStore((s) => s.clearMemoRequest);
  const [memoFocusId, setMemoFocusId] = useState<string | null>(null);
  useEffect(() => {
    if (!memoRequested) return;
    setMemoFocusId(memoRequested);
    setMemoVisible(true);
    clearMemoRequest();
  }, [memoRequested, clearMemoRequest]);

  // 자기 전 정리 알림을 눌러 들어온 경우 — 다음 외출 준비 화면을 연다
  useEffect(() => {
    if (!tomorrowPreviewRequested) return;
    setTomorrowVisible(true);
    clearTomorrowPreviewRequest();
  }, [tomorrowPreviewRequested, clearTomorrowPreviewRequest]);

  const handlePurposeSelect = (id: PurposeId | null) => {
    setPurpose(id);
    buildChecklist();
    scrollRef.current?.scrollTo({ y: checklistYRef.current, animated: true });
  };

  // 일정 기반 제안 — 캐시만 읽는다. 일정 제목은 화면 상태(todayEvents)에만 있고 저장되지 않는다.
  const aiSuggestions = useMemo(
    () =>
      aiEnabled
        ? buildSuggestions(
            untaggedEvents(todayEvents, taggedPurposes(useAppStore.getState())),
            userSettings.customKeywords,
            aiHintCache,
            checklist.map((item) => item.label)
          )
        : [],
    [aiEnabled, todayEvents, userSettings.customKeywords, aiHintCache, checklist]
  );

  const handleAcceptSuggestion = (suggestion: AiSuggestion) => {
    acceptAiSuggestion(suggestion);
    if (!suggestion.purposeId) return;

    // 방금 추가된 키워드로 목적 자동감지를 다시 돌린다. 사용자가 목적을 직접 고른
    // 상태면 덮어쓰지 않는다 — 자동감지가 수동 선택을 이기면 안 된다.
    showToast(`다음부터 '${suggestion.title}' 일정은 자동으로 인식해요.`);
    if (purposeId !== null && !autoDetected) return;
    const keywords = useAppStore.getState().userSettings.customKeywords;
    const refTime = referenceTimeOn(new Date(), scheduleOf(useAppStore.getState()));
    const tagged = taggedPurposes(useAppStore.getState());
    const detectedId = detectPurposeFromEvents(todayEvents, refTime, keywords, tagged);
    const matchedEvent = detectedId
      ? findMatchingEvent(detectedId, todayEvents, refTime, keywords, tagged)
      : null;
    setAutoDetected(detectedId, matchedEvent);
  };

  // 다음 출발 알림 시각 — 쉬는 날이 이어지면 다음 외출 날 것.
  const upcomingAlert = nextAlert(JSON.parse(scheduleJson), now);
  const alertTime = upcomingAlert ? formatHm(upcomingAlert.alertAt) : '외출 일정 없음';
  const todayLabel = now.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  // 날짜만으로는 쓸 데가 없다 — 오늘이 어떤 날인지 한 줄로 (B4)
  const todayLine = describeToday(now, JSON.parse(scheduleJson), purposeId ? PURPOSES[purposeId].shortLabel : null);

  // 현재 시각으로 다시 고른다 — 이미 시작한 일정은 길찾기 대상에서 빠진다.
  const nextPlaceEvent = pickNextPlaceEvent(todayEvents, parseEventTime(now.toISOString()));

  // 걸어서 몇 분·언제 나가면 되나 (내 걸음 속도, utils/walkSpeed.ts) — 걸어갈 거리일 때만
  const transitRoute = useAppStore((s) => s.transitRoute);
  const [placeWalk, setPlaceWalk] = useState<{ key: string; walk: PlaceWalk } | null>(null);
  const placeKey = nextPlaceEvent?.location ? `${nextPlaceEvent.time}|${nextPlaceEvent.location}` : null;
  // 이동했을 수 있으니 10분마다 지금 위치로 다시 계산한다 (좌표 변환은 기억해 둔 것을 쓴다)
  const walkBucket = Math.floor(now.getTime() / (10 * 60 * 1000));
  useEffect(() => {
    if (!placeKey || !nextPlaceEvent?.location) return;
    let cancelled = false;
    estimatePlaceWalk(nextPlaceEvent.location, nextPlaceEvent.time, transitRoute)
      .then((walk) => {
        if (!cancelled) setPlaceWalk(walk ? { key: placeKey, walk } : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // nextPlaceEvent는 렌더마다 새 객체라 키로만 다시 계산한다
  }, [placeKey, transitRoute, walkBucket]);
  const walk = placeWalk && placeWalk.key === placeKey ? placeWalk.walk : null;
  const nowHm = parseEventTime(now.toISOString());
  const walkLine = walk
    ? `걸어서 약 ${walk.minutes}분 · ${walk.leaveAt && walk.leaveAt > nowHm ? `${walk.leaveAt}엔 나가요` : '지금 나서야 해요'}`
    : null;

  const handleOpenDirections = async () => {
    if (!nextPlaceEvent?.location) return;
    const opened = await DirectionsService.openPlace(userSettings.mapApp, nextPlaceEvent.location);
    if (!opened) showToast('지도를 열 수 없어요.', null, 'error');
  };

  return (
    <View style={styles.screen}>
      {/* 상태바·노치 높이는 기기마다 달라서 고정값 대신 안전 영역을 쓴다 */}
      <View style={[styles.header, { paddingTop: insets.top + Space.md }]}>
        <View style={styles.headerBrand}>
          <Mascot mood="logo" size={40} />
          <View style={styles.headerText}>
            <Text style={styles.headerTitle} accessibilityRole="header">아맞다</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>{todayLabel} · {todayLine}</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
        <Pressable
          style={styles.settingsButton}
          onPress={() => setAddEvent({ date: null })}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="일정 추가"
        >
          <CalendarPlus size={22} color={Role.textSub} />
        </Pressable>
        <Pressable
          style={styles.settingsButton}
          onPress={() => navigation.navigate('Settings')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="설정 열기"
        >
          <Settings size={22} color={Role.textSub} />
        </Pressable>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        // 아래에 고정된 [떠나기] 뒤로 마지막 내용이 가려지지 않게 그 높이만큼 비운다.
        contentContainerStyle={[styles.scrollContent, { paddingBottom: leaveBarHeight + Space.xxl }]}
        // 키보드가 떠 있을 때도 첫 탭이 바로 먹게 — 없으면 "매일 루틴으로 추가"나 체크박스를
        // 누른 첫 탭이 키보드만 내리고 사라진다.
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Role.action} />}
      >
        <StatusRow now={now} />

        <HolidayQuestion now={now} onAddEvent={(date) => setAddEvent({ date })} />

        <WeatherBlock onRetry={refresh} usingFallbackLocation={usingFallbackLocation} />

        <TransitCard style={styles.sectionSpacing} />

        {nextPlaceEvent ? (
          <View style={[styles.lightRow, styles.sectionSpacing]}>
            <MapPin size={18} color={Role.textMuted} />
            <View style={styles.lightRowText}>
              <Text style={styles.lightRowTitle} numberOfLines={1}>
                {nextPlaceEvent.time} · {nextPlaceEvent.title}
              </Text>
              {walkLine ? (
                <Text
                  style={styles.lightRowWalk}
                  numberOfLines={1}
                  accessibilityLabel={`${walkLine}${walk?.personal ? ', 내 걸음 기준' : ', 보통 걸음 기준'}`}
                >
                  {walkLine}
                </Text>
              ) : null}
              <Text style={styles.lightRowSub} numberOfLines={1}>
                {nextPlaceEvent.location}
              </Text>
            </View>
            <Button
              label="길찾기"
              variant="soft"
              size="sm"
              pill
              onPress={handleOpenDirections}
              accessibilityLabel={`${nextPlaceEvent.title} 길찾기`}
            />
          </View>
        ) : null}

        <View style={styles.sectionSpacing}>
          <PurposeSelector
            purposeId={purposeId}
            onSelect={handlePurposeSelect}
            autoDetected={autoDetected}
            autoDetectedEvent={autoDetectedEvent}
          />
        </View>

        <ChecklistCard
          onLayout={(e) => {
            checklistYRef.current = e.nativeEvent.layout.y;
          }}
        />

        {/* 여행 짐 — 끝나지 않은 여행마다 한 줄 + 만들기 링크 (일상 체크리스트와 따로) */}
        {shownTrips.map((trip) => {
          const today = toDateString(now);
          const packed = trip.items.filter((i) => i.checked).length;
          return (
            <Pressable
              key={trip.id}
              style={[styles.lightRow, styles.sectionSpacing]}
              onPress={() => setTripSheet({ tripId: trip.id })}
              accessibilityRole="button"
              accessibilityLabel={`${trip.name} 짐, ${tripWhen(trip, today)}, ${trip.items.length}개 중 ${packed}개 챙김`}
            >
              <Luggage size={18} color={Role.textMuted} />
              <View style={styles.lightRowText}>
                <Text style={styles.lightRowTitle} numberOfLines={1}>{trip.name} 짐</Text>
                <Text style={styles.lightRowSub} numberOfLines={1}>
                  {tripWhen(trip, today)} · {trip.items.length}개 중 {packed}개 챙김
                </Text>
              </View>
              <ChevronRight size={18} color={Role.actionText} />
            </Pressable>
          );
        })}
        <Button
          label="여행 짐 싸기"
          variant="text"
          size="sm"
          icon={<Luggage size={14} color={Role.actionText} />}
          // 무료 한도면 결제 화면 — 이미 있는 여행은 위 줄에서 그대로 열고 고친다
          onPress={() => {
            if (canUseFeature(useAppStore.getState(), 'trips.create')) setTripSheet({ tripId: null });
            else useAppStore.getState().openPaywall('trips.create');
          }}
          style={styles.tripLink}
        />

        {aiSuggestions.length > 0 ? (
          <View style={styles.sectionSpacing}>
            <AiSuggestionCard
              suggestions={aiSuggestions}
              onAccept={handleAcceptSuggestion}
              onReject={(s) => rejectAiSuggestion(s.key)}
            />
          </View>
        ) : null}

        <Pressable
          style={({ pressed }) => [styles.lightRow, styles.sectionSpacing, pressed && styles.pressed]}
          onPress={() => setTomorrowVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="다음 외출 준비 미리보기"
          accessibilityHint="그날 일정과 예보로 뜰 것을 보고, 그날만 챙길 것을 더해요"
        >
          <Moon size={18} color={Role.actionText} />
          <View style={styles.lightRowText}>
            <Text style={styles.lightRowTitle}>다음 외출 준비 미리보기</Text>
            <Text style={styles.lightRowSub}>그날 일정·예보로 뜰 것을 보고, 그날만 챙길 것을 더해요</Text>
          </View>
          <ChevronRight size={18} color={Role.actionText} />
        </Pressable>

        {/* 안내는 누르는 게 아니라서 면 없이 글로만 둔다. */}
        <View style={styles.notificationPreview}>
          <Text style={styles.notificationTitle}>이렇게 알려드려요</Text>
          {userSettings.alertPreference !== 'minimal' ? (
            <View style={styles.notificationRow}>
              <Text style={styles.notificationStep}>출발 30분 전 · {alertTime}</Text>
              <Text style={styles.notificationText}>잠금화면에 체크리스트가 떠요. 나갈 땐 [떠나기]를 눌러 마지막 확인.</Text>
            </View>
          ) : null}
          <View style={styles.notificationRow}>
            <Text style={styles.notificationStep}>현관 이탈 감지</Text>
            <Text style={styles.notificationText}>안 챙긴 채 나가면 바로 알려요.</Text>
          </View>
          <View style={styles.notificationRow}>
            <Text style={styles.notificationStep}>자기 전 정리 · {userSettings.nightlyCheckTime}</Text>
            <Text style={styles.notificationText}>오늘 착장 피드백을 남기고 다음 외출 준비를 봐요.</Text>
          </View>
        </View>
      </ScrollView>

      {/* 글자를 치는 동안에는 키보드 위로 올라와 입력창을 가리므로 숨긴다. */}
      {!keyboardVisible ? <LeaveBar onHeight={setLeaveBarHeight} onMemo={() => setMemoVisible(true)} /> : null}

      <TomorrowPreviewModal visible={tomorrowVisible} onClose={() => setTomorrowVisible(false)} />
      <MemoModal visible={memoVisible} focusId={memoFocusId} onClose={() => { setMemoVisible(false); setMemoFocusId(null); }} />
      <AddEventSheet
        visible={addEvent !== null}
        initialDate={addEvent?.date ?? null}
        onClose={() => setAddEvent(null)}
        // 오늘 일정이면 일정을 다시 읽어 목적·연동 뱃지를 맞춘다.
        onSaved={(date) => { if (date === toDateString(new Date())) refresh(); }}
      />

      <TripSheet
        visible={tripSheet !== null}
        tripId={tripSheet?.tripId ?? null}
        onClose={() => setTripSheet(null)}
        onCreated={(id) => setTripSheet({ tripId: id })}
      />

      {/* 설정 화면이 위에 떠 있을 땐 그쪽이 토스트를 보여 준다. */}
      {toast && focused ? (
        <Toast
          message={toast}
          action={toastAction}
          tone={toastTone}
          onDone={clearToast}
          bottomOffset={keyboardVisible ? Space.lg : leaveBarHeight + Space.md}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ Role }) => ({
  screen: {
    flex: 1,
    backgroundColor: Role.bg,
  },
  pressed: {
    opacity: 0.8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.xl,
    paddingBottom: Space.md,
    backgroundColor: Role.bg,
  },
  headerBrand: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Role.text,
  },
  headerSubtitle: {
    fontSize: FontSize.label,
    color: Role.textMuted,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  settingsButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Space.xl,
  },
  sectionSpacing: {
    marginTop: Space.lg,
  },

  // 가벼운 줄 — 길찾기, 다음 외출 미리보기
  lightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: 56,
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.lg,
    backgroundColor: Role.surfaceSoft,
  },
  lightRowText: {
    flex: 1,
  },
  tripLink: {
    alignSelf: 'flex-start',
    marginTop: Space.sm,
  },
  lightRowTitle: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Role.text,
  },
  lightRowWalk: {
    marginTop: 2,
    fontSize: FontSize.label,
    fontWeight: '600',
    color: Role.actionText,
  },
  lightRowSub: {
    marginTop: 2,
    fontSize: FontSize.caption,
    lineHeight: 17,
    color: Role.textMuted,
  },

  // 알림 안내
  notificationPreview: {
    marginTop: Space.xxl,
    paddingHorizontal: Space.xs,
  },
  notificationTitle: {
    fontSize: FontSize.label,
    fontWeight: '700',
    color: Role.textStrong,
    marginBottom: Space.sm,
  },
  notificationRow: {
    marginBottom: Space.sm,
  },
  notificationStep: {
    fontSize: FontSize.caption,
    fontWeight: '700',
    color: Role.textSub,
  },
  notificationText: {
    marginTop: 2,
    fontSize: FontSize.label,
    lineHeight: 18,
    color: Role.textMuted,
  },
}));
