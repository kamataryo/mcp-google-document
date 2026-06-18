export function extractDocumentId(url: string): string {
  const match = url.match(/\/document\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) {
    throw new Error(
      `無効なドキュメントURLです: ${url}\n` +
        '例: https://docs.google.com/document/d/{documentId}/edit'
    );
  }
  return match[1];
}
