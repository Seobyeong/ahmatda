import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Radius, Space, makeStyles } from '../constants/theme';

// 저장된 데이터를 복원하는 동안 보여 주는 대시보드 모양의 실루엣.
// 빈 바탕 대신 곧 나올 화면의 자리(헤더·날씨 카드·목적 칩·체크리스트·떠나기)를 먼저 그린다.
// 글자와 숫자는 없고 회색 면만 있다 — 실제 값이 들어갈 자리를 미리 잡아 두는 용도.
export function LoadingSkeleton() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const opacity = usePulse();

  return (
    <View
      style={styles.screen}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="불러오는 중"
    >
      <Animated.View style={[styles.fill, { opacity }]} importantForAccessibility="no-hide-descendants">
        {/* 헤더 — 캐릭터, 앱 이름·오늘 한 줄, 오른쪽 버튼 두 개 */}
        <View style={[styles.header, { paddingTop: insets.top + Space.md }]}>
          <View style={styles.circle40} />
          <View style={styles.headerText}>
            <Bar width={72} height={18} />
            <Bar width="70%" height={12} style={styles.gapXs} />
          </View>
          <View style={styles.circle32} />
          <View style={styles.circle32} />
        </View>

        <View style={styles.body}>
          {/* 외출까지 남은 시간 */}
          <Bar width="55%" height={14} />

          {/* 날씨 카드 */}
          <View style={[styles.card, styles.gapLg]}>
            <View style={styles.row}>
              <View style={styles.circle44} />
              <View style={styles.flex}>
                <Bar width={96} height={28} />
                <Bar width="60%" height={12} style={styles.gapSm} />
              </View>
            </View>
            <Bar width="100%" height={40} style={styles.gapLg} />
          </View>

          {/* 목적 칩 */}
          <View style={[styles.row, styles.gapLg]}>
            <Bar width={72} height={32} radius={Radius.pill} />
            <Bar width={64} height={32} radius={Radius.pill} />
            <Bar width={80} height={32} radius={Radius.pill} />
            <Bar width={56} height={32} radius={Radius.pill} />
          </View>

          {/* 체크리스트 */}
          <View style={[styles.card, styles.gapLg]}>
            <Bar width={110} height={16} />
            {['62%', '48%', '70%', '40%'].map((w, i) => (
              <View key={i} style={[styles.row, styles.gapLg]}>
                <Bar width={22} height={22} radius={Radius.sm} />
                <Bar width={w as `${number}%`} height={14} />
              </View>
            ))}
          </View>
        </View>

        {/* 아래에 고정된 [떠나기] */}
        <View style={[styles.leaveBar, { paddingBottom: insets.bottom + Space.md }]}>
          <Bar width="100%" height={52} radius={Radius.md} />
        </View>
      </Animated.View>
    </View>
  );
}

function Bar({
  width,
  height,
  radius = Radius.sm,
  style,
}: {
  width: number | `${number}%`;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  return <View style={[styles.block, { width, height, borderRadius: radius }, style]} />;
}

// 천천히 옅어졌다 짙어지기를 반복한다. "동작 줄이기"를 켠 사람에게는 멈춰 둔다.
function usePulse(): Animated.Value {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled || reduce) return;
        loop = Animated.loop(
          Animated.sequence([
            Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
          ])
        );
        loop.start();
      });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [opacity]);

  return opacity;
}

// 회색 면은 border 색 — surfaceSoft는 밝은 화면에서 바탕과 거의 구분되지 않는다.
const useStyles = makeStyles(({ Role }) => ({
  screen: {
    flex: 1,
    backgroundColor: Role.bg,
  },
  fill: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.xl,
    paddingBottom: Space.md,
  },
  headerText: {
    flex: 1,
  },
  body: {
    paddingHorizontal: Space.xl,
    paddingTop: Space.sm,
  },
  card: {
    padding: Space.lg,
    borderRadius: Radius.xl,
    backgroundColor: Role.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
  },
  flex: {
    flex: 1,
  },
  block: {
    backgroundColor: Role.border,
  },
  circle32: {
    width: 32,
    height: 32,
    borderRadius: Radius.pill,
    backgroundColor: Role.border,
  },
  circle40: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    backgroundColor: Role.border,
  },
  circle44: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Role.border,
  },
  gapXs: {
    marginTop: Space.xs,
  },
  gapSm: {
    marginTop: Space.sm,
  },
  gapLg: {
    marginTop: Space.lg,
  },
  leaveBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Space.xl,
    paddingTop: Space.md,
  },
}));
