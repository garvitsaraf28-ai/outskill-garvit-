// Large CSV downloads are fetched page by page (500 rows each) and joined in the
// browser, so no single request becomes heavy. The file is built in memory and
// handed to the browser's download; nothing is written to browser storage.

import { ApiError } from './api';

const PAGE = 500;

export async function downloadPagedCsv(path: string, fileName: string, onProgress?: (done: number, total: number) => void): Promise<number> {
  const parts: string[] = ['﻿']; // BOM so Excel reads UTF-8 (the rupee sign, Indian names) correctly
  const sep = path.includes('?') ? '&' : '?';
  let total = 0;
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const r = await fetch(`${path}${sep}page=${page}&pageSize=${PAGE}`, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) {
      let msg = 'The download failed. Please try again.';
      try { msg = ((await r.json()) as { error?: { message?: string } }).error?.message ?? msg; } catch { /* not JSON */ }
      throw new ApiError(r.status, 'download_failed', msg);
    }
    if (page === 1) {
      total = Number(r.headers.get('X-Total-Count') ?? 0);
      pages = Math.max(1, Math.ceil(total / PAGE));
    }
    parts.push(await r.text()); // text() drops page 1's BOM; it is added once above
    onProgress?.(Math.min(page * PAGE, total), total);
  }
  const url = URL.createObjectURL(new Blob(parts, { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return total;
}

export const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
