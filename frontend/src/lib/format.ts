const addedFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

export function formatAddedAt(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return addedFormatter.format(date);
}

export function formatBytes(bytes?: number): string | null {
  if (bytes == null || Number.isNaN(bytes) || bytes < 0) return null;
  return `${bytes} B`;
}
