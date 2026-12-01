// 아맞다 — 버스 정류장·도착정보 조회 (docs/경로-기억-설계.md 10장)
//
// 키는 날씨와 같은 공공데이터포털 키(EXPO_PUBLIC_KMA_API_KEY) — 데이터셋마다 활용신청이 돼 있어야 한다:
//   서울 정류소정보 15000303, 서울 버스도착 15000314, 경기 버스도착 15080346, 경기 정류소(근처 조회).
// 서울 API(ws.bus.go.kr)는 http만 받는다 → Android network_security_config, iOS ATS에 이 도메인만 예외.
//
// 한도: 서울 버스도착 개발계정 1,000건/일을 모든 사용자가 나눠 쓴다. 그래서 도착 조회는
// 같은 정류장이면 MIN_REFRESH_MS 안의 다시 부르기를 캐시로 돌려준다(카드·위젯이 동시에 불러도 1건).

import axios from 'axios';
import { LOCATION_USES, LocationUseLog } from '@/services/legal/locationUseLog';
import {
  parseGyeonggiArrivals,
  parseSeoulArrivals,
  type ArrivalSnapshot,
  type TransitLine,
  type TransitStop,
} from './transit';

const API_KEY = process.env.EXPO_PUBLIC_KMA_API_KEY ?? '';
const SEOUL_BASE = 'http://ws.bus.go.kr/api/rest';
const GG_BASE = 'https://apis.data.go.kr/6410000';
const TIMEOUT_MS = 6000;
const NEARBY_RADIUS_M = 500;
export const MIN_REFRESH_MS = 30_000;

export class TransitKeyError extends Error {}

export interface NearbyStop extends TransitStop {
  distanceM: number;
}

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim();
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v ? [v] : [];
}

// 서울: 키 미등록이면 401 + {"error":"Unauthorized", "message":"…등록되지 않은 서비스키"}
async function seoulGet(path: string, params: Record<string, string | number>): Promise<unknown> {
  try {
    const res = await axios.get(`${SEOUL_BASE}/${path}`, {
      params: { serviceKey: API_KEY, resultType: 'json', ...params },
      timeout: TIMEOUT_MS,
    });
    // 200이어도 실패일 수 있다(한도 초과 등) — "0 정상", "4 결과 없음"만 받아들이고 나머지는 실패로.
    // 실패를 빈 결과로 넘기면 화면이 "버스 없음"이라고 잘못 말한다.
    const data = res.data as { msgHeader?: { headerCd?: unknown } } | string;
    if (typeof data !== 'object' || !data) throw new Error('seoul api: unexpected body');
    const code = str(data.msgHeader?.headerCd);
    if (code !== '0' && code !== '4') throw new Error(`seoul api error ${code}`);
    return data;
  } catch (e) {
    if (axios.isAxiosError(e) && e.response?.status === 401) throw new TransitKeyError('seoul');
    throw e;
  }
}

// 경기: 키 미등록이면 200 + OpenAPI_ServiceResponse.cmmMsgHeader.returnReasonCode "30"
async function ggGet(path: string, params: Record<string, string | number>): Promise<unknown> {
  const res = await axios.get(`${GG_BASE}/${path}`, {
    params: { serviceKey: API_KEY, format: 'json', ...params },
    timeout: TIMEOUT_MS,
  });
  const data = res.data as Record<string, any> | string;
  // 게이트웨이 오류(한도 초과 등)는 XML 문자열로 올 수 있다 — 문자열이면 전부 실패
  if (typeof data === 'string') {
    if (data.includes('SERVICE_KEY_IS_NOT_REGISTERED')) throw new TransitKeyError('gyeonggi');
    throw new Error('gyeonggi api: non-json body');
  }
  if (data?.OpenAPI_ServiceResponse) {
    const code = str(data.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode);
    if (code === '30') throw new TransitKeyError('gyeonggi');
    throw new Error(`gyeonggi api error ${code}`);
  }
  // 0 정상, 4 결과 없음 (2026-11-30 응답 msgHeader.resultCode 확인 — 4는 gbis 가이드 기준, 미확인)
  const code = str(data?.response?.msgHeader?.resultCode);
  if (code !== '0' && code !== '4') throw new Error(`gyeonggi api error ${code}`);
  return data;
}

function distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function seoulNearby(lat: number, lon: number): Promise<NearbyStop[]> {
  // tmX=경도, tmY=위도(WGS84) — 2026-11-30 실제 호출로 확인
  const data = await seoulGet('stationinfo/getStationByPos', { tmX: lon, tmY: lat, radius: NEARBY_RADIUS_M }) as any;
  return asArray(data?.msgBody?.itemList).flatMap((raw) => {
    const it = raw as Record<string, unknown>;
    const stationId = str(it.stationId);
    const sLat = Number(it.gpsY);
    const sLon = Number(it.gpsX);
    if (!stationId || !Number.isFinite(sLat) || !Number.isFinite(sLon)) return [];
    const ars = str(it.arsId);
    // 서울 근처 조회가 돌려주는 경기 정류장은 arsId가 "0" → 도착은 경기 API로 (stationId 호환 확인)
    const isSeoul = ars !== '' && ars !== '0';
    return [{
      provider: isSeoul ? 'seoul' as const : 'gyeonggi' as const,
      stationId,
      arsId: isSeoul ? ars : null,
      name: str(it.stationNm),
      lat: sLat,
      lon: sLon,
      distanceM: 0, // findNearbyStops가 원래 좌표로 다시 잰다
    }];
  });
}

