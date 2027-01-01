import { NextResponse } from 'next/server';
import { extractSrtFromZipBuffer } from '@/lib/zipExtract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

export interface SubtitleMovieOption {
  id: string;
  title: string;
  year?: string;
  imdbId?: string;
}

export interface SubtitleSearchItem {
  id: string;
  provider: 'subdl' | 'opensubtitles';
  title: string;
  year?: string;
  releaseName: string;
  language: string;
  hearingImpaired: boolean;
  downloadCount?: number;
  downloadPath?: string;
  fileId?: number;
}

function getKeysFromRequest(req: Request) {
  const headerSubdl = req.headers.get('x-subdl-key')?.trim() || '';
  const headerOpenSubs = req.headers.get('x-opensubtitles-key')?.trim() || '';

  return {
    subdlKey: headerSubdl || process.env.SUBDL_API_KEY?.trim() || '',
    openSubsKey: headerOpenSubs || process.env.OPENSUBTITLES_API_KEY?.trim() || '',
    openSubsToken: process.env.OPENSUBTITLES_TOKEN?.trim() || '',
    hasServerSubdl: Boolean(process.env.SUBDL_API_KEY?.trim()),
    hasServerOpenSubs: Boolean(process.env.OPENSUBTITLES_API_KEY?.trim()),
  };
}

function pickProvider(
  preferred: string | null,
  keys: ReturnType<typeof getKeysFromRequest>,
): 'subdl' | 'opensubtitles' | null {
  if (preferred === 'opensubtitles' && keys.openSubsKey) return 'opensubtitles';
  if (preferred === 'subdl' && keys.subdlKey) return 'subdl';
  if (keys.subdlKey) return 'subdl';
  if (keys.openSubsKey) return 'opensubtitles';
  return null;
}

