// 아맞다 — 버스 도착정보 + "지금 나가면 탄다" 판단 (docs/경로-기억-설계.md 10장)
//
// 순수 함수만 둔다(네트워크·저장 없음) — 테스트하고, 나중에 거울 같은 다른 표시 계층도 같은 판단을 쓰게.
//
// 응답 형식은 2026-11-30 실제 호출로 확인했다:
//   서울 getStationByUid(arsId): 정류장의 모든 노선 × 다음 2대. traTime1/2는 초(377 ↔ "6분후"),
//     arrmsg1/2는 "6분후[2번째 전]" "5분1초후[3번째 전]" "곧 도착" "출발대기" "운행종료".
//   경기 getBusArrivalListv2(stationId): predictTimeSec1/2(초), predictTime1/2(분), 차가 없으면 "".

export type TransitProvider = 'seoul' | 'gyeonggi';

// 등록한 정류장 — 도착 조회에 쓰는 id가 제공처마다 다르다.
//   서울: arsId(정류소 고유번호, 5자리)로 조회
//   경기: stationId(9자리)로 조회. 서울 근처 조회가 돌려주는 경기 정류장은 arsId가 "0"이다.
export interface TransitStop {
  provider: TransitProvider;
  stationId: string;
  arsId: string | null;
  name: string;
  lat: number;
  lon: number;
}

export interface TransitLine {
  id: string;   // 서울 busRouteId / 경기 routeId
  name: string; // "472", "3000"
}

// 기억한 버스 경로 — 지금은 집 → 정류장 하나. 이 정류장에서 고른 노선 중 아무거나 타면 된다.
export interface TransitRoute {
  stop: TransitStop;
  lines: TransitLine[];
  // 집 → 정류장 도보 시간(초). 등록 때 거리로 추정하고 사용자가 확인·수정한 값.
  walkEstimateSec: number;
  // 실제로 잰 도보 시간(초), 최근 것이 뒤. 자동 측정이 채운다 (WALK_SAMPLE_LIMIT개까지).
  walkSamplesSec: number[];
  // 마지막으로 잰 날 "YYYY-MM-DD" — 하루 한 번만 잰다. 기록과 같이 저장돼야 둘이 어긋나지 않는다.
  lastSampleDate?: string;
  updatedAt: number;
}

// 노선 하나의 다음 차들 — etaSec는 조회 시각(fetchedAt) 기준 남은 초
export interface LineArrival {
  lineId: string;
  lineName: string;
  etaSec: number[];   // 가까운 순, 최대 2대. 정보 없는 차는 뺀다
  isLast?: boolean;   // 첫 차가 막차
}

export interface ArrivalSnapshot {
  fetchedAt: number; // ms
  lines: LineArrival[];
}

// ── 응답 해석 ──

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// 서울 arrmsg에서 남은 초를 읽는다. 차가 없으면 null.
export function parseSeoulArrMsg(msg: unknown): number | null {
  if (typeof msg !== 'string') return null;
  const text = msg.trim();
  if (!text || /출발대기|운행종료|도착정보\s*없음|회차|운행대기/.test(text)) return null;
  if (/곧\s*도착/.test(text)) return 30;
  const m = text.match(/(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?\s*후/);
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  return Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
}

// 서울 한 대: arrmsg가 "차 없음"이면 traTime이 있어도 버린다(traTime2가 "0"으로 오기도 함).
function seoulEta(traTime: unknown, arrmsg: unknown): number | null {
  if (typeof arrmsg === 'string' && /출발대기|운행종료|도착정보\s*없음|회차|운행대기/.test(arrmsg)) return null;
  const t = num(traTime);
  if (t !== null && t > 0) return t;
  return parseSeoulArrMsg(arrmsg);
}

export function parseSeoulArrivals(body: unknown): LineArrival[] {
  const items = (body as { msgBody?: { itemList?: unknown } } | null)?.msgBody?.itemList;
  if (!Array.isArray(items)) return [];
  return items.flatMap((raw) => {
    const it = raw as Record<string, unknown>;
    const lineId = String(it.busRouteId ?? '');
    if (!lineId) return [];
    const etaSec = [seoulEta(it.traTime1, it.arrmsg1), seoulEta(it.traTime2, it.arrmsg2)]
      .filter((v): v is number => v !== null);
    return [{
      lineId,
      lineName: String(it.rtNm ?? it.busRouteAbrv ?? lineId),
      etaSec,
      isLast: String(it.isLast1 ?? '0') === '1' || undefined,
    }];
  });
}

export function parseGyeonggiArrivals(body: unknown): LineArrival[] {
  const raw = (body as { response?: { msgBody?: { busArrivalList?: unknown } } } | null)
    ?.response?.msgBody?.busArrivalList;
  // 노선이 하나면 배열이 아니라 객체 하나로 올 수 있다 (data.go.kr JSON 변환의 흔한 모양)
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return items.flatMap((r) => {
    const it = r as Record<string, unknown>;
    const lineId = String(it.routeId ?? '');
    if (!lineId) return [];
    const eta = (sec: unknown, min: unknown) => {
      const s = num(sec);
      if (s !== null) return s;
      const m = num(min);
      return m !== null ? m * 60 : null;
    };
    const etaSec = [eta(it.predictTimeSec1, it.predictTime1), eta(it.predictTimeSec2, it.predictTime2)]
      .filter((v): v is number => v !== null);
    return [{ lineId, lineName: String(it.routeName ?? lineId), etaSec }];
  });
}

// ── 도보 시간 ──

export const WALK_SAMPLE_LIMIT = 20;
// 기록이 이만큼 모이기 전엔 백분위가 의미 없어서, 추정값과 기록 중 느린 쪽을 쓴다.
const MIN_SAMPLES_FOR_PERCENTILE = 5;

// 집 → 정류장 직선거리로 첫 추정. 길은 직선보다 돌아가고(×1.3), 느린 걸음(1.0m/s)에
// 현관·엘리베이터·신호 대기로 1분을 더한다 — "최악"의 시작값이라 넉넉하게.
export function estimateWalkSec(distanceM: number): number {
  const sec = (distanceM * 1.3) / 1.0 + 60;
  return Math.max(60, Math.ceil(sec / 30) * 30); // 30초 단위로 올림
}

// 최악의 경우 도보 시간 — 최근 기록의 90번째 백분위(10번 중 9번은 이보다 빨랐다).
export function worstWalkSec(route: Pick<TransitRoute, 'walkEstimateSec' | 'walkSamplesSec'>): number {
  const samples = route.walkSamplesSec.filter((s) => Number.isFinite(s) && s > 0);
  if (samples.length < MIN_SAMPLES_FOR_PERCENTILE) {
    return Math.max(route.walkEstimateSec, ...samples);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.ceil(0.9 * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, idx))];
}

