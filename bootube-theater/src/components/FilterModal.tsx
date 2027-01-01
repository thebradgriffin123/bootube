import { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { DEFAULT_PROFANITY_LIST } from '../data/demoScene';

interface FilterModalProps {
  open: boolean;
  onClose: () => void;
  filterWords: string[];
  onUpdateWords: (next: string[]) => void;
  prePadMs: number;
  postPadMs: number;
  onUpdatePadding: (preMs: number, postMs: number) => void;
  revealWords: boolean;
  onToggleRevealWords: (reveal: boolean) => void;
}

export function FilterModal({
  open,
  onClose,
  filterWords,
  onUpdateWords,
  prePadMs,
  postPadMs,
  onUpdatePadding,
  revealWords,
  onToggleRevealWords,
}: FilterModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const addInputId = useId();
  const searchInputId = useId();
  const prePadId = useId();
  const postPadId = useId();

  const [newWord, setNewWord] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleAddWord = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newWord.trim().toLowerCase();
    if (!cleaned) return;
    if (!filterWords.includes(cleaned)) {
      onUpdateWords([cleaned, ...filterWords]);
    }
    setNewWord('');
  };

  const handleRemoveWord = (target: string) => {
    onUpdateWords(filterWords.filter((w) => w !== target));
  };

  const handleResetDefaults = () => {
    onUpdateWords([...DEFAULT_PROFANITY_LIST]);
  };

  const visibleWords = searchQuery.trim()
    ? filterWords.filter((w) => w.includes(searchQuery.trim().toLowerCase()))
    : filterWords;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="bt-dialog shadow-2xl shadow-black"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <h2 id={titleId} className="text-base font-semibold text-white">
              Censored words
            </h2>
            <span className="rounded-full bg-[#4789f0]/15 px-2.5 py-0.5 text-xs font-semibold text-[#4789f0]">
              {filterWords.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close censored words"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/80 hover:bg-white/10"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-4">
          {/* Sub-cue padding controls */}
          <section className="bt-card p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-white">
                Mute Buffer Padding
              </span>
              <span className="tabular-clock text-xs font-semibold text-[#4789f0]">
                -{prePadMs}ms / +{postPadMs}ms
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs text-[#a0a5aa]">
                  <label htmlFor={prePadId}>Before word</label>
                  <span className="tabular-clock font-semibold text-[#4789f0]">{prePadMs} ms</span>
                </div>
                <input
                  id={prePadId}
                  type="range"
                  min={0}
                  max={600}
                  step={25}
                  value={prePadMs}
                  onChange={(e) => onUpdatePadding(Number(e.target.value), postPadMs)}
                  className="bt-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-[#a0a5aa]">
                  <label htmlFor={postPadId}>After word</label>
                  <span className="tabular-clock font-semibold text-[#4789f0]">{postPadMs} ms</span>
                </div>
                <input
                  id={postPadId}
                  type="range"
                  min={0}
                  max={600}
                  step={25}
                  value={postPadMs}
                  onChange={(e) => onUpdatePadding(prePadMs, Number(e.target.value))}
                  className="bt-range"
                />
              </div>
            </div>
          </section>

          {/* Script masking toggle */}
          <div className="bt-card flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-white">Reveal words in script</p>
              <p className="text-xs text-[#8c9298]">Keep redacted to hide profanity when glancing</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={revealWords}
              onClick={() => onToggleRevealWords(!revealWords)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                revealWords
                  ? 'border-[#fd533b]/50 bg-[#d7361f]/20 text-[#fd533b]'
                  : 'border-[#4789f0]/40 bg-[#4789f0]/15 text-[#60a5fa]'
              }`}
            >
              {revealWords ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
              <span>{revealWords ? 'Visible' : 'Redacted'}</span>
            </button>
          </div>

          {/* Add word form */}
          <form onSubmit={handleAddWord} className="flex gap-2">
            <div className="flex-1">
              <label htmlFor={addInputId} className="sr-only">
                Add custom word or phrase
              </label>
              <input
                id={addInputId}
                type="text"
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                placeholder="Add custom word..."
                className="w-full rounded-xl border border-white/20 bg-black/30 px-3.5 py-2.5 text-sm text-white placeholder:text-[#8c9298]"
              />
            </div>
            <button
              type="submit"
              className="bt-primary-btn inline-flex min-h-[46px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add</span>
            </button>
          </form>

          {/* Search & Reset bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8c9298]" aria-hidden="true" />
              <label htmlFor={searchInputId} className="sr-only">
                Search filter words
              </label>
              <input
                id={searchInputId}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search list..."
                className="w-full rounded-xl border border-white/10 bg-black/25 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-[#8c9298]"
              />
            </div>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 text-xs font-semibold text-white/90 hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restore defaults</span>
            </button>
          </div>

          {/* Word items list matching BooTube extension .word-item */}
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label="Filtered profanity terms">
            {visibleWords.map((word) => (
              <li
                key={word}
                className="flex min-h-[46px] items-center justify-between rounded-xl border border-white/[0.04] bg-white/[0.05] px-3.5 py-1.5"
              >
                <span className="text-sm font-normal tracking-wide text-white">{word}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveWord(word)}
                  aria-label={`Remove ${word}`}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-white/55 hover:bg-[#d7361f]/20 hover:text-[#fd533b]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </dialog>
  );
}
