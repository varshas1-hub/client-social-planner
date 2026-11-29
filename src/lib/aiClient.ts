import { auth } from './firebase.ts';
import type {
  Brand,
  PillarTarget,
  Platform,
  QuickAiAction,
  RollingLedgerEntry,
  SkeletonItem,
  StarterHashtagIdea,
  Weekday,
} from '../shared/types.ts';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to run AI generation.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function generateStarterHashtags(params: {
  brandName: string;
  voiceGuidelines: string;
  existingTags: string[];
}): Promise<StarterHashtagIdea[]> {
  const res = await postJson<{
    ideas: Array<{ tag: string; category: 'Broad' | 'Niche' | 'Branded' }>;
  }>('/api/ai/starter-hashtags', params);
  return res.ideas.map((item) => ({
    ...item,
    selected: true,
  }));
}

export async function generateTopicSkeleton(params: {
  brand: Brand;
  month: number;
  year: number;
  platforms: Platform[];
  postingDays: Weekday[];
  defaultTime: string;
  pillarTargets: PillarTarget[];
  briefNotes: string;
}): Promise<SkeletonItem[]> {
  const res = await postJson<{ skeleton: SkeletonItem[] }>('/api/ai/skeleton', params);
  return res.skeleton;
}

export interface GeneratedBatchPost {
  skeletonId: string;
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
}

export async function generatePostBatch(params: {
  brand: Brand;
  briefNotes: string;
  batchItems: SkeletonItem[];
  previousLedger: RollingLedgerEntry[];
}): Promise<GeneratedBatchPost[]> {
  const res = await postJson<{ posts: GeneratedBatchPost[] }>('/api/ai/generate-batch', params);
  return res.posts;
}

export async function runQuickPostAction(params: {
  brand: Brand;
  post: {
    platform: Platform;
    pillar: string;
    topicAngle: string;
    visualBrief: string;
    hook: string;
    caption: string;
    cta: string;
    hashtags: string[];
    suggestedHashtags: string[];
  };
  action: QuickAiAction;
  targetPlatform?: Platform;
  existingHooks: string[];
}): Promise<{
  platform: Platform;
  visualBrief: string;
  hook: string;
  caption: string;
  cta: string;
  hashtags: string[];
  suggestedHashtags: string[];
}> {
  return postJson('/api/ai/post-action', params);
}
