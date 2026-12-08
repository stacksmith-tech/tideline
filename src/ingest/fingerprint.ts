/**
 * Transaction fingerprinting and overlap deduplication.
 */

import type { ImportedTransactionDraft } from '../types/domain';
import type { DeduplicationResult, FingerprintInput } from '../types/contracts';
import { canonicalizeMerchant } from './merchant';
import { roundCents } from './datesAndAmounts';

/**
 * Computes a deterministic, collision-resistant base fingerprint from
 * `date`, exact cents `amount`, and normalized canonical merchant.
 */
export function computeTransactionFingerprint(tx: FingerprintInput): string {
  const normalizedAmount = roundCents(tx.amount);
  const cents = Math.round(normalizedAmount * 100);
  const safeCents = Object.is(cents, -0) ? 0 : cents;
  const rawLabel = tx.merchant?.trim()
    ? tx.merchant.trim()
    : canonicalizeMerchant(tx.rawDescription ?? '');
  const label = rawLabel
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return `${tx.date}|${safeCents}|${label || 'unknown'}`;
}

/**
 * Assigns statement-level occurrence suffixes (`#2`, `#3`, ...) to subsequent
 * identical same-day base fingerprints within a single parsed statement so
 * legitimate same-day repeat purchases (e.g. two $5.50 coffees) are preserved,
 * while re-uploading the same statement reproduces identical fingerprints and
 * deduplicates cleanly.
 */
export function assignStatementOccurrenceFingerprints(
  drafts: readonly ImportedTransactionDraft[],
): ImportedTransactionDraft[] {
  const counts = new Map<string, number>();

  return drafts.map((draft) => {
    const base = stripOccurrenceSuffix(
      draft.fingerprint ||
        computeTransactionFingerprint({
          date: draft.date,
          amount: draft.amount,
          merchant: draft.merchant,
          rawDescription: draft.rawDescription,
        }),
    );
    const nextCount = (counts.get(base) ?? 0) + 1;
    counts.set(base, nextCount);
    const fingerprint = nextCount === 1 ? base : `${base}#${nextCount}`;
    return fingerprint === draft.fingerprint ? draft : { ...draft, fingerprint };
  });
}

function stripOccurrenceSuffix(fp: string): string {
  return fp.replace(/#\d+$/, '');
}

/**
 * Deduplicates incoming transaction drafts against `existingFingerprints`.
 *
 * Handles same-day identical charges (e.g. two $5.50 coffees on the same day):
 * - If incoming items already have occurrence-indexed fingerprints (`fp`, `fp#2`)
 *   from `parseCsvWithMapping` / `parseOfx`, checks each against `existingFingerprints`.
 * - If incoming items share an identical unindexed base fingerprint within the batch,
 *   indexes subsequent occurrences (`#2`, `#3`) so genuine same-day repeats are
 *   preserved on first upload and deduplicated cleanly on re-upload.
 */
export function deduplicateTransactions(
  incoming: readonly ImportedTransactionDraft[],
  existingFingerprints: ReadonlySet<string>,
): DeduplicationResult {
  const seenInBatch = new Set<string>();
  const baseCountsInBatch = new Map<string, number>();
  const unique: ImportedTransactionDraft[] = [];
  const duplicates: ImportedTransactionDraft[] = [];

  for (const rawTx of incoming) {
    let fp =
      rawTx.fingerprint?.trim() ||
      computeTransactionFingerprint({
        date: rawTx.date,
        amount: rawTx.amount,
        merchant: rawTx.merchant,
        rawDescription: rawTx.rawDescription,
      });

    // If an unindexed fingerprint appears more than once in the same batch,
    // assign occurrence index #2, #3, ... so same-day duplicate purchases
    // aren't silently collapsed on initial import, yet still match #2 on re-upload.
    if (!/#\d+$/.test(fp)) {
      const count = (baseCountsInBatch.get(fp) ?? 0) + 1;
      baseCountsInBatch.set(fp, count);
      if (count > 1) {
        fp = `${fp}#${count}`;
      }
    }

    const tx = fp === rawTx.fingerprint ? rawTx : { ...rawTx, fingerprint: fp };

    if (existingFingerprints.has(tx.fingerprint) || seenInBatch.has(tx.fingerprint)) {
      duplicates.push(tx);
    } else {
      seenInBatch.add(tx.fingerprint);
      unique.push(tx);
    }
  }

  return { unique, duplicates };
}
