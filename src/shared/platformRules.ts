import type { PillarTarget, Platform, SkeletonItem } from './types.ts';

export interface PlatformRule {
  platform: Platform;
  hookRule: string;
  structureRule: string;
  lengthRule: string;
  ctaRule: string;
  minHashtags: number;
  maxHashtags: number;
  maxCombinedChars?: number;
}

export const ALL_PLATFORMS: Platform[] = ['LinkedIn', 'Instagram', 'X', 'Facebook'];

export const PLATFORM_RULES: Record<Platform, PlatformRule> = {
  LinkedIn: {
    platform: 'LinkedIn',
    hookRule: 'Strong curiosity or contrarian opening hook that stops executive scrolling.',
    structureRule: 'Scannable short 1-2 sentence paragraphs separated by blank line breaks.',
    lengthRule: '120-280 words.',
    ctaRule: 'Soft conversational CTA inviting peer perspective in comments.',
    minHashtags: 3,
    maxHashtags: 5,
  },
  Instagram: {
    platform: 'Instagram',
    hookRule: 'Punchy first-line hook strictly under 125 characters before "...more" truncation.',
    structureRule: 'Visual/reel-friendly visualBrief paired with engaging story or value body.',
    lengthRule: '80-220 words with clear spacing.',
    ctaRule: 'Clear save, share, or link-in-bio CTA.',
    minHashtags: 5,
    maxHashtags: 10,
  },
  X: {
    platform: 'X',
    hookRule: 'Sharp, punchy opening claim or insight.',
    structureRule: 'Single tight post where hook + takeaway + CTA combined never exceed 280 characters total.',
    lengthRule: 'Maximum 280 characters combined across hook, caption, and CTA.',
    ctaRule: 'Ultra-brief reply or click CTA fitting inside the 280-character total.',
    minHashtags: 0,
    maxHashtags: 2,
    maxCombinedChars: 280,
  },
  Facebook: {
    platform: 'Facebook',
    hookRule: 'Warm, relatable opening statement.',
    structureRule: 'Conversational community tone.',
    lengthRule: '60-180 words.',
    ctaRule: 'Question or discussion prompt encouraging community replies.',
    minHashtags: 1,
    maxHashtags: 3,
  },
};

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by',
  'for', 'from', 'in', 'into', 'of', 'on', 'to', 'with', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
  'should', 'can', 'could', 'this', 'that', 'these', 'those', 'it', 'its', 'you',
  'your', 'we', 'our', 'they', 'their', 'how', 'why', 'what', 'who', 'which', 'so',
]);

