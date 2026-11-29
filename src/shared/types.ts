export type Platform = 'LinkedIn' | 'Instagram' | 'X' | 'Facebook';

export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export type PostStatus = 'Draft' | 'Pending Review' | 'Needs Revision' | 'Approved';

export interface PillarTarget {
  pillar: string;
  count: number;
}

export interface Brand {
  id: string;
  userId: string;
  name: string;
  voiceGuidelines: string;
  bannedWords: string[];
  samplePosts: string[];
  standardCtas: string[];
  verifiedHashtags: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Calendar {
  id: string;
  userId: string;
  brandId: string;
  brandName: string;
  month: number;
  year: number;
  platforms: Platform[];
  postingDays: Weekday[];
  defaultTime: string;
  pillarTargets: PillarTarget[];
  briefNotes: string;
  magicLinkToken: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Post {
  id: string;
  userId: string;
  calendarId: string;
  scheduledDate: string;
  scheduledTime: string;
  platform: Platform;
  pillar: string;
  campaignId: string | null;
  topicAngle: string;
  visualBrief: string;
  hook: string;
  caption: string;
  cta: string;
  hashtags: string[];
  suggestedHashtags: string[];
  status: PostStatus;
  version: number;
  clientComment: string | null;
  commentResolved: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReviewLinkHeader {
  userId: string;
  calendarId: string;
  brandName: string;
  month: number;
  year: number;
  platforms: Platform[];
  magicLinkToken: string;
  updatedAt?: unknown;
}

export interface ReviewPost {
  postId: string;
  calendarId: string;
  userId: string;
  scheduledDate: string;
  scheduledTime: string;
  platform: Platform;
  pillar: string;
  campaignId: string | null;
  topicAngle: string;
  visualBrief: string;
  hook: string;
  caption: string;
  cta: string;
  hashtags: string[];
  status: PostStatus;
  version: number;
  clientComment: string | null;
  commentResolved: boolean;
  updatedAt?: unknown;
}

export interface SkeletonItem {
  id: string;
  scheduledDate: string;
  scheduledTime: string;
  platform: Platform;
  pillar: string;
  topicAngle: string;
  campaignId: string | null;
}

export interface StarterHashtagIdea {
  tag: string;
  category: 'Broad' | 'Niche' | 'Branded';
  selected: boolean;
}

export interface RollingLedgerEntry {
  hook: string;
  topicAngle: string;
  cta: string;
}

export type QuickAiAction = 'regenerate' | 'rewrite_hook' | 'make_shorter' | 'adapt_platform';