function normalizeSubdlPath(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/subtitle/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.hostname === 'dl.subdl.com' || parsed.hostname === 'subdl.com') && parsed.pathname.startsWith('/subtitle/')) {
      return parsed.pathname + parsed.search;
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

async function searchSubdl(query: string, sdId: string | null, apiKey: string) {
  const params = new URLSearchParams({
    api_key: apiKey,
    languages: 'EN',
    type: 'movie',
    subs_per_page: '20',
  });
  if (sdId && /^\d+$/.test(sdId)) {
    params.set('sd_id', sdId);
  } else {
    params.set('film_name', query);
  }

  const upstream = await fetch(`https://api.subdl.com/api/v1/subtitles?${params.toString()}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'BooTubeTheater/1.0' },
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    throw new Error(`SubDL error (${upstream.status}): ${detail.slice(0, 120) || upstream.statusText}`);
  }

  const json = (await upstream.json()) as {
    status?: boolean;
    error?: string;
    results?: Array<{
      sd_id?: string | number;
      name?: string;
      year?: string | number;
      release_date?: string;
      imdb_id?: string;
    }>;
    subtitles?: Array<{
      release_name?: string;
      name?: string;
      lang?: string;
      language?: string;
      url?: string;
      subtitles_url?: string;
      hi?: boolean | number;
    }>;
  };

  if (json.status === false && json.error) {
    throw new Error(`SubDL: ${json.error}`);
  }

  const movies: SubtitleMovieOption[] = (json.results ?? []).slice(0, 8).map((r) => ({
    id: String(r.sd_id ?? ''),
    title: String(r.name ?? query),
    year: r.year ? String(r.year) : r.release_date ? String(r.release_date).slice(0, 4) : undefined,
    imdbId: r.imdb_id ? String(r.imdb_id) : undefined,
  })).filter((m) => Boolean(m.id));

  const activeMovie = movies[0];
  const subtitles: SubtitleSearchItem[] = [];

  for (let i = 0; i < (json.subtitles ?? []).length; i++) {
    const sub = json.subtitles![i];
    const dlPath = normalizeSubdlPath(sub.url || sub.subtitles_url || '');
    if (!dlPath) continue;

    subtitles.push({
      id: `subdl-${i}-${dlPath}`,
      provider: 'subdl',
      title: activeMovie?.title || query,
      year: activeMovie?.year,
      releaseName: (sub.release_name || sub.name || 'Subtitle release').trim(),
      language: String(sub.lang || sub.language || 'en').toUpperCase(),
      hearingImpaired: Boolean(sub.hi),
      downloadPath: dlPath,
    });
  }

  return { movies, subtitles };
}

async function searchOpenSubtitles(query: string, apiKey: string, token: string) {
  const params = new URLSearchParams({
    query,
    languages: 'en',
    type: 'movie',
    order_by: 'download_count',
    order_direction: 'desc',
  });

  const headers: Record<string, string> = {
    'Api-Key': apiKey,
    'User-Agent': 'BooTubeTheater v1.0',
    Accept: 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const upstream = await fetch(`https://api.opensubtitles.com/api/v1/subtitles?${params.toString()}`, {
    headers,
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    throw new Error(`OpenSubtitles error (${upstream.status}): ${detail.slice(0, 120) || upstream.statusText}`);
  }

  const json = (await upstream.json()) as {
    data?: Array<{
      id?: string;
      attributes?: {
        language?: string;
        download_count?: number;
        hearing_impaired?: boolean;
        release?: string;
        feature_details?: {
          title?: string;
          year?: number;
          imdb_id?: number | string;
        };
        files?: Array<{
          file_id?: number;
          file_name?: string;
        }>;
      };
    }>;
  };

  const subtitles: SubtitleSearchItem[] = [];
  for (const row of json.data ?? []) {
    const attrs = row.attributes;
    const primaryFile = attrs?.files?.[0];
    if (!attrs || !primaryFile?.file_id) continue;

    subtitles.push({
      id: `os-${row.id ?? primaryFile.file_id}`,
      provider: 'opensubtitles',
      title: attrs.feature_details?.title || query,
      year: attrs.feature_details?.year ? String(attrs.feature_details.year) : undefined,
      releaseName: (attrs.release || primaryFile.file_name || 'OpenSubtitles release').trim(),
      language: String(attrs.language || 'en').toUpperCase(),
      hearingImpaired: Boolean(attrs.hearing_impaired),
      downloadCount: attrs.download_count,
      fileId: primaryFile.file_id,
    });
  }

  return { movies: [] as SubtitleMovieOption[], subtitles: subtitles.slice(0, 20) };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const action = url.searchParams.get('action') || 'search';
  const keys = getKeysFromRequest(req);

  if (action === 'status') {
    return NextResponse.json({
      configured: keys.hasServerSubdl || keys.hasServerOpenSubs,
      serverProviders: {
        subdl: keys.hasServerSubdl,
        opensubtitles: keys.hasServerOpenSubs,
      },
    });
  }

  const q = (url.searchParams.get('q') || '').trim();
  const sdId = url.searchParams.get('sdId');
  const preferredProvider = url.searchParams.get('provider');

  if (q.length < 2 && !sdId) {
    return NextResponse.json({ movies: [], subtitles: [], provider: null });
  }

  const provider = pickProvider(preferredProvider, keys);
  if (!provider) {
    return NextResponse.json({
      needsApiKey: true,
      movies: [],
      subtitles: [],
      provider: null,
    });
  }

  try {
    const result =
      provider === 'opensubtitles'
        ? await searchOpenSubtitles(q, keys.openSubsKey, keys.openSubsToken)
        : await searchSubdl(q, sdId, keys.subdlKey);

    return NextResponse.json({
      needsApiKey: false,
      provider,
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Subtitle database search failed';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const keys = getKeysFromRequest(req);

  let body: {
    provider?: 'subdl' | 'opensubtitles';
    downloadPath?: string;
    fileId?: number;
    title?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  try {
    if (body.provider === 'subdl') {
      const normalized = normalizeSubdlPath(body.downloadPath || '');
      if (!normalized) {
        return NextResponse.json({ error: 'Invalid SubDL download path' }, { status: 400 });
      }

      const fileRes = await fetch(`https://dl.subdl.com${normalized}`, {
        headers: { 'User-Agent': 'BooTubeTheater/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (!fileRes.ok) {
        return NextResponse.json({ error: `SubDL download failed (${fileRes.status})` }, { status: 502 });
      }

      const arrayBuf = await fileRes.arrayBuffer();
      if (arrayBuf.byteLength > MAX_RESPONSE_BYTES) {
        return NextResponse.json({ error: 'Subtitle archive too large' }, { status: 413 });
      }

      const buf = Buffer.from(arrayBuf);
      // PKZIP local file signature check ('PK\x03\x04')
      if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
        const extracted = extractSrtFromZipBuffer(buf);
        if (!extracted) {
          return NextResponse.json({ error: 'No .srt file found inside subtitle archive' }, { status: 422 });
        }
        return NextResponse.json({
          title: body.title || extracted.fileName.replace(/\.srt$/i, ''),
          fileName: extracted.fileName,
          srtText: extracted.content,
        });
      }

      return NextResponse.json({
        title: body.title || 'Movie Subtitles',
        fileName: 'subtitles.srt',
        srtText: buf.toString('utf8'),
      });
    }

    if (body.provider === 'opensubtitles') {
      if (!keys.openSubsKey) {
        return NextResponse.json({ error: 'OpenSubtitles API key required' }, { status: 401 });
      }
      const fileId = Number(body.fileId);
      if (!Number.isInteger(fileId) || fileId <= 0) {
        return NextResponse.json({ error: 'Valid numeric fileId required' }, { status: 400 });
      }

      const headers: Record<string, string> = {
        'Api-Key': keys.openSubsKey,
        'User-Agent': 'BooTubeTheater v1.0',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (keys.openSubsToken) {
        headers.Authorization = `Bearer ${keys.openSubsToken}`;
      }

      const dlMetaRes = await fetch('https://api.opensubtitles.com/api/v1/download', {
        method: 'POST',
        headers,
        body: JSON.stringify({ file_id: fileId }),
        signal: AbortSignal.timeout(10000),
      });

      if (!dlMetaRes.ok) {
        const errText = await dlMetaRes.text().catch(() => '');
        return NextResponse.json(
          { error: `OpenSubtitles download error (${dlMetaRes.status}): ${errText.slice(0, 120)}` },
          { status: 502 },
        );
      }

      const dlJson = (await dlMetaRes.json()) as { link?: string; file_name?: string; remaining?: number };
      if (!dlJson.link) {
        return NextResponse.json({ error: 'OpenSubtitles did not return a download link' }, { status: 502 });
      }

      const parsedLink = new URL(dlJson.link);
      if (parsedLink.protocol !== 'https:' || !parsedLink.hostname.endsWith('opensubtitles.com')) {
        return NextResponse.json({ error: 'Unexpected OpenSubtitles download host' }, { status: 502 });
      }

      const rawRes = await fetch(dlJson.link, {
        headers: { 'User-Agent': 'BooTubeTheater v1.0' },
        signal: AbortSignal.timeout(10000),
      });
      if (!rawRes.ok) {
        return NextResponse.json({ error: `Failed to fetch subtitle text (${rawRes.status})` }, { status: 502 });
      }

      const srtText = await rawRes.text();
      if (srtText.length > MAX_RESPONSE_BYTES) {
        return NextResponse.json({ error: 'Subtitle file too large' }, { status: 413 });
      }

      const fileName = dlJson.file_name || 'subtitles.srt';
      return NextResponse.json({
        title: body.title || fileName.replace(/\.srt$/i, ''),
        fileName,
        srtText,
        remaining: dlJson.remaining,
      });
    }

    return NextResponse.json({ error: 'Unsupported subtitle provider' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to download subtitle';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