// 평소 도보 시간 — "뛰면 탈 수도"를 가를 때 쓴다(중앙값, 기록이 없으면 추정값의 80%).
export function typicalWalkSec(route: Pick<TransitRoute, 'walkEstimateSec' | 'walkSamplesSec'>): number {
  const samples = route.walkSamplesSec.filter((s) => Number.isFinite(s) && s > 0);
  if (samples.length === 0) return Math.round(route.walkEstimateSec * 0.8);
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

export function addWalkSample(samples: number[], sec: number): number[] {
  return [...samples, Math.round(sec)].slice(-WALK_SAMPLE_LIMIT);
}

// ── "지금 나가면 탄다" ──

// 버스가 예정보다 일찍 오는 경우를 대비한 여유 (결정 3)
export const EARLY_BUS_MARGIN_SEC = 60;
// 이 안이면 "지금 나가세요"
const LEAVE_NOW_WINDOW_SEC = 60;

export interface BusOption {
  lineName: string;
  etaSec: number;     // 지금 기준 남은 초
  leaveInSec: number; // 최악 기준으로 이만큼 뒤에 나가면 된다 (음수면 이미 늦음)
}

export type LeaveStatus =
  | 'leaveNow' // 지금 나가면 최악의 경우에도 탄다
  | 'wait'     // 조금 있다 나가도 된다
  | 'noBus';   // 탈 수 있는 차 정보가 없다 (운행 전·종료, 다음 차 미정)

// 거울·위젯·알림이 그대로 쓰는 판단 결과 — 화면 문구는 표시 계층이 정한다.
export interface LeaveAdvice {
  status: LeaveStatus;
  target: BusOption | null;   // 최악 기준으로 탈 수 있는 첫 차
  runFor: BusOption | null;   // 최악 기준으론 늦었지만 평소 걸음보다 서두르면 탈 수도 있는 차
  upcoming: BusOption[];      // 도보 시간과 상관없이 오는 차 전부(가까운 순) — 이미 걷는 중일 때 쓴다
  worstWalkSec: number;
  computedAt: number;         // ms
}

export function adviseLeave(
  snapshot: ArrivalSnapshot,
  lineIds: string[],
  walk: { worstSec: number; typicalSec: number },
  now: number,
): LeaveAdvice {
  const elapsed = Math.max(0, (now - snapshot.fetchedAt) / 1000);
  const wanted = new Set(lineIds);
  const options: BusOption[] = snapshot.lines
    .filter((l) => wanted.size === 0 || wanted.has(l.lineId))
    .flatMap((l) => l.etaSec.map((eta) => ({ lineName: l.lineName, etaSec: Math.round(eta - elapsed) })))
    .filter((o) => o.etaSec > 0)
    .map((o) => ({ ...o, leaveInSec: o.etaSec - walk.worstSec - EARLY_BUS_MARGIN_SEC }))
    .sort((a, b) => a.etaSec - b.etaSec);

  const target = options.find((o) => o.leaveInSec >= 0) ?? null;
  // 최악 기준으론 늦었지만, 서두르면(평소 걸음, 여유 없이) 닿는 차 — target보다 앞선 것만
  const runFor = options.find((o) => o.leaveInSec < 0 && o.etaSec >= walk.typicalSec
    && (!target || o.etaSec < target.etaSec)) ?? null;

  const status: LeaveStatus = !target ? 'noBus' : target.leaveInSec <= LEAVE_NOW_WINDOW_SEC ? 'leaveNow' : 'wait';
  return { status, target, runFor, upcoming: options, worstWalkSec: walk.worstSec, computedAt: now };
}

// 표시용 — "7분" "1분 30초" "곧"
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 30) return '곧';
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r}초`;
  if (m >= 10 || r < 15) return `${m}분`;
  return r >= 45 ? `${m + 1}분` : `${m}분 30초`;
}

// ── 앱 밖 표시(잠금화면 알림·홈 위젯) ──
// 같은 판단을 짧게 줄인다. 카운트다운은 시스템 시계(Chronometer)가 세므로 "언제까지"만 넘긴다 —
// 앱이 꺼져 있어도 남은 시간이 줄어든다. 정류장 이름은 넣지 않는다: 잠금화면은 남이 볼 수 있고,
// 집 근처 정류장 이름은 사는 곳을 알려준다.

export type StatusMode = 'before' | 'enroute'; // 나가기 전 / 집을 나선 뒤(정류장 가는 중)

export interface TransitStatusView {
  title: string;
  body: string;
  countdownTo: number | null; // ms — 이 시각까지 거꾸로 센다 (없으면 시계 없음)
  expiresAt: number;          // ms — 이 뒤엔 낡은 정보라 내린다
}

function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 걷는 중에 이보다 빨리 오는 차는 못 탄다고 본다
const ENROUTE_MIN_ETA_SEC = 60;
// 정보가 없을 때도 이만큼은 남겨 둔다 (다음 새로 고침까지)
const NO_BUS_TTL_MS = 10 * 60_000;
// 나갈 시각이 지나도 이만큼은 둔다 — 계산에 버스 일찍 오는 여유 1분이 들어 있어 그 안엔 아직 탈 수 있고,
// 외출 확정("N분 후 도착"으로 바뀜)은 몇 분 늦게 오기도 해서 바로 내리면 잠금화면이 빈다.
// 그 1분 동안 시계는 "-0:30"처럼 넘어간 시간을 보여준다 (= 그만큼 늦음). 그 뒤엔 내린다.
const LEAVE_GRACE_MS = EARLY_BUS_MARGIN_SEC * 1000;
// 남은 시간이 이보다 짧으면 시계를 달지 않는다 (곧 음수가 된다) — "지금 나가면"이면 충분하다
const MIN_COUNTDOWN_MS = 30_000;

export function transitStatusView(advice: LeaveAdvice, mode: StatusMode, fetchedAt: number): TransitStatusView {
  const now = advice.computedAt;
  const asOf = `${clock(fetchedAt)} 기준`;
  const t = advice.target;

  if (mode === 'enroute') {
    // 집을 나섰으면 "언제 나가라"는 의미가 없다 — 오는 차까지 센다. 집에서부터의 도보 시간으로 거르지
    // 않는다(이미 걷는 중이고, 외출 확정이 몇 분 늦게 올 수도 있다). 다만 1분 안에 오는 차는 정류장에
    // 서 있지 않으면 못 타고 곧 지나가 버려 알림이 금방 사라지므로, 그다음 차를 센다.
    const next = advice.upcoming.find((o) => o.etaSec >= ENROUTE_MIN_ETA_SEC);
    if (!next) return { title: '곧 탈 버스 정보가 없어요', body: asOf, countdownTo: null, expiresAt: now + NO_BUS_TTL_MS };
    const etaAt = now + next.etaSec * 1000;
    const after = advice.upcoming.find((o) => o.etaSec > next.etaSec);
    const afterText = after ? ` · 다음 ${after.lineName}번 ${clock(now + after.etaSec * 1000)}` : '';
    return {
      title: `${next.lineName}번 ${formatDuration(next.etaSec)} 후 도착`,
      body: `${clock(etaAt)} 도착 예정${afterText} · ${asOf}`,
      countdownTo: etaAt,
      expiresAt: etaAt,
    };
  }

  if (!t) {
    const run = advice.runFor ? ` · 뛰면 ${advice.runFor.lineName}번(${formatDuration(advice.runFor.etaSec)} 후)` : '';
    return { title: '곧 탈 수 있는 버스 정보가 없어요', body: `${asOf}${run}`, countdownTo: null, expiresAt: now + NO_BUS_TTL_MS };
  }
  const leaveAt = now + Math.max(0, t.leaveInSec) * 1000;
  const etaAt = now + t.etaSec * 1000;
  const run = advice.runFor ? ` · 서두르면 ${advice.runFor.lineName}번(${formatDuration(advice.runFor.etaSec)} 후)도` : '';
  return {
    title: advice.status === 'leaveNow' ? `지금 나가면 ${t.lineName}번 탄다` : `${clock(leaveAt)}에 나가면 ${t.lineName}번 탄다`,
    body: `버스 ${clock(etaAt)} 도착 · 느린 걸음 기준${run} · ${asOf}`,
    countdownTo: leaveAt - now >= MIN_COUNTDOWN_MS ? leaveAt : null,
    expiresAt: leaveAt + LEAVE_GRACE_MS,
  };
}
