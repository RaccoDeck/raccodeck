import type { WriteCapabilityReport } from './write-capability-detector';

export interface FileWriteCapabilityProbeExport {
  capturedAt: string;
  featureId: string;
  page: {
    folderId?: string;
    id?: string;
    origin: string;
    pathname: string;
  };
  report: WriteCapabilityReport;
}

function yesNo(value: boolean | undefined): string {
  return value ? 'yes' : 'no';
}

function safePage(urlText: string): FileWriteCapabilityProbeExport['page'] {
  try {
    const url = new URL(urlText, location.href);
    return {
      folderId: url.searchParams.get('folder') || undefined,
      id: url.searchParams.get('id') || undefined,
      origin: url.origin,
      pathname: url.pathname,
    };
  } catch {
    return {
      origin: '',
      pathname: '',
    };
  }
}

export function buildFileWriteCapabilityProbeExport(
  featureId: string,
  contextUrl: string,
  report: WriteCapabilityReport,
  capturedAt = new Date().toISOString(),
): FileWriteCapabilityProbeExport {
  return {
    capturedAt,
    featureId,
    page: safePage(contextUrl),
    report,
  };
}

export function formatFileWriteCapabilityProbeSummary(report: WriteCapabilityReport): string {
  const fileError = report.suiteScript2.errors['N/file'];
  return [
    `File path: ${report.recommendedFilePath}`,
    `N/file: ${report.suiteScript2.modules.file ? 'available' : 'unavailable'}`,
    `NetSuite require: ${yesNo(report.suiteScript2.hasRequire)}`,
    `DOM target: file cabinet=${yesNo(report.domNative.fileCabinetPage)}, file input=${yesNo(report.domNative.fileInput)}, text editor=${yesNo(report.domNative.textEditor)}, save=${yesNo(report.domNative.saveControl)}, delete=${yesNo(report.domNative.deleteControl)}`,
    fileError ? `N/file error: ${fileError}` : '',
  ].filter(Boolean).join('\n');
}
