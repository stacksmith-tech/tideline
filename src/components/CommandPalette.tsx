import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';

export interface CommandItem {
  id: string;
  group: 'View' | 'Actions' | 'Theme & Personas';
  label: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  disabled?: boolean;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  commands: readonly CommandItem[];
}

const GROUP_ORDER: Array<CommandItem['group']> = [
  'View',
  'Actions',
  'Theme & Personas',
];

export function CommandPalette({
  open,
  onClose,
  commands,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = commands.filter((cmd) => {
      if (!q) return true;
      return (
        cmd.label.toLowerCase().includes(q) ||
        (cmd.subtitle?.toLowerCase().includes(q) ?? false) ||
        (cmd.keywords?.toLowerCase().includes(q) ?? false) ||
        cmd.group.toLowerCase().includes(q)
      );
    });
    // Order by GROUP_ORDER
    const ordered: CommandItem[] = [];
    for (const grp of GROUP_ORDER) {
      for (const item of list) {
        if (item.group === grp) ordered.push(item);
      }
    }
    return ordered;
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0,
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = filtered[activeIdx];
        if (chosen && !chosen.disabled) {
          chosen.onSelect();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  // Group filtered items while preserving flat index
  const grouped: Array<{
    group: CommandItem['group'];
    items: Array<{ item: CommandItem; flatIndex: number }>;
  }> = [];
  let cursor = 0;
  for (const grp of GROUP_ORDER) {
    const itemsInGroup: Array<{ item: CommandItem; flatIndex: number }> = [];
    while (cursor < filtered.length && filtered[cursor].group === grp) {
      itemsInGroup.push({ item: filtered[cursor], flatIndex: cursor });
      cursor += 1;
    }
    if (itemsInGroup.length > 0) {
      grouped.push({ group: grp, items: itemsInGroup });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-start sm:px-4 sm:pt-[10vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:max-h-[75vh] sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-stone-100 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or search views, actions, personas…"
            className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-stone-100 hover:text-slate-600 dark:hover:bg-slate-800"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Grouped Command List */}
        <div className="flex-1 overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No matching commands for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            grouped.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {section.group}
                </div>
                <div className="space-y-0.5">
                  {section.items.map(({ item, flatIndex }) => {
                    const isActive = flatIndex === activeIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={item.disabled}
                        onMouseEnter={() => setActiveIdx(flatIndex)}
                        onClick={() => {
                          if (!item.disabled) {
                            item.onSelect();
                            onClose();
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition ${
                          item.disabled
                            ? 'cursor-not-allowed opacity-40'
                            : isActive
                              ? 'bg-teal-50/90 text-teal-950 dark:bg-teal-950/60 dark:text-teal-100'
                              : 'text-slate-700 hover:bg-stone-50 dark:text-slate-200 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="shrink-0 text-slate-400 dark:text-slate-400">
                            {item.icon}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate font-medium">{item.label}</div>
                            {item.subtitle && (
                              <div className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.shortcut && (
                            <kbd className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                              {item.shortcut}
                            </kbd>
                          )}
                          {isActive && !item.disabled && (
                            <CornerDownLeft className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-stone-100 bg-stone-50/70 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[10px] text-slate-400 sm:pb-2 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500">
          <span>↑↓ Navigate · ↵ Run · Esc Close</span>
          <span className="font-mono">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
