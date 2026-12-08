import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  generateSampleCsv,
  generateSampleOfx,
  type SamplePersonaId,
} from '../data/samples';
import { parseStatementFile } from '../ingest';
import { formatShortDate, formatSignedCurrency } from '../state/format';
import type { ImportOptions } from '../state/useTideLine';
import type { AddTransactionsResult } from '../types/contracts';
import type {
  CsvColumnMapping,
  ImportedTransactionDraft,
  IsoDate,
  ParsedImportPreview,
} from '../types/domain';

interface ImportModalProps {
  open: boolean;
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
  onClose,
  existingFingerprints,
  activePersona,
  referenceDate,
  currentBalance,
  currency,
  onCommitImport,
}: ImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawContent, setRawContent] = useState<string | null>(null);
  const [mappingOverride, setMappingOverride] = useState<CsvColumnMapping | undefined>(
    undefined,
  );
  const [rerunDetection, setRerunDetection] = useState(true);
  const [updateBalance, setUpdateBalance] = useState(false);
  const [balanceInput, setBalanceInput] = useState(String(currentBalance));
  const [isImporting, setIsImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const personaId: SamplePersonaId = activePersona === 'sam' ? 'sam' : 'alex';

  useEffect(() => {
    if (open) {
      setBalanceInput(String(currentBalance));
      setErrorMsg(null);
    }
  }, [open, currentBalance]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const preview: ParsedImportPreview | null = useMemo(() => {
    if (!fileName || rawContent === null) return null;
    try {
      return parseStatementFile(
        fileName,
        rawContent,
        existingFingerprints,
        mappingOverride,
      );
    } catch (err) {
      console.error('Parse failed:', err);
      return null;
    }
  }, [fileName, rawContent, existingFingerprints, mappingOverride]);

  const effectiveMapping: CsvColumnMapping | null =
    mappingOverride ?? preview?.suggestedMapping ?? null;

  const columnOptions = useMemo(() => {
    if (!preview) return [];
    const maxCols = Math.max(
      preview.headers.length,
      ...preview.sampleRows.map((r) => r.length),
    );
    return Array.from({ length: maxCols }, (_, idx) => ({
      index: idx,
      label: preview.headers[idx]
        ? `${idx + 1}. ${preview.headers[idx]}`
        : `Column ${idx + 1}`,
    }));
  }, [preview]);

  if (!open) return null;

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
    if (!preview) return;
    setIsImporting(true);
    setErrorMsg(null);
    try {
      const parsedBalance = Number.parseFloat(balanceInput);
      await onCommitImport(preview.transactions, {
        rerunDetection,
        newStartingBalance:
          updateBalance && Number.isFinite(parsedBalance) ? parsedBalance : undefined,
      });
      setFileName(null);
      setRawContent(null);
      setMappingOverride(undefined);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="import-modal-title"
              className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50"
            >
              Import Bank Statement (CSV / OFX / QFX)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Parsed 100% locally in your browser with automatic overlap deduplication.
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

        {/* Modal Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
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

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Live Parsed Preview & Interactive CSV Column Mapper */}
          {preview && (
            <div className="space-y-4">
              {/* Exact Deduplication Summary Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/90 bg-stone-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/70">
                <div className="flex items-center gap-2 text-xs">
                  <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {preview.format.toUpperCase()} Parsed:
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {preview.newCount} new transaction{preview.newCount === 1 ? '' : 's'}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {preview.duplicateCount} duplicate{preview.duplicateCount === 1 ? '' : 's'} skipped
                  </span>
                </div>
                <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {preview.transactions.length} total parsed rows
                </span>
              </div>

              {preview.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-300">
                  {preview.warnings.slice(0, 3).map((w, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Interactive CSV Column Mapper */}
              {preview.format === 'csv' && effectiveMapping && (
                <div className="rounded-xl border border-stone-200/90 bg-white p-4 dark:border-slate-800 dark:bg-[#131c2e]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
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
                      Invert sign (flip debits & credits)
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
                      {preview.transactions.slice(0, 5).map((tx, idx) => {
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
                                {formatSignedCurrency(tx.amount, currency, { decimals: 2 })}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {preview.transactions.length === 0 && (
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

              {/* Post-Import Options */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200/80 bg-stone-50/60 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/40">
                <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={rerunDetection}
                    onChange={(e) => setRerunDetection(e.target.checked)}
                    className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                  />
                  Re-run Recurring & Price-Hike Detection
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
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-stone-100 bg-stone-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900/60">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!preview || preview.transactions.length === 0 || isImporting}
            onClick={handleCommit}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            {isImporting
              ? 'Importing…'
              : preview
                ? `Import ${preview.newCount} New Transaction${preview.newCount === 1 ? '' : 's'}`
                : 'Select a File to Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
