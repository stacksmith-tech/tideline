import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eraser,
  FileSpreadsheet,
  Lock,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  generateSampleCsv,
  generateSampleOfx,
  type SamplePersonaId,
} from '../data/samples';
import {
  getSamplePastedBankText,
  parsePastedBankText,
  parseStatementFile,
  type PastedBankPreview,
} from '../ingest';
import {
  formatShortDate,
  formatSignedCurrency,
  getCategoryTone,
} from '../state/format';
import type { ImportOptions } from '../state/useTideLine';
import type { AddTransactionsResult } from '../types/contracts';
import type {
  CsvColumnMapping,
  ImportedTransactionDraft,
  IsoDate,
  ParsedImportPreview,
} from '../types/domain';

export type ImportModalTab = 'paste' | 'file';

interface ImportModalProps {
  open: boolean;
  initialTab?: ImportModalTab;
  onClose: () => void;
  existingFingerprints: ReadonlySet<string>;
  activePersona: string | null;
  referenceDate: IsoDate;
  currentBalance: number;
  currency: string;
  onCommitImport: (
    drafts: readonly ImportedTransactionDraft[],
    options: ImportOptions,
  ) => Promise<AddTransactionsResult>;
}

const LAYOUT_LABELS: Record<PastedBankPreview['detectedLayout'], string> = {
  table: 'Table detected',
  multiline: 'Multi-line bank list detected',
  grouped: 'Date-grouped list detected',
  mixed: 'Mixed bank layout detected',
  empty: 'Waiting for paste',
};

