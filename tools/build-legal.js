// legal/*.md → src/legal/texts.generated.ts (앱 안에서 보여 줄 약관 글)
//
// 원본은 legal/ 아래 문서다(로컬 전용 — .gitignore). 고치면 `npm run legal`로 다시 만들고, 생성된 파일만 커밋한다.
// 테스트가 둘이 같은지 확인한다 (원본이 없는 체크아웃에서는 건너뛴다).
// 앱의 마크다운 보기(utils/markdown.ts)는 표를 못 그려서 표는 목록으로 바꾸고, 내부 메모(<!-- -->)는 뺀다.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DOCS = [
  ['TERMS_OF_SERVICE', 'legal/terms-of-service.ko.md'],
  ['LOCATION_TERMS', 'legal/location-terms.ko.md'],
  ['PRIVACY_POLICY', 'legal/privacy-policy.ko.md'],
];
const OUT = 'src/legal/texts.generated.ts';

function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

// 표 → "- **첫 칸**" + 나머지 칸을 "머리: 값" 줄로
function tablesToLists(md) {
  const lines = md.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const isTable = lines[i].trim().startsWith('|') && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '');
    if (!isTable) {
      out.push(lines[i]);
      continue;
    }
    const head = cells(lines[i]);
    i += 2;
    for (; i < lines.length && lines[i].trim().startsWith('|'); i++) {
      const row = cells(lines[i]);
      out.push(`- **${row[0]}**`);
      for (let c = 1; c < row.length; c++) {
        if (row[c]) out.push(`  - ${head[c]}: ${row[c]}`);
      }
    }
    i--;
  }
  return out.join('\n');
}

function toAppText(md) {
  const noComments = md.replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->\n*/g, '');
  return tablesToLists(noComments).trim() + '\n';
}

function render() {
  const parts = DOCS.map(([name, file]) => {
    const text = toAppText(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    return `export const ${name} = ${JSON.stringify(text)};\n`;
  });
  return `// 자동 생성 — 직접 고치지 말 것. 원본: legal/*.md, 만드는 법: npm run legal (tools/build-legal.js)\n\n${parts.join('\n')}`;
}

if (require.main === module) {
  fs.mkdirSync(path.join(ROOT, path.dirname(OUT)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, OUT), render());
  console.log(`wrote ${OUT}`);
}

const hasSources = () => DOCS.every(([, file]) => fs.existsSync(path.join(ROOT, file)));

module.exports = { render, toAppText, hasSources, OUT };
