// 앱 안 약관 글(texts.generated.ts)이 legal/*.md와 같은지 — 원본만 고치고 다시 만들지 않으면 여기서 걸린다.
declare const __dirname: string;
const fs = require('fs');
const path = require('path');
const { render, toAppText, hasSources, OUT } = require('../../tools/build-legal');

describe('약관 글', () => {
  // legal/*.md는 로컬 전용이라 원본이 있는 곳에서만 비교한다
  (hasSources() ? it : it.skip)('생성된 파일이 원본과 같다 (npm run legal)', () => {
    const current = fs.readFileSync(path.join(__dirname, '../..', OUT), 'utf8').replace(/\r\n/g, '\n');
    expect(current).toBe(render());
  });

  it('표는 목록으로, 내부 메모는 빠진다', () => {
    const md = '<!-- 메모 -->\n# 제목\n\n| 항목 | 목적 |\n|---|---|\n| 위치 | 날씨 |\n';
    expect(toAppText(md)).toBe('# 제목\n\n- **위치**\n  - 목적: 날씨\n');
  });
});
