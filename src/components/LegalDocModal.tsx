import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { FontSize, Space, makeStyles, useTheme } from '../constants/theme';
import { MarkdownView } from './MarkdownView';
import { LOCATION_TERMS, PRIVACY_POLICY, TERMS_OF_SERVICE } from '../legal/texts.generated';

export type LegalDocId = 'terms' | 'location' | 'privacy';

export const LEGAL_DOCS: Record<LegalDocId, { title: string; text: string }> = {
  terms: { title: '이용약관', text: TERMS_OF_SERVICE },
  location: { title: '위치기반서비스 이용약관', text: LOCATION_TERMS },
  privacy: { title: '개인정보처리방침', text: PRIVACY_POLICY },
};

// 약관 전문 보기 — 동의 화면과 설정 > 고급 > 약관 및 정책에서 연다. 원본은 legal/*.md (npm run legal).
export function LegalDocModal({ doc, onClose }: { doc: LegalDocId | null; onClose: () => void }) {
  const styles = useStyles();
  const { Role } = useTheme();
  const insets = useSafeAreaInsets();
  const shown = doc ? LEGAL_DOCS[doc] : null;
  return (
    <Modal visible={doc !== null} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">{shown?.title}</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="닫기">
            <X size={22} color={Role.textMuted} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xxl }]}>
          {shown ? <MarkdownView text={shown.text} /> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ Role }) => ({
  screen: {
    flex: 1,
    backgroundColor: Role.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.xl,
    paddingVertical: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: Role.border,
  },
  title: {
    flex: 1,
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Role.text,
  },
  content: {
    paddingHorizontal: Space.xl,
    paddingTop: Space.lg,
  },
}));
