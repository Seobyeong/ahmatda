import { checkboxProgress, markdownToPlain, parseInline, parseMarkdown, toggleCheckbox, toggleLinePrefix, wrapSelection } from './markdown';

describe('parseMarkdown', () => {
  it('제목·목록·체크박스·인용·구분선', () => {
    const blocks = parseMarkdown('# 장보기\n- 우유\n- [ ] 계란\n- [x] 빵\n1. 첫째\n> 메모\n---\n그냥 글');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'bullet', 'check', 'check', 'ordered', 'quote', 'rule', 'paragraph']);
    expect(blocks[2]).toMatchObject({ kind: 'check', checked: false, line: 2 });
    expect(blocks[3]).toMatchObject({ kind: 'check', checked: true, line: 3 });
  });

  it('들여쓴 목록의 깊이', () => {
    expect(parseMarkdown('- 위\n  - 아래')[1]).toMatchObject({ kind: 'bullet', indent: 1 });
  });

  it('코드 블록은 안을 해석하지 않는다', () => {
    const blocks = parseMarkdown('```\n# 제목 아님\n- 목록 아님\n```\n끝');
    expect(blocks[0]).toEqual({ kind: 'code', text: '# 제목 아님\n- 목록 아님' });
    expect(blocks[1].kind).toBe('paragraph');
  });

  it('#이 붙어 있으면(공백 없음) 제목이 아니다 — 해시태그', () => {
    expect(parseMarkdown('#할일')[0].kind).toBe('paragraph');
  });

  it('앞뒤 빈 줄은 뺀다', () => {
    expect(parseMarkdown('\n\n글\n\n').map((b) => b.kind)).toEqual(['paragraph']);
  });
});

describe('parseInline', () => {
  it('굵게·기울임·취소선·코드·링크', () => {
    expect(parseInline('**굵게** *기울임* ~~취소~~ `코드` [링크](https://a.com)')).toEqual([
      { kind: 'bold', children: [{ kind: 'text', text: '굵게' }] },
      { kind: 'text', text: ' ' },
      { kind: 'italic', children: [{ kind: 'text', text: '기울임' }] },
      { kind: 'text', text: ' ' },
      { kind: 'strike', children: [{ kind: 'text', text: '취소' }] },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: '코드' },
      { kind: 'text', text: ' ' },
      { kind: 'link', children: [{ kind: 'text', text: '링크' }], url: 'https://a.com' },
    ]);
  });

  it('짝이 없으면 글자 그대로', () => {
    expect(parseInline('3 * 4 = 12, **열림')).toEqual([{ kind: 'text', text: '3 * 4 = 12, **열림' }]);
  });

  it('단어 안의 _는 기울임이 아니다 (주소·파일 이름)', () => {
    expect(parseInline('https://site.com/my_file_name.pdf')).toEqual([{ kind: 'text', text: 'https://site.com/my_file_name.pdf' }]);
    expect(parseInline('_강조_ 끝')[0].kind).toBe('italic');
  });

  it('http(s)가 아닌 링크는 링크로 만들지 않는다', () => {
    expect(parseInline('[x](javascript:alert(1))')[0].kind).toBe('text');
  });
});

describe('toggleCheckbox', () => {
  it('그 줄만 바꾼다', () => {
    const src = '- [ ] 계란\n- [x] 빵';
    expect(toggleCheckbox(src, 0)).toBe('- [x] 계란\n- [x] 빵');
    expect(toggleCheckbox(src, 1)).toBe('- [ ] 계란\n- [ ] 빵');
  });
  it('체크박스가 아닌 줄이면 그대로', () => {
    expect(toggleCheckbox('그냥 글', 0)).toBe('그냥 글');
    expect(toggleCheckbox('글', 5)).toBe('글');
  });
});

describe('markdownToPlain / checkboxProgress', () => {
  it('서식 기호를 뺀다', () => {
    expect(markdownToPlain('# **장보기**\n- [x] 빵\n- 우유')).toBe('장보기\n☑ 빵\n• 우유');
  });
  it('체크 진행', () => {
    expect(checkboxProgress('- [x] a\n- [ ] b\n- [X] c')).toEqual({ done: 2, total: 3 });
  });
});

describe('입력 도우미', () => {
  it('커서 줄 앞에 붙이고, 다시 누르면 뗀다', () => {
    const r = toggleLinePrefix('우유\n계란', { start: 5, end: 5 }, '- [ ] ');
    expect(r.text).toBe('우유\n- [ ] 계란');
    expect(r.selection).toEqual({ start: 11, end: 11 });
    expect(toggleLinePrefix(r.text, r.selection, '- [ ] ').text).toBe('우유\n계란');
  });
  it('다른 목록 표시는 바꿔 단다', () => {
    expect(toggleLinePrefix('- 우유', { start: 4, end: 4 }, '- [ ] ').text).toBe('- [ ] 우유');
  });
  it('맨 앞이 빈 줄이고 커서가 처음이면 첫 줄에', () => {
    expect(toggleLinePrefix('\n우유', { start: 0, end: 0 }, '- [ ] ').text).toBe('- [ ] \n우유');
  });
  it('빈 입력칸에서도', () => {
    expect(toggleLinePrefix('', { start: 0, end: 0 }, '# ')).toEqual({ text: '# ', selection: { start: 2, end: 2 } });
  });
  it('고른 글자를 감싼다', () => {
    expect(wrapSelection('아주 중요', { start: 3, end: 5 }, '**')).toEqual({ text: '아주 **중요**', selection: { start: 5, end: 7 } });
    expect(wrapSelection('', { start: 0, end: 0 }, '**')).toEqual({ text: '****', selection: { start: 2, end: 2 } });
  });
});
