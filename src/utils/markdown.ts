// 아맞다 — 메모용 작은 마크다운 해석 (순수 함수)
//
// 메모에 쓰는 정도만 다룬다: 제목(#~###), 목록(- * 1.), 체크박스(- [ ] / - [x]), 인용(>), 구분선(---),
// 코드 블록(```), 줄 안의 **굵게** *기울임* ~~취소선~~ `코드` [글자](주소).
// 라이브러리를 들이지 않은 이유: 메모 화면에 필요한 건 이게 전부이고, 체크박스를 눌러 원문을
// 고쳐야 해서(toggleCheckbox) 줄 번호를 우리가 쥐고 있어야 한다.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; children: Inline[] }
  | { kind: 'italic'; children: Inline[] }
  | { kind: 'strike'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; children: Inline[]; url: string };

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; inline: Inline[] }
  | { kind: 'check'; checked: boolean; inline: Inline[]; line: number; indent: number }
  | { kind: 'bullet'; inline: Inline[]; indent: number }
  | { kind: 'ordered'; n: string; inline: Inline[]; indent: number }
  | { kind: 'quote'; inline: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'rule' }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'blank' };

const CHECK_RE = /^(\s*)[-*+]\s+\[([ xX])\]\s?(.*)$/;
const BULLET_RE = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED_RE = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;
const HEADING_RE = /^(#{1,3})\s+(.*)$/;

function indentLevel(spaces: string): number {
  return Math.min(3, Math.floor(spaces.replace(/\t/g, '  ').length / 2));
}

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      blocks.push({ kind: 'code', text: body.join('\n') });
      continue; // 닫는 ```는 건너뜀 (없으면 끝까지 코드)
    }
    if (line.trim() === '') { blocks.push({ kind: 'blank' }); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { blocks.push({ kind: 'rule' }); continue; }

    let m = line.match(HEADING_RE);
    if (m) { blocks.push({ kind: 'heading', level: m[1].length as 1 | 2 | 3, inline: parseInline(m[2]) }); continue; }
    m = line.match(CHECK_RE);
    if (m) {
      blocks.push({ kind: 'check', checked: m[2] !== ' ', inline: parseInline(m[3]), line: i, indent: indentLevel(m[1]) });
      continue;
    }
    m = line.match(BULLET_RE);
    if (m) { blocks.push({ kind: 'bullet', inline: parseInline(m[2]), indent: indentLevel(m[1]) }); continue; }
    m = line.match(ORDERED_RE);
    if (m) { blocks.push({ kind: 'ordered', n: m[2], inline: parseInline(m[3]), indent: indentLevel(m[1]) }); continue; }
    m = line.match(/^\s*>\s?(.*)$/);
    if (m) { blocks.push({ kind: 'quote', inline: parseInline(m[1]) }); continue; }

    blocks.push({ kind: 'paragraph', inline: parseInline(line) });
  }
  // 앞뒤 빈 줄은 보여줄 필요가 없다
  while (blocks[0]?.kind === 'blank') blocks.shift();
  while (blocks[blocks.length - 1]?.kind === 'blank') blocks.pop();
  return blocks;
}

