// 아맞다 — 메모 리마인더 예약 (정한 시각에 한 번)
//
// 메모 목록에서 앞으로 울릴 것만 골라 예약을 맞춘다 — App.tsx가 메모가 바뀔 때마다 부른다(알람과 같은 방식).
// 앱이 꺼져 있어도 울리게 AlarmManager 트리거(allowWhileIdle)로 건다. 알림을 누르면 앱이 열리고
// 메모 창이 그 메모로 열린다(store.memoRequested).
// 문구는 메모의 서식 기호를 뺀 글자 — 첫 줄이 제목, 나머지 몇 줄이 본문.

import notifee, { AndroidImportance, AndroidStyle, AndroidVisibility, TriggerType, type TimestampTrigger } from '@notifee/react-native';
import { markdownToPlain } from '@/utils/markdown';
import { MEMO_REMINDER_PREFIX, memoReminderId } from '@/utils/memoReminder';
import { alarmManagerOption } from './exactAlarm';
import type { Memo } from '@/store';

const CHANNEL_MEMO = 'ahmatda-memo';
const BODY_MAX_LINES = 4;
const TITLE_MAX = 40;

// 예약한 내용 — 같으면 다시 걸지 않는다 (메모 목록은 체크박스 하나만 눌러도 바뀐다)
const signatures = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();

function content(memo: Memo): { title: string; body: string } {
  const lines = markdownToPlain(memo.text).split('\n').map((l) => l.trim()).filter(Boolean);
  const first = lines[0] ?? '메모';
  const title = [...first].length > TITLE_MAX ? `${[...first].slice(0, TITLE_MAX - 1).join('')}…` : first;
  const rest = lines.slice(1, 1 + BODY_MAX_LINES);
  const more = lines.length > 1 + BODY_MAX_LINES ? '\n…' : '';
  return { title, body: rest.length ? rest.join('\n') + more : '메모를 확인하세요' };
}

async function sync(memos: Memo[]): Promise<void> {
  const now = Date.now();
  const due = memos.filter((m) => m.remindAt && m.remindAt > now);
  const wanted = new Set(due.map((m) => memoReminderId(m.id)));

  const existing = await notifee.getTriggerNotificationIds();
  await Promise.all(existing
    .filter((id) => id.startsWith(MEMO_REMINDER_PREFIX) && !wanted.has(id))
    .map((id) => { signatures.delete(id); return notifee.cancelTriggerNotification(id); }));

  // 정확한 알람 권한이 없으면 alarmManager를 빼야 예약이 된다 (몇 분 늦을 수 있음 — exactAlarm.ts)
  const alarmManager = await alarmManagerOption({ allowWhileIdle: true });
  for (const memo of due) {
    const id = memoReminderId(memo.id);
    const { title, body } = content(memo);
    const signature = JSON.stringify([memo.remindAt, title, body, !!alarmManager]);
    if (signatures.get(id) === signature && existing.includes(id)) continue;

    const trigger: TimestampTrigger = {
      type: TriggerType.TIMESTAMP,
      timestamp: memo.remindAt!,
      alarmManager,
    };
    await notifee.createTriggerNotification({
      id,
      title,
      body,
      data: { memoId: memo.id },
      android: {
        channelId: CHANNEL_MEMO,
        pressAction: { id: 'open-memo', launchActivity: 'default' },
        style: { type: AndroidStyle.BIGTEXT, text: body },
      },
      ios: { sound: 'default' },
    }, trigger);
    signatures.set(id, signature);
  }
}

export const MemoReminderService = {
  async setupChannel(): Promise<void> {
    await notifee.createChannel({
      id: CHANNEL_MEMO,
      name: '메모 리마인더',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PRIVATE, // 잠금화면에선 내용을 가린다 — 메모는 개인적인 글일 수 있다
      sound: 'default',
      vibration: true,
    });
  },

  sync(memos: Memo[]): Promise<void> {
    const run = () => sync(memos).catch(() => {});
    queue = queue.then(run, run);
    return queue as Promise<void>;
  },
};
