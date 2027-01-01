export type SubtitleProvider = 'subdl' | 'opensubtitles';

export interface StoredDbKeys {
  preferredProvider: SubtitleProvider | 'auto';
  subdlKey: string;
  openSubtitlesKey: string;
}

export interface SubtitleMovieOption {
  id: string;
  title: string;
  year?: string;
  imdbId?: string;
}

export interface SubtitleSearchItem {
  id: string;
  provider: SubtitleProvider;
  title: string;
  year?: string;
  releaseName: string;
  language: string;
  hearingImpaired: boolean;
  downloadCount?: number;
  downloadPath?: string;
  fileId?: number;
}

export interface SubtitleSearchResponse {
  needsApiKey?: boolean;
  provider: SubtitleProvider | null;
  movies: SubtitleMovieOption[];
  subtitles: SubtitleSearchItem[];
  error?: string;
}

export interface DownloadedSubtitlePayload {
  title: string;
  fileName: string;
  srtText: string;
  remaining?: number;
  error?: string;
}

const DB_KEYS_STORAGE = 'bootube-theater-db-keys-v1';

const DEFAULT_KEYS: StoredDbKeys = {
  preferredProvider: 'auto',
  subdlKey: '',
  openSubtitlesKey: '',
};

export function loadStoredDbKeys(): StoredDbKeys {
  try {
    const raw = window.localStorage.getItem(DB_KEYS_STORAGE);
    if (!raw) return DEFAULT_KEYS;
    const parsed = JSON.parse(raw) as Partial<StoredDbKeys>;
    return {
      preferredProvider:
        parsed.preferredProvider === 'subdl' || parsed.preferredProvider === 'opensubtitles'
          ? parsed.preferredProvider
          : 'auto',
      subdlKey: typeof parsed.subdlKey === 'string' ? parsed.subdlKey : '',
      openSubtitlesKey: typeof parsed.openSubtitlesKey === 'string' ? parsed.openSubtitlesKey : '',
    };
  } catch {
    return DEFAULT_KEYS;
  }
}

export function saveStoredDbKeys(keys: StoredDbKeys): void {
  try {
    window.localStorage.setItem(DB_KEYS_STORAGE, JSON.stringify(keys));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function buildKeyHeaders(keys: StoredDbKeys): Record<string, string> {
  const headers: Record<string, string> = {};
  if (keys.subdlKey.trim()) headers['x-subdl-key'] = keys.subdlKey.trim();
  if (keys.openSubtitlesKey.trim()) headers['x-opensubtitles-key'] = keys.openSubtitlesKey.trim();
  return headers;
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Subtitle database backend is not reachable on this origin.');
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface DatabaseStatusResponse {
  configured: boolean;
  serverProviders: {
    subdl: boolean;
    opensubtitles: boolean;
  };
}

export async function checkDatabaseStatus(keys: StoredDbKeys, signal?: AbortSignal): Promise<DatabaseStatusResponse> {
  const res = await fetch('/api/theater/subtitles?action=status', {
    headers: buildKeyHeaders(keys),
    signal,
  });
  return parseJsonSafe<DatabaseStatusResponse>(res);
}

export async function searchMovieSubtitles(
  query: string,
  keys: StoredDbKeys,
  opts: { sdId?: string; signal?: AbortSignal } = {},
): Promise<SubtitleSearchResponse> {
  const params = new URLSearchParams({ action: 'search', q: query });
  if (keys.preferredProvider !== 'auto') {
    params.set('provider', keys.preferredProvider);
  }
  if (opts.sdId) {
    params.set('sdId', opts.sdId);
  }

  const res = await fetch(`/api/theater/subtitles?${params.toString()}`, {
    headers: buildKeyHeaders(keys),
    signal: opts.signal,
  });
  return parseJsonSafe<SubtitleSearchResponse>(res);
}

export async function downloadMovieSubtitle(
  item: SubtitleSearchItem,
  keys: StoredDbKeys,
): Promise<DownloadedSubtitlePayload> {
  const res = await fetch('/api/theater/subtitles', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildKeyHeaders(keys),
    },
    body: JSON.stringify({
      provider: item.provider,
      downloadPath: item.downloadPath,
      fileId: item.fileId,
      title: item.year ? `${item.title} (${item.year})` : item.title,
    }),
  });
  return parseJsonSafe<DownloadedSubtitlePayload>(res);
}