function triggerFileDownload(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ImportModal({
  open,
  initialTab = 'paste',
  onClose,
  existingFingerprints,
  activePersona,
  referenceDate,
  currentBalance,
  currency,
  onCommitImport,
}: ImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<ImportModalTab>(initialTab);

  // Paste tab state
  const [pastedText, setPastedText] = useState('');
  const [pasteInvertSign, setPasteInvertSign] = useState(false);
  const [treatUnsignedAsExpense, setTreatUnsignedAsExpense] = useState(true);

  // File upload tab state
  const [draggingOver, setDraggingOver] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawContent, setRawContent] = useState<string | null>(null);
  const [mappingOverride, setMappingOverride] = useState<CsvColumnMapping | undefined>(
    undefined,
  );

  // Shared post-import options
  const [rerunDetection, setRerunDetection] = useState(true);
  const [updateBalance, setUpdateBalance] = useState(false);
  const [balanceInput, setBalanceInput] = useState(String(currentBalance));
  const [isImporting, setIsImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const personaId: SamplePersonaId = activePersona === 'sam' ? 'sam' : 'alex';

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setBalanceInput(String(currentBalance));
      setErrorMsg(null);
    }
  }, [open, initialTab, currentBalance]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const pastePreview: PastedBankPreview | null = useMemo(() => {
    if (!pastedText.trim()) return null;
    try {
      return parsePastedBankText(pastedText, existingFingerprints, {
        invertSign: pasteInvertSign,
        treatUnsignedAsExpense,
        referenceDate,
      });
    } catch (err) {
      console.error('Paste parse failed:', err);
      return null;
    }
  }, [
    pastedText,
    existingFingerprints,
    pasteInvertSign,
    treatUnsignedAsExpense,
    referenceDate,
  ]);

  const filePreview: ParsedImportPreview | null = useMemo(() => {
    if (!fileName || rawContent === null) return null;
    try {
      return parseStatementFile(
        fileName,
        rawContent,
        existingFingerprints,
        mappingOverride,
      );
    } catch (err) {
      console.error('File parse failed:', err);
      return null;
    }
  }, [fileName, rawContent, existingFingerprints, mappingOverride]);

  const effectiveMapping: CsvColumnMapping | null =
    mappingOverride ?? filePreview?.suggestedMapping ?? null;

  const columnOptions = useMemo(() => {
    if (!filePreview) return [];
    const maxCols = Math.max(
      filePreview.headers.length,
      ...filePreview.sampleRows.map((r) => r.length),
    );
    return Array.from({ length: maxCols }, (_, idx) => ({
      index: idx,
      label: filePreview.headers[idx]
        ? `${idx + 1}. ${filePreview.headers[idx]}`
        : `Column ${idx + 1}`,
    }));
  }, [filePreview]);

  if (!open) return null;

  const activeTransactions: ImportedTransactionDraft[] =
    activeTab === 'paste'
      ? pastePreview?.transactions ?? []
      : filePreview?.transactions ?? [];
  const activeNewCount =
    activeTab === 'paste'
      ? pastePreview?.newCount ?? 0
      : filePreview?.newCount ?? 0;

  const loadFileText = (name: string, text: string) => {
    setErrorMsg(null);
    setFileName(name);
    setRawContent(text);
    setMappingOverride(undefined);
  };

  const handleSelectedFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadFileText(file.name, reader.result);
      }
    };
    reader.onerror = () => {
      setErrorMsg('Could not read the selected file.');
    };
    reader.readAsText(file);
  };

  const handleTrySamplePaste = () => {
    setErrorMsg(null);
    setPastedText(getSamplePastedBankText(referenceDate));
  };

  const handleTestOverlapImport = () => {
    const sample = generateSampleCsv(personaId, referenceDate, 'overlap');
    loadFileText(sample.fileName, sample.content);
  };

  const handleDownloadSampleCsv = () => {
    const sample = generateSampleCsv(personaId, referenceDate, 'overlap');
    triggerFileDownload(sample.fileName, sample.content, sample.mimeType);
  };

  const handleDownloadSampleOfx = () => {
    const sample = generateSampleOfx(personaId, referenceDate, 'overlap');
    triggerFileDownload(sample.fileName, sample.content, sample.mimeType);
  };

  const updateMapping = (patch: Partial<CsvColumnMapping>) => {
    if (!effectiveMapping) return;
    setMappingOverride({ ...effectiveMapping, ...patch });
  };

  const handleCommit = async () => {
    if (activeTransactions.length === 0) return;
    setIsImporting(true);
    setErrorMsg(null);
    try {
      const parsedBalance = Number.parseFloat(balanceInput);
      await onCommitImport(activeTransactions, {
        rerunDetection,
        newStartingBalance:
          updateBalance && Number.isFinite(parsedBalance) ? parsedBalance : undefined,
      });
      if (activeTab === 'paste') {
        setPastedText('');
      } else {
        setFileName(null);
        setRawContent(null);
        setMappingOverride(undefined);
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to import transactions.',
      );
    } finally {
      setIsImporting(false);
    }
  };

  const isSplitAmount =
    effectiveMapping !== null &&
    effectiveMapping.amountCol === null &&
    (effectiveMapping.debitCol !== null || effectiveMapping.creditCol !== null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />
        {/* Modal Header + Segmented Tabs */}
        <div className="border-b border-stone-100 px-6 pt-4 pb-3.5 dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="import-modal-title"
                className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50"
              >
                Import Transactions
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Paste straight off any bank page or drop a CSV/OFX file — parsed 100% locally.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Close import modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Segmented Mode Switcher */}
          <div
            className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl border border-stone-200/80 bg-stone-100/80 p-1 dark:border-slate-800 dark:bg-slate-900/90"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'paste'}
              onClick={() => {
                setActiveTab('paste');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                activeTab === 'paste'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Paste from Bank</span>
              <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/70 dark:text-teal-300">
                Fastest
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'file'}
              onClick={() => {
                setActiveTab('file');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                activeTab === 'file'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload CSV / OFX</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 1: PASTE FROM BANK PAGE                                    */}
          {/* ============================================================== */}
          {activeTab === 'paste' && (
            <div className="space-y-4">
              {/* 3-Step Visual Tip Strip */}
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-teal-200/70 bg-teal-50/55 p-3.5 text-xs sm:grid-cols-3 dark:border-teal-900/60 dark:bg-teal-950/25">
                <div className="flex items-start gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">
                    1
                  </span>
                  <span className="text-slate-700 dark:text-slate-200">
                    Open your bank website (Chase, BofA, Capital One, Ally, Amex…)
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">
                    2
                  </span>
                  <span className="text-slate-700 dark:text-slate-200">
                    Highlight &amp; copy recent transactions (<kbd className="rounded bg-white/80 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">Ctrl+C</kbd>)
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">
                    3
                  </span>
                  <span className="inline-flex items-start gap-1 text-slate-700 dark:text-slate-200">
                    <span>Paste below — 100% local, never uploaded</span>
                  </span>
                </div>
              </div>

              {/* Paste Input Area + Sample / Clear Actions */}
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="bank-paste-textarea"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <Lock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    Paste Copied Bank Activity
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTrySamplePaste}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white shadow-2xs transition hover:bg-teal-700"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Try Sample Bank Paste
                    </button>
                    {pastedText && (
                      <button
                        type="button"
                        onClick={() => setPastedText('')}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  id="bank-paste-textarea"
                  rows={6}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder={`Paste copied rows straight from your bank page, e.g.:\nDec 01, 2026\tOAKWOOD APTS RENT\t-$1,850.00\t$2,080.00\nDec 02, 2026\tTRADER JOES #104\t-$84.20\t$1,995.80`}
                  className="w-full rounded-xl border border-stone-200/90 bg-stone-50/70 p-3 font-mono text-xs leading-relaxed text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-100 dark:placeholder:text-slate-500"
                />

                {/* Live Sign Controls */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={pasteInvertSign}
                        onChange={(e) => setPasteInvertSign(e.target.checked)}
                        className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>Flip +/− signs</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={treatUnsignedAsExpense}
                        onChange={(e) =>
                          setTreatUnsignedAsExpense(e.target.checked)
                        }
                        className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>Treat unsigned as expenses</span>
                    </label>
                  </div>

                  {pastePreview && pastePreview.detectedLayout !== 'empty' && (
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-teal-200/80 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-300">
                        {LAYOUT_LABELS[pastePreview.detectedLayout]}
                      </span>
                      {pastePreview.ignoredLineCount > 0 && (
                        <span className="text-[11px] tabular-nums text-slate-400">
                          {pastePreview.ignoredLineCount} header/noise line
                          {pastePreview.ignoredLineCount === 1 ? '' : 's'} skipped
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Live Parsed Paste Preview */}
              {pastePreview && (
                <div className="space-y-3">
                  {/* Dedupe Summary */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/90 bg-stone-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Ready to import:
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                        {pastePreview.newCount} new
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {pastePreview.duplicateCount} duplicate
                        {pastePreview.duplicateCount === 1 ? '' : 's'} skipped
                      </span>
                    </div>
                    <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {pastePreview.transactions.length} parsed transaction
                      {pastePreview.transactions.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  {pastePreview.warnings.length > 0 && (
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-300">
                      {pastePreview.warnings.slice(0, 3).map((w, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Preview Table */}
                  <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200/80 bg-stone-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900/70">
                          <th className="py-2 pl-3 pr-2">Date</th>
                          <th className="py-2 px-2">Cleaned Merchant</th>
                          <th className="py-2 px-2">Category</th>
                          <th className="py-2 px-2">Status</th>
                          <th className="py-2 pl-2 pr-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 bg-white dark:divide-slate-800/80 dark:bg-[#0f1623]">
                        {pastePreview.transactions.slice(0, 10).map((tx, idx) => {
                          const isDup = existingFingerprints.has(tx.fingerprint);
                          return (
                            <tr
                              key={`${tx.fingerprint}-${idx}`}
                              className={isDup ? 'opacity-55' : ''}
                            >
                              <td className="py-2 pl-3 pr-2 font-mono text-[11px] tabular-nums text-slate-500">
                                {formatShortDate(tx.date)}
                              </td>
                              <td className="py-2 px-2">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {tx.merchant}
                                </div>
                                {tx.rawDescription &&
                                  tx.rawDescription !== tx.merchant && (
                                    <div className="max-w-[220px] truncate font-mono text-[10px] text-slate-400">
                                      {tx.rawDescription}
                                    </div>
                                  )}
                              </td>
                              <td className="py-2 px-2">
                                <span
                                  className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${getCategoryTone(tx.category)}`}
                                >
                                  {tx.category}
                                </span>
                              </td>
                              <td className="py-2 px-2">
                                {isDup ? (
                                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                    Duplicate
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/70 dark:text-teal-300">
                                    New
                                  </span>
                                )}
                              </td>
                              <td className="py-2 pl-2 pr-3 text-right font-mono font-semibold tabular-nums">
                                <span
                                  className={
                                    tx.amount >= 0
                                      ? 'text-teal-700 dark:text-teal-400'
                                      : 'text-slate-900 dark:text-slate-100'
                                  }
                                >
                                  {formatSignedCurrency(tx.amount, currency, {
                                    decimals: 2,
                                  })}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                        {pastePreview.transactions.length === 0 && (
                          <tr>
                            <td
                              colSpan={5}
                              className="py-6 text-center text-xs text-slate-400"
                            >
                              No transactions recognized yet. Try including the date, description, and amount columns when copying.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    {pastePreview.transactions.length > 10 && (
                      <div className="border-t border-stone-100 bg-stone-50/60 px-3 py-1.5 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                        Showing first 10 of {pastePreview.transactions.length} parsed transactions
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: UPLOAD CSV / OFX                                        */}
          {/* ============================================================== */}
          {activeTab === 'file' && (
            <div className="space-y-4">
              {/* Quick Sample & Demo Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-teal-200/70 bg-teal-50/60 px-4 py-3 dark:border-teal-900/60 dark:bg-teal-950/30">
                <div className="flex items-center gap-2 text-xs text-teal-900 dark:text-teal-200">
                  <Sparkles className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <span>Want to test smart deduplication right away?</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTestOverlapImport}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-teal-700"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Test Overlap Import Now
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-300/80 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-800 transition hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Sample CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSampleOfx}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-300/80 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-800 transition hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Sample OFX
                  </button>
                </div>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingOver(true);
                }}
                onDragLeave={() => setDraggingOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingOver(false);
                  handleSelectedFile(e.dataTransfer.files[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition ${
                  draggingOver
                    ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40'
                    : 'border-stone-200 bg-stone-50/60 hover:border-stone-300 hover:bg-stone-50 dark:border-slate-700/80 dark:bg-slate-900/40 dark:hover:border-slate-600'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.ofx,.qfx,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    handleSelectedFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <Upload className="h-6 w-6 text-slate-400" />
                <p className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {fileName
                    ? `Loaded: ${fileName} (click or drop to replace)`
                    : 'Drop a bank .CSV, .OFX, or .QFX file here, or click to browse'}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Works with Chase, Mercury, Amex, Capital One, Bank of America, and standard OFX/QFX exports.
                </p>
              </div>

              {/* Live Parsed Preview & Interactive CSV Column Mapper */}
              {filePreview && (
                <div className="space-y-4">
                  {/* Exact Deduplication Summary Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/90 bg-stone-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="flex items-center gap-2 text-xs">
                      <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {filePreview.format.toUpperCase()} Parsed:
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                        {filePreview.newCount} new transaction
                        {filePreview.newCount === 1 ? '' : 's'}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {filePreview.duplicateCount} duplicate
                        {filePreview.duplicateCount === 1 ? '' : 's'} skipped
                      </span>
                    </div>
                    <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {filePreview.transactions.length} total parsed rows
                    </span>
                  </div>

                  {filePreview.warnings.length > 0 && (
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-300">
                      {filePreview.warnings.slice(0, 3).map((w, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Interactive CSV Column Mapper */}
                  {filePreview.format === 'csv' && effectiveMapping && (
                    <div className="rounded-xl border border-stone-200/90 bg-white p-4 dark:border-slate-800 dark:bg-[#131c2e]">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          CSV Column Mapping
                        </h3>
                        <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
                          <button
                            type="button"
                            onClick={() =>
                              updateMapping({
                                amountCol: effectiveMapping.amountCol ?? 2,
                                debitCol: null,
                                creditCol: null,
                              })
                            }
                            className={`rounded-md px-2 py-0.5 font-medium transition ${
                              !isSplitAmount
                                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                                : 'text-slate-500'
                            }`}
                          >
                            Single Amount
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateMapping({
                                amountCol: null,
                                debitCol: effectiveMapping.debitCol ?? 2,
                                creditCol:
                                  effectiveMapping.creditCol ??
                                  Math.min(Math.max(0, columnOptions.length - 1), 3),
                              })
                            }
                            className={`rounded-md px-2 py-0.5 font-medium transition ${
                              isSplitAmount
                                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                                : 'text-slate-500'
                            }`}
                          >
                            Split Debit / Credit
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div>
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Date Column
                          </label>
                          <select
                            value={effectiveMapping.dateCol}
                            onChange={(e) =>
                              updateMapping({ dateCol: Number(e.target.value) })
                            }
                            className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          >
                            {columnOptions.map((c) => (
                              <option key={c.index} value={c.index}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Description Column
                          </label>
                          <select
                            value={effectiveMapping.descriptionCol}
                            onChange={(e) =>
                              updateMapping({ descriptionCol: Number(e.target.value) })
                            }
                            className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          >
                            {columnOptions.map((c) => (
                              <option key={c.index} value={c.index}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {!isSplitAmount ? (
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              Amount Column
                            </label>
                            <select
                              value={effectiveMapping.amountCol ?? 0}
                              onChange={(e) =>
                                updateMapping({ amountCol: Number(e.target.value) })
                              }
                              className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            >
                              {columnOptions.map((c) => (
                                <option key={c.index} value={c.index}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Debit Col
                              </label>
                              <select
                                value={effectiveMapping.debitCol ?? 0}
                                onChange={(e) =>
                                  updateMapping({ debitCol: Number(e.target.value) })
                                }
                                className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-1.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              >
                                {columnOptions.map((c) => (
                                  <option key={c.index} value={c.index}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Credit Col
                              </label>
                              <select
                                value={effectiveMapping.creditCol ?? 0}
                                onChange={(e) =>
                                  updateMapping({ creditCol: Number(e.target.value) })
                                }
                                className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-1.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              >
                                {columnOptions.map((c) => (
                                  <option key={c.index} value={c.index}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-slate-600 dark:text-slate-300">
                        <label className="inline-flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={effectiveMapping.hasHeader}
                            onChange={(e) =>
                              updateMapping({ hasHeader: e.target.checked })
                            }
                            className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                          />
                          First row is header
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={effectiveMapping.invertSign}
                            onChange={(e) =>
                              updateMapping({ invertSign: e.target.checked })
                            }
                            className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                          />
                          Invert sign (flip debits &amp; credits)
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Live 5-Row Parsed Preview Table */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span>Live Preview (first 5 parsed rows)</span>
                      <span>Status checked against local SQLite fingerprints</span>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-stone-200/80 bg-stone-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900/70">
                            <th className="py-2 pl-3 pr-2">Date</th>
                            <th className="py-2 px-2">Merchant</th>
                            <th className="py-2 px-2">Status</th>
                            <th className="py-2 pl-2 pr-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 bg-white dark:divide-slate-800/80 dark:bg-[#0f1623]">
                          {filePreview.transactions.slice(0, 5).map((tx, idx) => {
                            const isDup = existingFingerprints.has(tx.fingerprint);
                            return (
                              <tr
                                key={`${tx.fingerprint}-${idx}`}
                                className={isDup ? 'opacity-55' : ''}
                              >
                                <td className="py-2 pl-3 pr-2 font-mono text-[11px] tabular-nums text-slate-500">
                                  {formatShortDate(tx.date)}
                                </td>
                                <td className="py-2 px-2">
                                  <div className="font-medium text-slate-900 dark:text-slate-100">
                                    {tx.merchant}
                                  </div>
                                  <div className="max-w-xs truncate font-mono text-[10px] text-slate-400">
                                    {tx.rawDescription}
                                  </div>
                                </td>
                                <td className="py-2 px-2">
                                  {isDup ? (
                                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                      Duplicate
                                    </span>
                                  ) : (
                                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/70 dark:text-teal-300">
                                      New
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 pl-2 pr-3 text-right font-mono font-semibold tabular-nums">
                                  <span
                                    className={
                                      tx.amount >= 0
                                        ? 'text-teal-700 dark:text-teal-400'
                                        : 'text-slate-900 dark:text-slate-100'
                                    }
                                  >
                                    {formatSignedCurrency(tx.amount, currency, {
                                      decimals: 2,
                                    })}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                          {filePreview.transactions.length === 0 && (
                            <tr>
                              <td
                                colSpan={4}
                                className="py-6 text-center text-xs text-slate-400"
                              >
                                No valid transactions parsed with the current column mapping.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Shared Post-Import Options (shown once transactions are parsed) */}
          {activeTransactions.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200/80 bg-stone-50/60 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/40">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={rerunDetection}
                  onChange={(e) => setRerunDetection(e.target.checked)}
                  className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                />
                Re-run Recurring &amp; Price-Hike Detection
              </label>

              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={updateBalance}
                    onChange={(e) => setUpdateBalance(e.target.checked)}
                    className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                  />
                  Update starting balance
                </label>
                {updateBalance && (
                  <input
                    type="number"
                    step="0.01"
                    value={balanceInput}
                    onChange={(e) => setBalanceInput(e.target.value)}
                    className="w-28 rounded-lg border border-stone-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-stone-100 bg-stone-50/70 px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-3.5 dark:border-slate-800 dark:bg-slate-900/60">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={activeTransactions.length === 0 || isImporting}
            onClick={handleCommit}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            {isImporting
              ? 'Importing…'
              : activeTransactions.length > 0
                ? `Import ${activeNewCount} Transaction${activeNewCount === 1 ? '' : 's'}`
                : activeTab === 'paste'
                  ? 'Paste Activity to Import'
                  : 'Select a File to Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
