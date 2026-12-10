import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { todayIso } from '../data/samples';
import type { BackupEnvelope, FullAppState } from '../types/domain';

interface BackupModalProps {
  open: boolean;
  onClose: () => void;
  onExportBackup: (passphrase: string) => Promise<BackupEnvelope>;
  onRestoreBackup: (
    envelope: BackupEnvelope | string,
    passphrase: string,
  ) => Promise<FullAppState>;
}

type BackupTab = 'export' | 'restore';

export function BackupModal({
  open,
  onClose,
  onExportBackup,
  onRestoreBackup,
}: BackupModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<BackupTab>('export');
  const [showPass, setShowPass] = useState(false);

  // Export state
  const [exportPass, setExportPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [exportBusy, setExportBusy] = useState(false);

  // Restore state
  const [restoreFileName, setRestoreFileName] = useState<string | null>(null);
  const [restoreRaw, setRestoreRaw] = useState<string | null>(null);
  const [restorePass, setRestorePass] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (exportPass.length < 6) {
      setError('Please choose a passphrase of at least 6 characters.');
      return;
    }
    if (exportPass !== confirmPass) {
      setError('Passphrases do not match.');
      return;
    }

    setExportBusy(true);
    try {
      const envelope = await onExportBackup(exportPass);
      const fileName = `tideline-backup-${todayIso()}.tideline.enc`;
      const blob = new Blob([JSON.stringify(envelope, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setExportPass('');
      setConfirmPass('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create encrypted backup.',
      );
    } finally {
      setExportBusy(false);
    }
  };

  const handlePickRestoreFile = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRestoreFileName(file.name);
        setRestoreRaw(reader.result);
      }
    };
    reader.onerror = () => setError('Could not read the backup file.');
    reader.readAsText(file);
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!restoreRaw) {
      setError('Please select a .tideline.enc backup file first.');
      return;
    }
    if (!restorePass) {
      setError('Please enter your backup passphrase.');
      return;
    }

    setRestoreBusy(true);
    try {
      await onRestoreBackup(restoreRaw, restorePass);
      setRestorePass('');
      setRestoreRaw(null);
      setRestoreFileName(null);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Decryption failed — please check your passphrase and backup file.',
      );
    } finally {
      setRestoreBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="backup-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-50"
              >
                Encrypted Local Backup
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                PBKDF2-SHA256 + AES-256-GCM via Web Crypto
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close backup modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="border-b border-stone-100 px-5 pt-3 dark:border-slate-800">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100/80 p-1 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => {
                setTab('export');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                tab === 'export'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <Download className="h-3.5 w-3.5" />
              Export Backup
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('restore');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                tab === 'restore'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Restore Backup
            </button>
          </div>
        </div>

        <div className="px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'export' ? (
            <form onSubmit={handleExport} className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-teal-200/70 bg-teal-50/55 p-3 text-[11px] leading-relaxed text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                <span>
                  Exports your entire SQLite ledger, recurring rules, and What-If scenarios into a
                  single encrypted <code className="font-mono">.tideline.enc</code> file. Keep your
                  passphrase safe — it cannot be recovered.
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Encryption Passphrase
                </label>
                <div className="relative mt-1">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={exportPass}
                    onChange={(e) => setExportPass(e.target.value)}
                    placeholder="At least 6 characters…"
                    className="w-full rounded-lg border border-stone-200 bg-stone-50 py-2 pl-3 pr-9 text-xs text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showPass ? 'Hide passphrase' : 'Show passphrase'}
                  >
                    {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Confirm Passphrase
                </label>
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  placeholder="Re-enter passphrase…"
                  className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={exportBusy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Lock className="h-3.5 w-3.5" />
                {exportBusy ? 'Encrypting…' : 'Encrypt & Download Backup'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRestore} className="space-y-4">
              <div
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handlePickRestoreFile(e.dataTransfer.files[0]);
                }}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-200 bg-stone-50/70 px-4 py-6 text-center transition hover:border-stone-300 dark:border-slate-700 dark:bg-slate-900/50 dark:hover:border-slate-600"
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".enc,.json"
                  className="hidden"
                  onChange={(e) => {
                    handlePickRestoreFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <Upload className="h-5 w-5 text-slate-400" />
                <p className="mt-2 text-xs font-medium text-slate-800 dark:text-slate-100">
                  {restoreFileName ?? 'Drop .tideline.enc file or click to select'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Replaces current local SQLite data after decrypting locally.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Backup Passphrase
                </label>
                <div className="relative mt-1">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={restorePass}
                    onChange={(e) => setRestorePass(e.target.value)}
                    placeholder="Enter the passphrase used during export…"
                    className="w-full rounded-lg border border-stone-200 bg-stone-50 py-2 pl-3 pr-9 text-xs text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showPass ? 'Hide passphrase' : 'Show passphrase'}
                  >
                    {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={restoreBusy || !restoreRaw}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {restoreBusy ? 'Decrypting & Restoring…' : 'Decrypt & Restore Workspace'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