// 줄 안 서식. 닫는 짝이 없으면 글자 그대로 둔다.
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ kind: 'text', text: buf }); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    if (rest[0] === '\\' && rest.length > 1) { buf += rest[1]; i += 2; continue; }
    if (rest[0] === '`') {
      const end = src.indexOf('`', i + 1);
      if (end > i + 1) { flush(); out.push({ kind: 'code', text: src.slice(i + 1, end) }); i = end + 1; continue; }
    }
    const pair = (['**', '__', '~~'] as const).find((p) => rest.startsWith(p));
    if (pair) {
      const end = src.indexOf(pair, i + 2);
      if (end > i + 2) {
        flush();
        const children = parseInline(src.slice(i + 2, end));
        out.push(pair === '~~' ? { kind: 'strike', children } : { kind: 'bold', children });
        i = end + 2;
        continue;
      }
    }
    if ((rest[0] === '*' || rest[0] === '_') && rest[1] !== rest[0] && rest[1] !== ' ' && rest.length > 2) {
      const end = src.indexOf(rest[0], i + 1);
      // _는 단어 안(file_name, 주소)이면 기울임이 아니다 — 앞뒤가 글자·숫자면 그대로 둔다 (CommonMark와 같은 규칙)
      const wordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
      const inWord = rest[0] === '_' && (wordChar(src[i - 1]) || wordChar(src[end + 1]));
      if (end > i + 1 && src[end - 1] !== ' ' && !inWord) {
        flush();
        out.push({ kind: 'italic', children: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (rest[0] === '[') {
      const m = rest.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/);
      if (m) { flush(); out.push({ kind: 'link', children: parseInline(m[1]), url: m[2] }); i += m[0].length; continue; }
    }
    buf += rest[0];
    i++;
  }
  flush();
  return out;
}

// 체크박스 하나를 눌렀을 때 — 원문의 그 줄만 [ ] ↔ [x]
export function toggleCheckbox(text: string, line: number): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const target = lines[line];
  if (target === undefined) return text;
  const m = target.match(/^(\s*[-*+]\s+\[)([ xX])(\].*)$/);
  if (!m) return text;
  lines[line] = `${m[1]}${m[2] === ' ' ? 'x' : ' '}${m[3]}`;
  return lines.join('\n');
}

// 서식 기호를 뺀 글자 — 알림 제목, 목록 미리보기, 접근성 읽기용
export function plainText(inline: Inline[]): string {
  return inline.map((n) => ('text' in n ? n.text : plainText(n.children))).join('');
}

export function markdownToPlain(text: string): string {
  return parseMarkdown(text).flatMap((b) => {
    switch (b.kind) {
      case 'blank': case 'rule': return [];
      case 'code': return [b.text];
      case 'check': return [`${b.checked ? '☑' : '☐'} ${plainText(b.inline)}`];
      case 'bullet': return [`• ${plainText(b.inline)}`];
      case 'ordered': return [`${b.n}. ${plainText(b.inline)}`];
      default: return [plainText(b.inline)];
    }
  }).join('\n');
}

// 체크박스 몇 개 중 몇 개 했는지 — 목록에서 "2/5"로 보여준다
export function checkboxProgress(text: string): { done: number; total: number } {
  const checks = parseMarkdown(text).filter((b): b is Extract<Block, { kind: 'check' }> => b.kind === 'check');
  return { done: checks.filter((c) => c.checked).length, total: checks.length };
}

// ── 입력 도우미 (메모 입력칸 위 버튼) ──

export interface Selection { start: number; end: number }

// 커서가 있는 줄 맨 앞에 붙인다. 이미 같은 표시가 있으면 뗀다(한 번 더 누르면 해제).
// 다른 목록 표시가 있으면 바꿔 단다 (목록 → 할 일).
export function toggleLinePrefix(text: string, sel: Selection, prefix: string): { text: string; selection: Selection } {
  // 맨 앞이면 첫 줄 — lastIndexOf(…, 0)은 0번 글자가 줄바꿈이면 그걸 찾아 둘째 줄로 가버린다
  const lineStart = sel.start === 0 ? 0 : text.lastIndexOf('\n', sel.start - 1) + 1;
  const line = text.slice(lineStart);
  const existing = line.match(/^(- \[[ xX]\] |[-*+] |\d{1,3}[.)] |#{1,3} )/)?.[0] ?? '';
  const replacement = existing === prefix ? '' : prefix;
  const next = text.slice(0, lineStart) + replacement + text.slice(lineStart + existing.length);
  const shift = replacement.length - existing.length;
  const move = (p: number) => Math.max(lineStart, p + shift);
  return { text: next, selection: { start: move(sel.start), end: move(sel.end) } };
}

// 고른 글자를 감싼다 (**굵게**). 고른 게 없으면 표시 한 쌍을 넣고 커서를 그 사이에 둔다.
export function wrapSelection(text: string, sel: Selection, mark: string): { text: string; selection: Selection } {
  const inner = text.slice(sel.start, sel.end);
  const next = text.slice(0, sel.start) + mark + inner + mark + text.slice(sel.end);
  return { text: next, selection: { start: sel.start + mark.length, end: sel.end + mark.length } };
}
