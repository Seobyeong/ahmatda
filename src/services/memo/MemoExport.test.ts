jest.mock('expo-file-system', () => ({ File: jest.fn(), Paths: {} }));
jest.mock('expo-sharing', () => ({}));

import { exportFileName, memosToMarkdown } from './MemoExport';

const memo = (id: string, text: string, createdAt: number) => ({ id, text, createdAt });

describe('memosToMarkdown', () => {
  it('하나면 원문 그대로', () => {
    expect(memosToMarkdown([memo('a', '# 장보기\n- [ ] 우유', 0)])).toBe('# 장보기\n- [ ] 우유\n');
  });
  it('여럿이면 날짜 제목 + 구분선', () => {
    const t1 = new Date(2026, 11, 1, 9, 5).getTime();
    const t2 = new Date(2026, 11, 2, 18, 30).getTime();
    expect(memosToMarkdown([memo('a', '첫째', t1), memo('b', '둘째', t2)]))
      .toBe('## 2026-12-01 09:05\n\n첫째\n\n---\n\n## 2026-12-02 18:30\n\n둘째\n');
  });
});

describe('exportFileName', () => {
  it('영문 이름 + 시각', () => {
    const t = new Date(2026, 11, 1, 9, 5).getTime();
    expect(exportFileName([memo('a', 'x', t)])).toBe('ahmatda-memo-20261201-0905.md');
    expect(exportFileName([memo('a', 'x', t), memo('b', 'y', t)], t)).toBe('ahmatda-memos-20261201-0905.md');
  });
});