export function normalizeHookWords(hook: string): string[] {
  return hook
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function getFirstFourNonStopWords(hook: string): string[] {
  return normalizeHookWords(hook)
    .filter((w) => !STOP_WORDS.has(w))
    .slice(0, 4);
}

export function computeWordJaccard(a: string, b: string): number {
  const setA = new Set(normalizeHookWords(a));
  const setB = new Set(normalizeHookWords(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const word of setA) {
    if (setB.has(word)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function findConflictingHook(candidateHook: string, existingHooks: string[]): string | null {
  const candidateFirst4 = getFirstFourNonStopWords(candidateHook);
  for (const prev of existingHooks) {
    if (!prev.trim()) continue;
    const jaccard = computeWordJaccard(candidateHook, prev);
    if (jaccard > 0.55) {
      return prev;
    }
    const prevFirst4 = getFirstFourNonStopWords(prev);
    if (
      candidateFirst4.length >= 4 &&
      prevFirst4.length >= 4 &&
      candidateFirst4.every((word, idx) => word === prevFirst4[idx])
    ) {
      return prev;
    }
  }
  return null;
}

/**
 * Rule 1: Strip any hashtag containing a past year (< currentYear) and normalize # prefix.
 */
export function filterSafeHashtags(tags: string[], currentYear = new Date().getFullYear()): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    let cleaned = raw.trim().replace(/\s+/g, '');
    if (!cleaned) continue;
    if (!cleaned.startsWith('#')) {
      cleaned = `#${cleaned}`;
    }
    if (cleaned.length < 2 || cleaned.length > 60) continue;

    // Check for any 4-digit year (19xx or 20xx) inside the tag
    const yearMatches = cleaned.match(/(?:19|20)\d{2}/g);
    if (yearMatches) {
      const hasPastYear = yearMatches.some((yr) => Number(yr) < currentYear);
      if (hasPastYear) continue;
    }

    const lower = cleaned.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(cleaned);
    }
  }
  return result;
}

/**
 * Rule 1: Partition AI-generated tags strictly against brand.verifiedHashtags.
 */
export function partitionVerifiedAndSuggestedHashtags(
  aiVerifiedCandidates: string[],
  aiSuggestedIdeas: string[],
  brandVerifiedBank: string[],
  platform: Platform,
  currentYear = new Date().getFullYear()
): { hashtags: string[]; suggestedHashtags: string[] } {
  const safeBank = filterSafeHashtags(brandVerifiedBank, currentYear);
  const bankMap = new Map<string, string>();
  for (const tag of safeBank) {
    bankMap.set(tag.toLowerCase(), tag);
  }

  const maxAllowed = PLATFORM_RULES[platform].maxHashtags;
  const verified: string[] = [];
  const suggested: string[] = [];
  const seenVerified = new Set<string>();
  const seenSuggested = new Set<string>();

  const candidates = filterSafeHashtags(aiVerifiedCandidates, currentYear);
  for (const tag of candidates) {
    const key = tag.toLowerCase();
    const canonical = bankMap.get(key);
    if (canonical && verified.length < maxAllowed && !seenVerified.has(key)) {
      seenVerified.add(key);
      verified.push(canonical);
    } else if (!canonical && !seenSuggested.has(key)) {
      seenSuggested.add(key);
      suggested.push(tag);
    }
  }

  // If AI gave fewer verified tags than minHashtags and bank has unused safe tags, keep AI's choices
  // (never exceed maxAllowed, never auto-promote unverified tags).
  const ideas = filterSafeHashtags(aiSuggestedIdeas, currentYear);
  for (const tag of ideas) {
    const key = tag.toLowerCase();
    if (!seenVerified.has(key) && !seenSuggested.has(key) && !bankMap.has(key)) {
      seenSuggested.add(key);
      suggested.push(tag);
    }
  }

  return {
    hashtags: verified.slice(0, maxAllowed),
    suggestedHashtags: suggested.slice(0, 15),
  };
}

/**
 * Rule 2: Group skeleton items into sequential batches of 5-7 posts,
 * strictly keeping any posts sharing the same campaignId inside the same batch.
 */
export function groupSkeletonIntoBatches(
  items: SkeletonItem[],
  targetMin = 5,
  targetMax = 7
): SkeletonItem[][] {
  if (items.length === 0) return [];

  // Group into atomic units: either a multi-post campaign cluster or a single standalone post
  const units: SkeletonItem[][] = [];
  const campaignBuckets = new Map<string, SkeletonItem[]>();
  const emittedCampaigns = new Set<string>();

  for (const item of items) {
    const cid = item.campaignId?.trim() || null;
    if (cid) {
      const bucket = campaignBuckets.get(cid) ?? [];
      bucket.push(item);
      campaignBuckets.set(cid, bucket);
    }
  }

  for (const item of items) {
    const cid = item.campaignId?.trim() || null;
    if (cid) {
      if (!emittedCampaigns.has(cid)) {
        emittedCampaigns.add(cid);
        units.push(campaignBuckets.get(cid)!);
      }
    } else {
      units.push([item]);
    }
  }

  const batches: SkeletonItem[][] = [];
  let current: SkeletonItem[] = [];

  for (const unit of units) {
    if (current.length === 0) {
      current.push(...unit);
      if (current.length >= targetMax) {
        batches.push(current);
        current = [];
      }
      continue;
    }

    if (current.length + unit.length <= targetMax) {
      current.push(...unit);
    } else if (current.length < targetMin && current.length + unit.length <= targetMax + 2) {
      // Allow slight flexibility only to keep a campaign atomic while reaching targetMin
      current.push(...unit);
      batches.push(current);
      current = [];
    } else {
      batches.push(current);
      current = [...unit];
    }
  }

  if (current.length > 0) {
    // Avoid a tiny trailing 1-2 post batch if it can merge without breaking campaigns or exceeding max+2
    if (batches.length > 0 && current.length < 3 && batches[batches.length - 1].length + current.length <= targetMax + 1) {
      batches[batches.length - 1].push(...current);
    } else {
      batches.push(current);
    }
  }

  return batches;
}

export function validateSkeletonPillarCounts(
  items: SkeletonItem[],
  targets: PillarTarget[]
): { valid: boolean; actualCounts: Record<string, number>; expectedCounts: Record<string, number> } {
  const expectedCounts: Record<string, number> = {};
  for (const t of targets) {
    expectedCounts[t.pillar] = (expectedCounts[t.pillar] ?? 0) + t.count;
  }
  const actualCounts: Record<string, number> = {};
  for (const item of items) {
    actualCounts[item.pillar] = (actualCounts[item.pillar] ?? 0) + 1;
  }

  const valid = Object.entries(expectedCounts).every(
    ([pillar, count]) => (actualCounts[pillar] ?? 0) === count
  );

  return { valid, actualCounts, expectedCounts };
}

export function formatFullCaptionForExport(post: {
  hook: string;
  caption: string;
  cta: string;
  hashtags: string[];
}): string {
  const parts = [post.hook.trim(), post.caption.trim(), post.cta.trim()].filter(Boolean);
  const hashtagLine = post.hashtags.map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' ').trim();
  if (hashtagLine) {
    parts.push(hashtagLine);
  }
  return parts.join('\n\n');
}
