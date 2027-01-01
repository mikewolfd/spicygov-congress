export interface RouteInfo {
  route_template: string;
  surface: string;
  item_id: string;
}

export interface SearchRecordInput {
  surface: string;
  route_template?: string;
  query: string;
  result_count: number;
  latency_ms?: number;
  engine_path?: string;
  filters?: string;
  immediate?: boolean;
}

export interface ActiveSearch {
  key: string;
  search_id: string;
  settledAt: number;
}

export interface SearchSession {
  record(info: SearchRecordInput): ActiveSearch | null;
  flush(): ActiveSearch | null;
  clear(): void;
}

export interface TrackerOptions {
  endpoint?: string;
  prodHost?: string;
  getLocation?: () => { hostname?: string } | null;
  getNavigator?: () => { sendBeacon?: (url: string, data: string) => boolean } | null;
  now?: () => number;
  settleMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

export interface SearchSessionOptions {
  settleMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

export interface CivicTracker {
  isEnabled(): boolean;
  send(payload: Record<string, unknown>): boolean;
  createSearchSession(options?: SearchSessionOptions): SearchSession;
  scrubQuery(raw: string): string;
  classifyRoute(pathname: string, base?: string): RouteInfo;
  classifyReferrer(referrer: string, currentHost?: string): string;
  classifyOutbound(urlOrHref: URL | string, anchorText?: string): 'play_video' | 'cross_site' | 'outbound_source';
  classifyResultLink(rawHref: string, base?: string): { result_kind: string; item_id: string };
  newSearchId(): string;
}

export interface CivicTrackModule extends CivicTracker {
  readonly ENDPOINT: string;
  readonly PROD_HOST: string;
  createTracker(options?: TrackerOptions): CivicTracker;
}

export const __civicTrack: CivicTrackModule;
