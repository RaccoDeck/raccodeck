import type { ResultProvenance } from '../../core/results/result-provenance';
import { t } from '../../ui/i18n';

export interface BillMatchLine {
  lineNumber: number;
  item: string;
  billedQty?: number;
  billedRate?: number;
  billedAmount?: number;
  poQty?: number;
  poRate?: number;
  receivedQty?: number;
  provenance?: ResultProvenance;
}

export type MatchStatus =
  | 'exact-match'
  | 'acceptable-variance'
  | 'rate-discrepancy'
  | 'quantity-discrepancy'
  | 'unmatched';

export interface EvaluatedMatchLine extends BillMatchLine {
  status: MatchStatus;
  qtyVariancePercent?: number;
  rateVariancePercent?: number;
  explanation: string;
}

export interface ThreeWayMatchSummary {
  totalLines: number;
  matchedCount: number;
  varianceCount: number;
  discrepancyCount: number;
  unmatchedCount: number;
  overallVerdict: 'matched' | 'warning' | 'discrepancy' | 'incomplete';
  evaluatedLines: EvaluatedMatchLine[];
  provenance?: ResultProvenance;
}

export function evaluateMatchLine(line: BillMatchLine, tolerancePercent = 1.0): EvaluatedMatchLine {
  const { billedQty, billedRate, poQty, poRate, receivedQty } = line;
  const values = [billedQty, billedRate, poQty, poRate, receivedQty];
  if (line.provenance?.state === 'stale' || values.some((value) => value === undefined || !Number.isFinite(value) || value < 0)) {
    return {
      ...line,
      status: 'unmatched',
      qtyVariancePercent: undefined,
      rateVariancePercent: undefined,
      explanation: line.provenance?.state === 'stale'
        ? t('threeWayStaleReference', 'Comparison unavailable: reference observations are stale.')
        : t('threeWayMissingReference', 'Comparison unavailable: missing or invalid bill, purchase order or receipt values.'),
      provenance: { source: line.provenance?.source ?? 'provided-values', asOf: line.provenance?.asOf ?? new Date().toISOString(), state: line.provenance?.state === 'stale' ? 'stale' : 'incomplete' },
    };
  }
  // All five values were checked above; missing references never substitute bill values.
  const qty = billedQty!;
  const rate = billedRate!;
  const orderQty = poQty!;
  const orderRate = poRate!;
  const receiptQty = receivedQty!;

  const qtyDiff = qty - receiptQty;
  const receiptVariancePercent = receiptQty > 0 ? (qtyDiff / receiptQty) * 100 : (qty > 0 ? 100 : 0);
  // Partial PO receipts are legitimate; a bill must match the receipt and must
  // not exceed the ordered quantity, even when the receipt itself exceeds it.
  const orderOveragePercent = qty > orderQty ? (orderQty > 0 ? ((qty - orderQty) / orderQty) * 100 : 100) : 0;
  const qtyVariancePercent = orderOveragePercent > Math.abs(receiptVariancePercent) ? orderOveragePercent : receiptVariancePercent;

  const rateDiff = rate - orderRate;
  const rateVariancePercent = orderRate > 0 ? (rateDiff / orderRate) * 100 : (rate > 0 ? 100 : 0);

  let status: MatchStatus = 'exact-match';
  let explanation = 'Quantités et tarifs strictement conformes au bon de commande';

  if (Math.abs(qtyVariancePercent) > tolerancePercent) {
    status = 'quantity-discrepancy';
    explanation = `Écart de quantité : ${qty} facturé(es) vs ${receiptQty} reçu(es) / ${orderQty} commandé(es)`;
  } else if (Math.abs(rateVariancePercent) > tolerancePercent) {
    status = 'rate-discrepancy';
    explanation = `Écart de prix : ${rate.toFixed(2)} facturé vs ${orderRate.toFixed(2)} négocié sur PO (+${rateVariancePercent.toFixed(1)}%)`;
  } else if (Math.abs(qtyVariancePercent) > 0 || Math.abs(rateVariancePercent) > 0) {
    status = 'acceptable-variance';
    explanation = 'Écart minime dans les seuils d’arrondi de tolérance';
  }

  return {
    ...line,
    status,
    qtyVariancePercent,
    rateVariancePercent,
    explanation,
    provenance: { source: line.provenance?.source ?? 'provided-values', asOf: line.provenance?.asOf ?? new Date().toISOString(), state: 'estimated' },
  };
}

export function analyzeThreeWayMatch(lines: BillMatchLine[], tolerancePercent = 1.0): ThreeWayMatchSummary {
  if (!lines || lines.length === 0) {
    return {
      totalLines: 0,
      matchedCount: 0,
      varianceCount: 0,
      discrepancyCount: 0,
      unmatchedCount: 0,
      overallVerdict: 'incomplete',
      evaluatedLines: [],
      provenance: { source: 'provided-values', asOf: new Date().toISOString(), state: 'unknown' },
    };
  }

  const evaluatedLines = lines.map((l) => evaluateMatchLine(l, tolerancePercent));
  let matchedCount = 0;
  let varianceCount = 0;
  let discrepancyCount = 0;
  let unmatchedCount = 0;

  for (const line of evaluatedLines) {
    if (line.status === 'exact-match') matchedCount++;
    else if (line.status === 'acceptable-variance') varianceCount++;
    else if (line.status === 'unmatched') unmatchedCount++;
    else discrepancyCount++;
  }

  let overallVerdict: ThreeWayMatchSummary['overallVerdict'] = 'matched';
  if (discrepancyCount > 0) {
    overallVerdict = 'discrepancy';
  } else if (unmatchedCount > 0) {
    overallVerdict = 'incomplete';
  } else if (varianceCount > 0) {
    overallVerdict = 'warning';
  }

  return {
    totalLines: evaluatedLines.length,
    matchedCount,
    varianceCount,
    discrepancyCount,
    unmatchedCount,
    overallVerdict,
    evaluatedLines,
    provenance: { source: lines[0]?.provenance?.source ?? 'provided-values', asOf: lines[0]?.provenance?.asOf ?? new Date().toISOString(), state: evaluatedLines.some((line) => line.provenance?.state === 'stale') ? 'stale' : unmatchedCount > 0 ? 'incomplete' : 'estimated' },
  };
}
