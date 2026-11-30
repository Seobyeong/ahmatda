// 아맞다 — 메모를 .md 파일로 내보내기 (공유 시트 → Obsidian·드라이브·파일 앱 등)
//
// expo-file-system v57 새 API(File/Paths)로 캐시 폴더에 파일을 쓰고 expo-sharing으로 공유한다.
// 캐시 폴더라 시스템이 공간이 모자라면 지울 수 있다 — 공유가 끝나면 필요 없는 파일이다.
// 파일은 이 기기 안에서만 만들어지고, 어디로 보낼지는 사용자가 공유 시트에서 고른다.

import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Memo } from '@/store';

function stamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function dateLine(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 여러 메모를 한 파일로 — 메모마다 날짜 제목을 달고 구분선으로 나눈다. 원문은 손대지 않는다.
export function memosToMarkdown(memos: Memo[]): string {
  if (memos.length === 1) return `${memos[0].text}\n`;
  return memos
    .map((m) => `## ${dateLine(m.createdAt)}\n\n${m.text}\n`)
    .join('\n---\n\n');
}

// 파일 이름은 영문·숫자만 — 공유 받는 앱마다 한글 파일 이름을 다르게 다룬다
export function exportFileName(memos: Memo[], now = Date.now()): string {
  return memos.length === 1 ? `ahmatda-memo-${stamp(memos[0].createdAt)}.md` : `ahmatda-memos-${stamp(now)}.md`;
}

export type ExportResult = 'shared' | 'unavailable' | 'failed';

export const MemoExport = {
  async share(memos: Memo[]): Promise<ExportResult> {
    if (memos.length === 0) return 'failed';
    try {
      if (!(await Sharing.isAvailableAsync())) return 'unavailable';
      const file = new File(Paths.cache, exportFileName(memos));
      file.create({ overwrite: true });
      file.write(memosToMarkdown(memos));
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/markdown',
        UTI: 'net.daringfireball.markdown',
        dialogTitle: '메모 내보내기',
      });
      return 'shared';
    } catch {
      return 'failed';
    }
  },
};
