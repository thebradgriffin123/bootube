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
      className="theater-dialog shadow-2xl shadow-black"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="flex max-h-[85dvh] flex-col bg-[#060403]">
        <div className="flex items-center justify-between border-b border-amber-950/60 px-4 py-3">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-amber-400">
              Filter Words &amp; Cue Padding
            </h2>
            <p className="text-xs text-stone-400">
              {filterWords.length} active terms • Stored locally on device
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close filter settings"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-amber-950/70 bg-black text-amber-500 hover:border-amber-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-4">
          {/* Sub-cue padding controls */}
          <section className="rounded-xl border border-amber-950/60 bg-black p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-500">
                Word Mask Envelope Padding
              </span>
              <span className="tabular-clock text-xs text-stone-400">
                -{prePadMs}ms / +{postPadMs}ms
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs text-stone-300">
                  <label htmlFor={prePadId}>Pre-Word Lead Pad</label>
                  <span className="tabular-clock text-amber-400">{prePadMs} ms</span>
                </div>
                <input
                  id={prePadId}
                  type="range"
                  min={0}
                  max={600}
                  step={25}
                  value={prePadMs}
                  onChange={(e) => onUpdatePadding(Number(e.target.value), postPadMs)}
                  className="theater-slider"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-stone-300">
                  <label htmlFor={postPadId}>Post-Word Tail Pad</label>
                  <span className="tabular-clock text-amber-400">{postPadMs} ms</span>
                </div>
                <input
                  id={postPadId}
                  type="range"
                  min={0}
                  max={600}
                  step={25}
                  value={postPadMs}
                  onChange={(e) => onUpdatePadding(prePadMs, Number(e.target.value))}
                  className="theater-slider"
                />
              </div>
            </div>
          </section>

          {/* Script masking toggle */}
          <div className="flex items-center justify-between rounded-xl border border-amber-950/60 bg-black px-3 py-2.5">
            <div>
              <p className="text-sm font-medium text-stone-200">Reveal Unmasked Words</p>
              <p className="text-xs text-stone-400">Keep off in the theater to redact script spoilers</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={revealWords}
              onClick={() => onToggleRevealWords(!revealWords)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
                revealWords
                  ? 'border-red-800 bg-red-950/40 text-red-300'
                  : 'border-amber-900/70 bg-amber-950/20 text-amber-400'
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
                placeholder="Add custom word or phrase..."
                className="w-full rounded-lg border border-amber-900/70 bg-black px-3 py-2 text-sm text-stone-100 placeholder:text-stone-500"
              />
            </div>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-amber-700 bg-amber-950/50 px-3.5 text-sm font-medium text-amber-300 hover:bg-amber-900/40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add</span>
            </button>
          </form>

          {/* Search & Reset bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" aria-hidden="true" />
              <label htmlFor={searchInputId} className="sr-only">
                Search filter words
              </label>
              <input
                id={searchInputId}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter list..."
                className="w-full rounded-lg border border-stone-800 bg-black py-2 pl-9 pr-3 text-sm text-stone-200 placeholder:text-stone-500"
              />
            </div>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-stone-800 bg-black px-3 text-xs font-medium text-stone-300 hover:border-amber-800 hover:text-amber-400"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Defaults</span>
            </button>
          </div>

          {/* Word chips list */}
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label="Filtered profanity terms">
            {visibleWords.map((word) => (
              <li
                key={word}
                className="flex items-center justify-between rounded-lg border border-stone-800/90 bg-black px-3 py-1.5"
              >
                <span className="text-sm font-mono text-stone-200">{word}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveWord(word)}
                  aria-label={`Remove ${word}`}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md text-stone-400 hover:bg-red-950/40 hover:text-red-400"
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
