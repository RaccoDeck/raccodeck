import type { ResultProvenance } from '../../core/results/result-provenance';

export interface ComponentLine {
  lineNumber: number;
  item: string;
  description?: string;
  quantityRequired?: number;
  quantityAvailable?: number;
  quantityOnHand?: number;
  units?: string;
  provenance?: ResultProvenance;
}

export type ShortageSeverity = 'ready' | 'partial' | 'stockout' | 'unknown';

export interface EvaluatedComponentLine extends ComponentLine {
  severity: ShortageSeverity;
  missingQuantity?: number;
  coverageRatio?: number;
}

export interface WorkOrderShortageSummary {
  totalComponents: number;
  readyCount: number;
  partialCount: number;
  stockoutCount: number;
  unknownCount: number;
  overallStatus: 'all-ready' | 'partial-shortage' | 'critical-shortage' | 'no-components' | 'incomplete';
  evaluatedLines: EvaluatedComponentLine[];
  provenance?: ResultProvenance;
}

export function evaluateComponentLine(line: ComponentLine): EvaluatedComponentLine {
  const { quantityRequired: req, quantityAvailable: observedAvailable } = line;
  if (line.provenance?.state === 'stale' || req === undefined || observedAvailable === undefined || !Number.isFinite(req) || !Number.isFinite(observedAvailable) || req < 0) {
    return {
      ...line, severity: 'unknown', missingQuantity: undefined, coverageRatio: undefined,
      provenance: { source: line.provenance?.source ?? 'provided-values', asOf: line.provenance?.asOf ?? new Date().toISOString(), state: line.provenance?.state === 'stale' ? 'stale' : 'incomplete' },
    };
  }
  // Negative availability is an observed stock balance, with no coverable stock.
  const avail = Math.max(0, observedAvailable);
  const missingQuantity = Math.max(0, req - avail);
  const coverageRatio = req > 0 ? Math.min(1, avail / req) : 1;

  let severity: ShortageSeverity = 'ready';
  if (req > 0 && avail <= 0) {
    severity = 'stockout';
  } else if (req > 0 && avail < req) {
    severity = 'partial';
  }

  return {
    ...line,
    severity,
    missingQuantity,
    coverageRatio,
    provenance: { source: line.provenance?.source ?? 'provided-values', asOf: line.provenance?.asOf ?? new Date().toISOString(), state: 'estimated' },
  };
}

export function analyzeWorkOrderShortages(lines: ComponentLine[]): WorkOrderShortageSummary {
  if (!lines || lines.length === 0) {
    return {
      totalComponents: 0,
      readyCount: 0,
      partialCount: 0,
      stockoutCount: 0,
      unknownCount: 0,
      overallStatus: 'no-components',
      evaluatedLines: [],
      provenance: { source: 'provided-values', asOf: new Date().toISOString(), state: 'unknown' },
    };
  }

  const evaluatedLines = lines.map(evaluateComponentLine);
  let readyCount = 0;
  let partialCount = 0;
  let stockoutCount = 0;
  let unknownCount = 0;

  for (const line of evaluatedLines) {
    if (line.severity === 'ready') readyCount++;
    else if (line.severity === 'partial') partialCount++;
    else if (line.severity === 'stockout') stockoutCount++;
    else unknownCount++;
  }

  let overallStatus: WorkOrderShortageSummary['overallStatus'] = 'all-ready';
  if (stockoutCount > 0) {
    overallStatus = 'critical-shortage';
  } else if (partialCount > 0) {
    overallStatus = 'partial-shortage';
  } else if (unknownCount > 0) {
    overallStatus = 'incomplete';
  }

  return {
    totalComponents: evaluatedLines.length,
    readyCount,
    partialCount,
    stockoutCount,
    unknownCount,
    overallStatus,
    evaluatedLines,
    provenance: { source: lines[0]?.provenance?.source ?? 'provided-values', asOf: lines[0]?.provenance?.asOf ?? new Date().toISOString(), state: evaluatedLines.some((line) => line.provenance?.state === 'stale') ? 'stale' : unknownCount > 0 ? 'incomplete' : 'estimated' },
  };
}
