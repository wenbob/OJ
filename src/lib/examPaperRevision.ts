type PaperRow = { id: number; problemId: number; order: number; score: number };

// All callers use display order (order, then id). Never include answers or test data.
export async function examPaperRevision(rows: readonly PaperRow[]) {
  const snapshot = rows.map(({ id, problemId, order, score }) => [id, problemId, order, score]);
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
