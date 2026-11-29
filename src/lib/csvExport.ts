import { formatFullCaptionForExport } from '../shared/platformRules.ts';
import type { Post } from '../shared/types.ts';

function sanitizeCsvCell(value: string): string {
  // Neutralize spreadsheet formula triggers on leading characters
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export interface CsvExportSummary {
  exportedCount: number;
  excludedCount: number;
  downloaded: boolean;
}

/**
 * Rule 3 Strict Export Gate:
 * Strictly exports ONLY posts where status === 'Approved' AND commentResolved === true.
 */
export function exportApprovedCalendarCsv(
  posts: Post[],
  filenamePrefix: string
): CsvExportSummary {
  const approved = posts.filter(
    (p) => p.status === 'Approved' && p.commentResolved === true
  );
  const excludedCount = posts.length - approved.length;

  if (approved.length === 0) {
    return {
      exportedCount: 0,
      excludedCount,
      downloaded: false,
    };
  }

  const headers = [
    'Date (YYYY-MM-DD)',
    'Time (HH:mm)',
    'Platform',
    'Pillar',
    'Visual Brief',
    'Full Caption',
  ];

  const rows = approved.map((post) => {
    const fullCaption = formatFullCaptionForExport({
      hook: post.hook,
      caption: post.caption,
      cta: post.cta,
      hashtags: post.hashtags,
    });
    return [
      sanitizeCsvCell(post.scheduledDate),
      sanitizeCsvCell(post.scheduledTime),
      sanitizeCsvCell(post.platform),
      sanitizeCsvCell(post.pillar),
      sanitizeCsvCell(post.visualBrief),
      sanitizeCsvCell(fullCaption),
    ].join(',');
  });

  const csvContent = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${filenamePrefix}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    exportedCount: approved.length,
    excludedCount,
    downloaded: true,
  };
}
