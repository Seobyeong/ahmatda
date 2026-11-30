import { toDateString } from './time';

// 캘린더에서 받은 일정이 정말 "그날" 일정인지 (2026-12-01).
//
// 캘린더 조회는 그날과 조금이라도 겹치는 일정을 다 돌려준다. 그래서 두 가지가 다음 날로 새어 들어왔다.
// 1. 하루 종일 일정 — 안드로이드는 UTC 자정으로 저장한다. 월요일 종일 일정이 한국 시간으로
//    월 09:00 ~ 화 09:00이 되어 화요일 조회에도 나왔다 (iOS는 기기 시간 자정이라 괜찮다).
// 2. 자정을 넘기는 일정 — 월 22:00~화 01:00이 화요일 "22:00 일정"처럼 보였다.
//    끝이 정확히 자정(월 23:00~24:00)인 일정도 조회 조건(END >= 시작)에 걸려 화요일에 나왔다.
//
// 규칙: 시간 있는 일정은 시작한 날의 일정이다. 종일 일정은 [시작 날짜, 끝 날짜) 사이의 날마다 일정이다.

export interface RawCalendarEvent {
  startDate: string; // ISO
  endDate?: string;  // ISO
  allDay?: boolean;
}

// 종일 일정의 날짜 — UTC 자정으로 저장된 것(안드로이드)은 UTC 날짜를, 아니면 기기 시간 날짜를 쓴다.
function allDayDate(iso: string): string {
  const d = new Date(iso);
  const utcMidnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
  if (!utcMidnight) return toDateString(d);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// day는 그날의 아무 시각 (보통 자정)
export function isEventOnDay(ev: RawCalendarEvent, day: Date): boolean {
  const target = toDateString(day);
  if (ev.allDay) {
    const start = allDayDate(ev.startDate);
    // 끝은 다음 날 자정(포함 안 함). 끝이 없거나 이상하면 시작 하루짜리로 본다.
    const end = ev.endDate ? allDayDate(ev.endDate) : start;
    return end > start ? target >= start && target < end : target === start;
  }
  return toDateString(new Date(ev.startDate)) === target;
}
