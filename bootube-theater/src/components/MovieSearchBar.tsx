import { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  Database,
  Download,
  FileUp,
  Film,
  KeyRound,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  checkDatabaseStatus,
  downloadMovieSubtitle,
  searchMovieSubtitles,
  type StoredDbKeys,
  type SubtitleMovieOption,
  type SubtitleProvider,
  type SubtitleSearchItem,
} from '../lib/subtitleDatabase';

interface MovieSearchBarProps {
  currentTitle: string;
  dbKeys: StoredDbKeys;
  onSaveDbKeys: (next: StoredDbKeys) => void;
  onSelectLoadedSrt: (srtText: string, movieTitle: string, sourceLabel: string) => void;
  onSelectDemoScene: () => void;
  onTriggerUploadSrt: () => void;
}

export function MovieSearchBar({
  currentTitle,
  dbKeys,
  onSaveDbKeys,
  onSelectLoadedSrt,
  onSelectDemoScene,
  onTriggerUploadSrt,
}: MovieSearchBarProps) {
  const inputId = useId();
  const listId = useId();
  const keyInputId = useId();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [movies, setMovies] = useState<SubtitleMovieOption[]>([]);
  const [selectedSdId, setSelectedSdId] = useState<string | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleSearchItem[]>([]);
  const [needsApiKey, setNeedsApiKey] = useState(false);
  const [activeProvider, setActiveProvider] = useState<SubtitleProvider | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchRefreshCounter, setSearchRefreshCounter] = useState(0);

  const [keyProviderDraft, setKeyProviderDraft] = useState<SubtitleProvider>(
    dbKeys.preferredProvider === 'opensubtitles' ? 'opensubtitles' : 'subdl',
  );
  const [keyDraft, setKeyDraft] = useState('');

  // Close dropdown on outside tap or Escape
  useEffect(() => {
    if (!dropdownOpen) return;

    const handlePointerDown = (ev: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
      }
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setDropdownOpen(false);
        inputRef.current?.blur();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  // Debounced search against /api/theater/subtitles (or check status on open)
  useEffect(() => {
    const trimmed = query.trim();
    if (!dropdownOpen) return;

    const controller = new AbortController();

    if (trimmed.length < 2 && !selectedSdId) {
      setMovies([]);
      setSubtitles([]);
      setErrorMsg(null);
      setLoadingSearch(false);

      const hasLocalKey = Boolean(dbKeys.subdlKey.trim() || dbKeys.openSubtitlesKey.trim());
      if (hasLocalKey) {
        setNeedsApiKey(false);
        return;
      }

      void checkDatabaseStatus(dbKeys, controller.signal)
        .then((status) => {
          setNeedsApiKey(!status.configured);
        })
        .catch(() => {
          // Ignore status failure in offline/static preview
        });

      return () => {
        controller.abort();
      };
    }

    const timer = window.setTimeout(async () => {
      setLoadingSearch(true);
      setErrorMsg(null);
      try {
        const res = await searchMovieSubtitles(trimmed, dbKeys, {
          sdId: selectedSdId ?? undefined,
          signal: controller.signal,
        });
        setNeedsApiKey(Boolean(res.needsApiKey));
        setActiveProvider(res.provider);
        if (!selectedSdId) {
          setMovies(res.movies ?? []);
        }
        setSubtitles(res.subtitles ?? []);
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        setLoadingSearch(false);
      }
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, selectedSdId, dropdownOpen, dbKeys, searchRefreshCounter]);

  const handleSaveInlineKey = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = keyDraft.trim();
    if (!cleaned) return;
    const nextKeys: StoredDbKeys = {
      preferredProvider: keyProviderDraft,
      subdlKey: keyProviderDraft === 'subdl' ? cleaned : dbKeys.subdlKey,
      openSubtitlesKey: keyProviderDraft === 'opensubtitles' ? cleaned : dbKeys.openSubtitlesKey,
    };
    onSaveDbKeys(nextKeys);
    setKeyDraft('');
    setNeedsApiKey(false);
    setSearchRefreshCounter((c) => c + 1);
  };

  const handlePickSubtitle = async (item: SubtitleSearchItem) => {
    setDownloadingId(item.id);
    setErrorMsg(null);
    try {
      const payload = await downloadMovieSubtitle(item, dbKeys);
      onSelectLoadedSrt(payload.srtText, payload.title, `${item.provider.toUpperCase()} (${payload.fileName})`);
      setDropdownOpen(false);
      setQuery('');
      setSelectedSdId(null);
      inputRef.current?.blur();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load subtitle.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDropdownOpen(true);
    setSelectedSdId(null);
    setSearchRefreshCounter((c) => c + 1);
  };

  const showDemoOption =
    query.trim().length === 0 ||
    'demo scene midnight vault'.includes(query.trim().toLowerCase());

  const hasUpperSection =
    loadingSearch ||
    Boolean(errorMsg) ||
    needsApiKey ||
    movies.length > 1 ||
    subtitles.length > 0 ||
    query.trim().length >= 2;

  return (
    <div ref={containerRef} className="bt-shell relative mt-2">
      <search>
        <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#60a5fa]"
              aria-hidden="true"
            />
            <label htmlFor={inputId} className="sr-only">
              Search movie database for closed captions
            </label>
            <input
              ref={inputRef}
              id={inputId}
              name="movie-search"
              type="search"
              value={query}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
              aria-expanded={dropdownOpen}
              aria-controls={listId}
              onClick={() => setDropdownOpen(true)}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedSdId(null);
                setDropdownOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.nativeEvent.isComposing) {
                  e.preventDefault();
                }
              }}
              placeholder="Search movie title to load .SRT..."
              className="min-h-11 w-full rounded-xl border border-white/15 bg-black/45 py-2 pl-9 pr-9 text-sm text-white placeholder:text-[#8c9298] focus:border-[#4789f0]"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear movie search"
                onClick={() => {
                  setQuery('');
                  setSelectedSdId(null);
                  setMovies([]);
                  setSubtitles([]);
                  setErrorMsg(null);
                  inputRef.current?.focus();
                }}
                className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </form>
      </search>

      {/* Live region for search announcements */}
      <div aria-live="polite" className="sr-only">
        {loadingSearch
          ? 'Searching subtitle database...'
          : subtitles.length > 0
            ? `${subtitles.length} subtitle matches found.`
            : errorMsg || ''}
      </div>

      {/* Anchored Dropdown Panel */}
      {dropdownOpen && (
        <div
          id={listId}
          role="region"
          aria-label="Movie subtitle search results"
          className="bt-search-dropdown absolute left-0 right-0 z-40 mt-2 overflow-y-auto rounded-2xl border border-white/15 p-3 shadow-2xl shadow-black/90"
        >
          {/* Status / Error banner */}
          {loadingSearch && (
            <div className="flex items-center gap-2 px-2 py-2.5 text-xs text-[#60a5fa]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Searching subtitle database...</span>
            </div>
          )}

          {errorMsg && (
            <p className="mb-2 rounded-xl border border-[#fd533b]/35 bg-[#d7361f]/15 px-3 py-2 text-xs text-[#fca5a5]">
              {errorMsg}
            </p>
          )}

          {/* Setup Prompt if neither server env nor local API key is configured */}
          {needsApiKey && !loadingSearch && (
            <div className="bt-card-dark mb-2.5 space-y-2.5 p-3">
              <div className="flex items-start gap-2">
                <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#4789f0]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white">Connect Movie Subtitle Database</p>
                  <p className="mt-0.5 text-xs text-[#a0a5aa]">
                    Paste a free API key from{' '}
                    <span className="font-semibold text-[#60a5fa]">subdl.com/panel/api</span> or{' '}
                    <span className="font-semibold text-[#60a5fa]">opensubtitles.com</span> (saved on this device).
                  </p>
                </div>
              </div>

              <div className="flex gap-1.5">
                {(['subdl', 'opensubtitles'] as const).map((prov) => (
                  <button
                    key={prov}
                    type="button"
                    aria-pressed={keyProviderDraft === prov}
                    onClick={() => setKeyProviderDraft(prov)}
                    className={`min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                      keyProviderDraft === prov
                        ? 'border-[#4789f0] bg-[#4789f0]/20 text-white'
                        : 'border-white/10 bg-white/5 text-[#a0a5aa]'
                    }`}
                  >
                    {prov === 'subdl' ? 'SubDL (Free)' : 'OpenSubtitles'}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSaveInlineKey} className="flex gap-2">
                <label htmlFor={keyInputId} className="sr-only">
                  Subtitle API Key
                </label>
                <div className="relative flex-1">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8c9298]"
                    aria-hidden="true"
                  />
                  <input
                    id={keyInputId}
                    type="text"
                    value={keyDraft}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    placeholder={`Paste ${keyProviderDraft === 'subdl' ? 'SubDL' : 'OpenSubtitles'} API key...`}
                    className="min-h-10 w-full rounded-xl border border-white/15 bg-black/50 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-[#8c9298]"
                  />
                </div>
                <button
                  type="submit"
                  className="bt-primary-btn inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-semibold"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
              </form>
            </div>
          )}

          {/* Movie title disambiguation chips (when SubDL returns multiple matching films) */}
          {movies.length > 1 && (
            <div className="mb-2.5">
              <p className="mb-1.5 text-xs font-medium text-[#a0a5aa]">Select movie edition:</p>
              <div className="flex flex-wrap gap-1.5">
                {movies.map((m, idx) => {
                  const isActive = selectedSdId ? selectedSdId === m.id : idx === 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedSdId(m.id)}
                      className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors ${
                        isActive
                          ? 'border-[#4789f0] bg-[#4789f0]/20 text-white'
                          : 'border-white/10 bg-white/5 text-[#a0a5aa] hover:text-white'
                      }`}
                    >
                      <Film className="h-3.5 w-3.5 text-[#3aa5c2]" aria-hidden="true" />
                      <span>{m.year ? `${m.title} (${m.year})` : m.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Matching Subtitle Releases */}
          {subtitles.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1 text-xs text-[#8c9298]">
                <span>Matching captions ({subtitles.length})</span>
                {activeProvider && <span className="uppercase">{activeProvider}</span>}
              </div>
              {subtitles.map((item) => {
                const isBusy = downloadingId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={Boolean(downloadingId)}
                    onClick={() => void handlePickSubtitle(item)}
                    className="flex min-h-12 w-full items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-left transition-colors hover:border-[#4789f0]/70 hover:bg-white/[0.08] disabled:opacity-60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-white">
                          {item.year ? `${item.title} (${item.year})` : item.title}
                        </span>
                        <span className="rounded bg-[#4789f0]/20 px-1.5 py-0.5 text-xs font-semibold text-[#60a5fa]">
                          {item.language}
                        </span>
                        {item.hearingImpaired && (
                          <span className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-[#a0a5aa]">
                            SDH/HI
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-[#8c9298]">
                        {item.releaseName}
                      </p>
                    </div>
                    <div className="shrink-0">
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[#4789f0]" aria-hidden="true" />
                      ) : (
                        <span className="bt-primary-btn inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold">
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Load</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* No matches message */}
          {!loadingSearch && !needsApiKey && !errorMsg && query.trim().length >= 2 && subtitles.length === 0 && (
            <p className="px-2 py-2.5 text-xs text-[#a0a5aa]">
              No English .SRT matches found for “{query.trim()}”. Try another title spelling or upload a local file below.
            </p>
          )}

          {/* Quick Local Preset & Upload Actions */}
          <div
            className={`space-y-1.5 ${
              hasUpperSection ? 'mt-2.5 border-t border-white/10 pt-2.5' : ''
            }`}
          >
            {showDemoOption && (
              <button
                type="button"
                onClick={() => {
                  onSelectDemoScene();
                  setDropdownOpen(false);
                  setQuery('');
                }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-left hover:border-[#3aa5c2]/60"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Sparkles className="h-4 w-4 text-[#3aa5c2]" aria-hidden="true" />
                  <span>Demo Scene — Midnight Vault</span>
                </span>
                <span className="text-xs text-[#a0a5aa]">
                  {currentTitle.includes('Midnight Vault') ? 'Active' : 'Preset'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                onTriggerUploadSrt();
              }}
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-left hover:border-[#4789f0]/60"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-white">
                <FileUp className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
                <span>Upload Local .SRT File from Device...</span>
              </span>
              <span className="text-xs text-[#60a5fa]">Browse</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