// 경기 근처 정류장 — 응답 필드명은 아직 실제 호출로 확인 못 함(2026-11-30 키 미등록).
// gbis 개발가이드의 이름(stationId, stationName, x, y, distance)을 쓰고, 없으면 건너뛴다.
async function gyeonggiNearby(lat: number, lon: number): Promise<NearbyStop[]> {
  const data = await ggGet('busstationservice/v2/getBusStationAroundListv2', { x: lon, y: lat }) as any;
  return asArray(data?.response?.msgBody?.busStationAroundList).flatMap((raw) => {
    const it = raw as Record<string, unknown>;
    const stationId = str(it.stationId);
    const sLat = Number(it.y);
    const sLon = Number(it.x);
    if (!stationId || !Number.isFinite(sLat) || !Number.isFinite(sLon)) return [];
    return [{
      provider: 'gyeonggi' as const,
      stationId,
      arsId: null,
      name: str(it.stationName),
      lat: sLat,
      lon: sLon,
      distanceM: 0,
    }];
  });
}

const arrivalCache = new Map<string, ArrivalSnapshot>();
const inflight = new Map<string, Promise<ArrivalSnapshot>>();

export const TransitService = {
  hasKey(): boolean {
    return API_KEY !== '';
  },

  // 가까운 정류장 — 서울을 먼저 보고, 경기도 함께 본다(둘 중 하나만 돼도 쓴다).
  // 둘 다 키 문제면 TransitKeyError, 둘 다 다른 이유로 실패하면 그 에러.
  // 보내는 좌표는 소수 셋째 자리(약 100m)로 반올림한다 — 집 위치를 그대로 외부에 보내지 않게.
  // 반경 500m 검색이라 결과는 거의 같고, 거리는 기기 안에서 원래 좌표로 다시 잰다.
  async findNearbyStops(lat: number, lon: number): Promise<NearbyStop[]> {
    const qLat = Math.round(lat * 1000) / 1000;
    const qLon = Math.round(lon * 1000) / 1000;
    // 위치정보 이용·제공사실 확인자료 — 요청을 낼 때 남긴다 (응답이 실패해도 보낸 것은 보낸 것)
    LocationUseLog.record(LOCATION_USES.busStops);
    const results = await Promise.allSettled([seoulNearby(qLat, qLon), gyeonggiNearby(qLat, qLon)]);
    const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    if (ok.length === 0) {
      const errors = results.map((r) => (r as PromiseRejectedResult).reason);
      throw errors.find((e) => !(e instanceof TransitKeyError)) ?? errors[0];
    }
    const byId = new Map<string, NearbyStop>();
    for (const found of ok.flat()) {
      const stop = { ...found, distanceM: Math.round(distance(lat, lon, found.lat, found.lon)) };
      const prev = byId.get(stop.stationId);
      // 같은 정류장이 양쪽에 다 있으면 서울 것(arsId 있음)을 남긴다
      if (!prev || (prev.provider === 'gyeonggi' && stop.provider === 'seoul')) byId.set(stop.stationId, stop);
    }
    return [...byId.values()].sort((a, b) => a.distanceM - b.distanceM).slice(0, 15);
  },

  // 정류장을 지나는 노선
  async getLines(stop: TransitStop): Promise<TransitLine[]> {
    if (stop.provider === 'seoul' && stop.arsId) {
      const data = await seoulGet('stationinfo/getRouteByStation', { arsId: stop.arsId }) as any;
      return asArray(data?.msgBody?.itemList).flatMap((raw) => {
        const it = raw as Record<string, unknown>;
        const id = str(it.busRouteId);
        return id ? [{ id, name: str(it.busRouteNm) || id }] : [];
      });
    }
    // 경기: 도착 목록이 정류장의 모든 노선을 돌려준다 — 노선 조회 데이터셋을 따로 신청하지 않아도 된다
    const snapshot = await TransitService.getArrivals(stop, { force: true });
    return snapshot.lines.map((l) => ({ id: l.lineId, name: l.lineName }));
  },

  // 정류장 도착정보 — 서울은 정류장 한 번 조회로 모든 노선의 다음 2대가 온다.
  async getArrivals(stop: TransitStop, opts: { force?: boolean } = {}): Promise<ArrivalSnapshot> {
    const key = `${stop.provider}:${stop.stationId}`;
    const cached = arrivalCache.get(key);
    if (!opts.force && cached && Date.now() - cached.fetchedAt < MIN_REFRESH_MS) return cached;
    const running = inflight.get(key);
    if (running) return running;

    const task = (async () => {
      const fetchedAt = Date.now();
      let lines;
      if (stop.provider === 'seoul' && stop.arsId) {
        lines = parseSeoulArrivals(await seoulGet('stationinfo/getStationByUid', { arsId: stop.arsId }));
      } else {
        lines = parseGyeonggiArrivals(await ggGet('busarrivalservice/v2/getBusArrivalListv2', { stationId: stop.stationId }));
      }
      const snapshot = { fetchedAt, lines };
      arrivalCache.set(key, snapshot);
      return snapshot;
    })();
    inflight.set(key, task);
    try {
      return await task;
    } finally {
      inflight.delete(key);
    }
  },
};
