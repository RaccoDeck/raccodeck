export function downloadTextFile(filename: string, content: string, mimeType: string, ownerDocument: Document = document): void {
  // Only downloaded CSV receives a BOM. Copy CSV and other MIME types stay unchanged.
  const payload = /^text\/csv(?:;|$)/i.test(mimeType) ? '\uFEFF' + content.replace(/^\uFEFF+/, '') : content;
  downloadBlobFile(filename, new Blob([payload], { type: mimeType }), ownerDocument);
}

export function downloadBinaryFile(filename: string, content: Uint8Array, mimeType: string, ownerDocument: Document = document): void {
  downloadBlobFile(filename, new Blob([content as unknown as BlobPart], { type: mimeType }), ownerDocument);
}

function downloadBlobFile(filename: string, blob: Blob, ownerDocument: Document): void {
  const urlApi = ownerDocument.defaultView?.URL ?? URL;
  const url = urlApi.createObjectURL(blob);
  const anchor = ownerDocument.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  ownerDocument.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  const timer = ownerDocument.defaultView?.setTimeout ?? setTimeout;
  timer(() => urlApi.revokeObjectURL(url), 2000);
}
