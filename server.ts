import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  ALL_PLATFORMS,
  PLATFORM_RULES,
  filterSafeHashtags,
  findConflictingHook,
  partitionVerifiedAndSuggestedHashtags,
} from './src/shared/platformRules.ts';
import type {
  Brand,
  PillarTarget,
  Platform,
  QuickAiAction,
  RollingLedgerEntry,
  SkeletonItem,
  Weekday,
} from './src/shared/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

const adminAuth = getAuth();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientAiError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.toLowerCase().includes('high demand') ||
    raw.toLowerCase().includes('temporarily') ||
    raw.toLowerCase().includes('fetch failed')
  );
}

function formatUpstreamAiError(err: unknown, defaultMessage: string): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error) {
      const code = Number(parsed.error.code) || 500;
      if (code === 503 || parsed.error.status === 'UNAVAILABLE') {
        return {
          status: 503,
          message: 'The AI model is temporarily experiencing high demand. Please wait a few seconds and try again.',
        };
      }
      if (code === 429 || parsed.error.status === 'RESOURCE_EXHAUSTED') {
        return {
          status: 429,
          message: 'AI request quota reached temporarily. Please wait a moment and try again.',
        };
      }
      if (parsed.error.message) {
        return { status: code >= 400 && code < 600 ? code : 500, message: parsed.error.message };
      }
    }
  } catch {
    // Not raw JSON
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: 'The AI model is temporarily experiencing high demand. Please wait a few seconds and try again.',
    };
  }
  return { status: 500, message: raw || defaultMessage };
}

async function generateWithRetry(
  ai: GoogleGenAI,
  request: {
    contents: string;
    config: Parameters<GoogleGenAI['models']['generateContent']>[0]['config'];
  }
) {
  const models = [
    GEMINI_PRIMARY_MODEL,
    GEMINI_PRIMARY_MODEL,
    GEMINI_FALLBACK_MODEL,
    GEMINI_FALLBACK_MODEL,
  ];
  const delaysMs = [900, 1800, 2800, 0];
  let lastError: unknown;

  for (let attempt = 0; attempt < models.length; attempt++) {
    try {
      return await ai.models.generateContent({
        model: models[attempt],
        contents: request.contents,
        config: request.config,
      });
    } catch (err) {
      lastError = err;
      if (!isTransientAiError(err) || attempt === models.length - 1) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 300);
      await sleep(delaysMs[attempt] + jitter);
    }
  }

  throw lastError;
}

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token.' });
  }
  const token = authHeader.split('Bearer ')[1];
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    return next();
  } catch (err) {
    console.error('Firebase token verification error:', err);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session token.' });
  }
}

const WEEKDAY_INDEX: Record<Weekday, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getAvailableDatesInMonth(year: number, month: number, postingDays: Weekday[]): string[] {
  const allowedDays = new Set(postingDays.map((d) => WEEKDAY_INDEX[d]));
  const dates: string[] = [];
  const daysInMonth = new Date(year, month, 0).getDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const dateObj = new Date(year, month - 1, day);
    if (allowedDays.has(dateObj.getDay())) {
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      dates.push(`${year}-${mm}-${dd}`);
    }
  }
  if (dates.length === 0) {
    for (let day = 1; day <= daysInMonth; day += 2) {
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      dates.push(`${year}-${mm}-${dd}`);
    }
  }
  return dates;
}

function parseJsonSafe<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  try {
    return JSON.parse(rawText.trim()) as T;
  } catch {
    return fallback;
  }
}

async function regenerateConflictingHook(
  ai: GoogleGenAI,
  params: {
    brand: Brand;
    platform: Platform;
    pillar: string;
    topicAngle: string;
    caption: string;
    conflictingHooks: string[];
    attemptedHook: string;
  }
): Promise<string> {
  const rule = PLATFORM_RULES[params.platform];
  const response = await generateWithRetry(ai, {
    contents: [
      `Rewrite ONLY the opening hook for this ${params.platform} post.`,
      `Brand: ${params.brand.name}`,
      `Voice: ${params.brand.voiceGuidelines}`,
      `Banned words: ${params.brand.bannedWords.join(', ') || 'None'}`,
      `Platform Hook Rule: ${rule.hookRule}`,
      `Pillar: ${params.pillar}`,
      `Topic Angle: ${params.topicAngle}`,
      `Body Copy: ${params.caption}`,
      `Rejected Hook (too similar to previous posts): "${params.attemptedHook}"`,
      `Existing Hooks you MUST NOT overlap with in phrasing or opening words:\n${params.conflictingHooks.slice(-25).map((h) => `- ${h}`).join('\n')}`,
      `Return a completely fresh, distinct opening hook with different first words and framing.`,
    ].join('\n\n'),
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hook: { type: Type.STRING, description: 'A distinct, non-repetitive opening hook line.' },
        },
        required: ['hook'],
      },
    },
  });

  const parsed = parseJsonSafe<{ hook?: string }>(response.text, {});
  return parsed.hook?.trim() || params.attemptedHook;
}

const app = express();
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// 1. Starter Hashtag Bank Generator (Fixes Cold-Start)
app.post('/api/ai/starter-hashtags', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { brandName, voiceGuidelines, existingTags } = req.body as {
      brandName?: string;
      voiceGuidelines?: string;
      existingTags?: string[];
    };

    if (!brandName?.trim() || !voiceGuidelines?.trim()) {
      return res.status(400).json({ error: 'Brand name and voice guidelines are required.' });
    }

    const ai = getGeminiClient();
    const currentYear = new Date().getFullYear();

    const response = await generateWithRetry(ai, {
      contents: [
        `Generate 24-28 high-signal social media hashtags for this brand to seed their Verified Hashtag Bank.`,
        `Brand Name: ${brandName}`,
        `Brand Voice & Niche: ${voiceGuidelines}`,
        `Existing Tags to avoid duplicating: ${(existingTags ?? []).join(', ') || 'None'}`,
        `Categorize each tag strictly into one of: "Broad", "Niche", or "Branded".`,
        `Rules:`,
        `- Every tag must start with # and have no spaces (CamelCase preferred for readability).`,
        `- NEVER include years prior to ${currentYear}.`,
        `- Aim for ~8 Broad tags, ~12 Niche tags, ~6 Branded tags.`,
      ].join('\n\n'),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            ideas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tag: { type: Type.STRING },
                  category: { type: Type.STRING, enum: ['Broad', 'Niche', 'Branded'] },
                },
                required: ['tag', 'category'],
              },
            },
          },
          required: ['ideas'],
        },
      },
    });

    const parsed = parseJsonSafe<{ ideas?: Array<{ tag: string; category: 'Broad' | 'Niche' | 'Branded' }> }>(
      response.text,
      { ideas: [] }
    );

    const existingSet = new Set((existingTags ?? []).map((t) => t.toLowerCase()));
    const safeIdeas: Array<{ tag: string; category: 'Broad' | 'Niche' | 'Branded' }> = [];
    const seen = new Set<string>();

    for (const item of parsed.ideas ?? []) {
      const cleanedList = filterSafeHashtags([item.tag], currentYear);
      if (cleanedList.length === 0) continue;
      const cleanTag = cleanedList[0];
      const lower = cleanTag.toLowerCase();
      if (!seen.has(lower) && !existingSet.has(lower)) {
        seen.add(lower);
        safeIdeas.push({
          tag: cleanTag,
          category: ['Broad', 'Niche', 'Branded'].includes(item.category) ? item.category : 'Niche',
        });
      }
    }

    return res.json({ ideas: safeIdeas });
  } catch (err) {
    console.error('Starter hashtags error:', err);
    const formatted = formatUpstreamAiError(err, 'Failed to generate starter hashtags.');
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. AI Call 1: Monthly Topic Skeleton Generator
app.post('/api/ai/skeleton', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { brand, month, year, platforms, postingDays, defaultTime, pillarTargets, briefNotes } = req.body as {
      brand: Brand;
      month: number;
      year: number;
      platforms: Platform[];
      postingDays: Weekday[];
      defaultTime: string;
      pillarTargets: PillarTarget[];
      briefNotes: string;
    };

    if (!brand || !platforms?.length || !postingDays?.length || !pillarTargets?.length) {
      return res.status(400).json({ error: 'Missing required brief parameters.' });
    }

    const totalPosts = pillarTargets.reduce((sum, p) => sum + Number(p.count || 0), 0);
    if (totalPosts < 1 || totalPosts > 60) {
      return res.status(400).json({ error: 'Total monthly posts must be between 1 and 60.' });
    }

    const availableDates = getAvailableDatesInMonth(year, month, postingDays);
    const ai = getGeminiClient();

    const response = await generateWithRetry(ai, {
      contents: [
        `You are an expert social media strategist planning a monthly content calendar skeleton.`,
        `Brand: ${brand.name}`,
        `Voice Guidelines: ${brand.voiceGuidelines}`,
        `Month/Year: ${month}/${year}`,
        `Target Platforms (distribute total posts evenly across these platforms): ${platforms.join(', ')}`,
        `Preferred Posting Dates in Month (${postingDays.join(', ')}): ${availableDates.join(', ')}`,
        `Default Posting Time: ${defaultTime}`,
        `Exact Pillar Counts Required (MUST match these exact totals):\n${pillarTargets.map((p) => `- ${p.pillar}: ${p.count} posts`).join('\n')}`,
        `Total Posts Required: ${totalPosts}`,
        `Monthly Context / Launches / Key Dates: ${briefNotes || 'General evergreen month'}`,
        `Instructions:`,
        `- Return EXACTLY ${totalPosts} skeleton items matching the exact pillar counts above.`,
        `- Distribute platforms evenly across ${platforms.join(', ')}.`,
        `- Schedule dates chronologically using the Preferred Posting Dates (${availableDates[0]} to ${availableDates[availableDates.length - 1]}). If there are more posts than dates, place 2 posts on key dates across different platforms.`,
        `- When the brief mentions a launch, promo, or multi-day story arc, assign a shared short slug to campaignId (e.g. "winter-roast-launch") across its Teaser -> Launch -> Recap posts; otherwise set campaignId to null or empty string.`,
        `- Make each topicAngle concrete, specific to ${brand.name}, and non-repetitive (1 crisp line).`,
      ].join('\n\n'),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            skeleton: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
                  platform: { type: Type.STRING, enum: ALL_PLATFORMS },
                  pillar: { type: Type.STRING },
                  topicAngle: { type: Type.STRING },
                  campaignId: { type: Type.STRING, description: 'Short campaign slug or empty string if standalone.' },
                },
                required: ['scheduledDate', 'platform', 'pillar', 'topicAngle', 'campaignId'],
              },
            },
          },
          required: ['skeleton'],
        },
      },
    });

    const parsed = parseJsonSafe<{
      skeleton?: Array<{
        scheduledDate: string;
        platform: Platform;
        pillar: string;
        topicAngle: string;
        campaignId: string;
      }>;
    }>(response.text, { skeleton: [] });

    const rawItems = parsed.skeleton ?? [];
    // Deterministically enforce exact pillar counts and valid platforms/dates
    const expectedSlots: Array<{ pillar: string; platform: Platform }> = [];
    let platformCursor = 0;
    for (const target of pillarTargets) {
      for (let i = 0; i < target.count; i++) {
        expectedSlots.push({
          pillar: target.pillar,
          platform: platforms[platformCursor % platforms.length],
        });
        platformCursor++;
      }
    }

    const usedIndexes = new Set<number>();
    const normalized: SkeletonItem[] = [];

    // First pass: match AI items to exact expected pillar slots
    for (let slotIdx = 0; slotIdx < expectedSlots.length; slotIdx++) {
      const slot = expectedSlots[slotIdx];
      let matchIdx = rawItems.findIndex(
        (item, idx) =>
          !usedIndexes.has(idx) &&
          item.pillar?.toLowerCase().trim() === slot.pillar.toLowerCase().trim()
      );
      if (matchIdx === -1) {
        matchIdx = rawItems.findIndex((_, idx) => !usedIndexes.has(idx));
      }

      const aiItem = matchIdx !== -1 ? rawItems[matchIdx] : undefined;
      if (matchIdx !== -1) usedIndexes.add(matchIdx);

      const fallbackDate =
        availableDates[Math.min(availableDates.length - 1, Math.floor((slotIdx * availableDates.length) / expectedSlots.length))];
      const validDate =
        aiItem?.scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(aiItem.scheduledDate)
          ? aiItem.scheduledDate
          : fallbackDate;

      const validPlatform =
        aiItem?.platform && platforms.includes(aiItem.platform)
          ? aiItem.platform
          : slot.platform;

      normalized.push({
        id: `skel_${slotIdx + 1}_${Date.now().toString(36)}`,
        scheduledDate: validDate,
        scheduledTime: defaultTime || '09:00',
        platform: validPlatform,
        pillar: slot.pillar,
        topicAngle: aiItem?.topicAngle?.trim() || `${slot.pillar} spotlight for ${brand.name}`,
        campaignId: aiItem?.campaignId?.trim() ? aiItem.campaignId.trim() : null,
      });
    }

    normalized.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    return res.json({ skeleton: normalized });
  } catch (err) {
    console.error('Skeleton generation error:', err);
    const formatted = formatUpstreamAiError(err, 'Failed to generate topic skeleton.');
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. AI Call 2: Sequential Batch Post Writer (Enforcing PLATFORM_RULES, Rule 1, Rule 2)
app.post('/api/ai/generate-batch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { brand, briefNotes, batchItems, previousLedger } = req.body as {
      brand: Brand;
      briefNotes: string;
      batchItems: SkeletonItem[];
      previousLedger: RollingLedgerEntry[];
    };

    if (!brand || !Array.isArray(batchItems) || batchItems.length === 0) {
      return res.status(400).json({ error: 'Brand and non-empty batchItems are required.' });
    }

    const ai = getGeminiClient();
    const currentYear = new Date().getFullYear();

    const activePlatforms = Array.from(new Set(batchItems.map((b) => b.platform)));
    const platformRuleText = activePlatforms
      .map((p) => {
        const r = PLATFORM_RULES[p];
        return `### ${p}\n- Hook: ${r.hookRule}\n- Structure: ${r.structureRule}\n- Length: ${r.lengthRule}\n- CTA: ${r.ctaRule}\n- Hashtags: ${r.minHashtags}-${r.maxHashtags} tags max`;
      })
      .join('\n\n');

    const ledgerSummary =
      (previousLedger ?? []).length > 0
        ? previousLedger
            .map((entry, idx) => `${idx + 1}. Hook: "${entry.hook}" | Angle: "${entry.topicAngle}" | CTA: "${entry.cta}"`)
            .join('\n')
        : 'None yet (this is the first batch).';

    const prompt = [
      `You are writing production-ready social media posts for "${brand.name}".`,
      `## Brand Voice & Guidelines\n${brand.voiceGuidelines}`,
      `## Banned Words (NEVER use any of these)\n${brand.bannedWords.join(', ') || 'None'}`,
      `## Real Example Posts (Match this style, rhythm, and specificity)\n${brand.samplePosts.map((s, i) => `Example ${i + 1}:\n${s}`).join('\n\n') || 'None provided'}`,
      `## Approved Standard CTAs (Prefer/adapt these naturally)\n${brand.standardCtas.join('\n') || 'Conversational CTA'}`,
      `## Brand Verified Hashtag Bank (STRICT RULE: Populate "hashtags" ONLY from this exact list!)\n${brand.verifiedHashtags.join(', ') || '(Empty — leave "hashtags" as [] and put ideas in "suggestedHashtags")'}`,
      `## Monthly Brief Notes\n${briefNotes || 'None'}`,
      `## Platform Formatting Rulebook\n${platformRuleText}`,
      `## Rolling Context Ledger (Earlier posts this month — DO NOT repeat these hooks, angles, or CTAs!)\n${ledgerSummary}`,
      `## Batch Items to Write (${batchItems.length} posts — preserve each item's exact "skeletonId", "scheduledDate", "platform", "pillar", "campaignId")\n${JSON.stringify(
        batchItems.map((item) => ({
          skeletonId: item.id,
          scheduledDate: item.scheduledDate,
          scheduledTime: item.scheduledTime,
          platform: item.platform,
          pillar: item.pillar,
          topicAngle: item.topicAngle,
          campaignId: item.campaignId,
        })),
        null,
        2
      )}`,
      `## Critical Output Rules:\n` +
        `1. For posts sharing the same campaignId, craft a cohesive multi-post narrative arc (e.g. Teaser -> Launch -> Recap).\n` +
        `2. "hashtags" MUST ONLY contain tags copied verbatim from the Brand Verified Hashtag Bank above, respecting each platform's max count.\n` +
        `3. Put any additional fresh hashtag ideas NOT in the Verified Bank into "suggestedHashtags" (never include past years < ${currentYear}).\n` +
        `4. Every "hook" must be uniquely phrased — never reuse opening words or structures from the Rolling Context Ledger or other posts in this batch.\n` +
        `5. For X (Twitter), hook + caption + cta combined MUST be <= 280 characters total.`,
    ].join('\n\n');

    const response = await generateWithRetry(ai, {
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            posts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  skeletonId: { type: Type.STRING },
                  visualBrief: { type: Type.STRING },
                  hook: { type: Type.STRING },
                  caption: { type: Type.STRING },
                  cta: { type: Type.STRING },
                  hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  suggestedHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['skeletonId', 'visualBrief', 'hook', 'caption', 'cta', 'hashtags', 'suggestedHashtags'],
              },
            },
          },
          required: ['posts'],
        },
      },
    });

    const parsed = parseJsonSafe<{
      posts?: Array<{
        skeletonId: string;
        visualBrief: string;
        hook: string;
        caption: string;
        cta: string;
        hashtags: string[];
        suggestedHashtags: string[];
      }>;
    }>(response.text, { posts: [] });

    const generatedBySkeletonId = new Map((parsed.posts ?? []).map((p) => [p.skeletonId, p]));
    const accumulatedHooks: string[] = (previousLedger ?? []).map((e) => e.hook);
    const finalizedBatch = [];

    for (let i = 0; i < batchItems.length; i++) {
      const skel = batchItems[i];
      const gen = generatedBySkeletonId.get(skel.id) ?? parsed.posts?.[i];

      let hook = gen?.hook?.trim() || `${skel.topicAngle}`;
      let caption = gen?.caption?.trim() || `Sharing insights on ${skel.topicAngle}.`;
      let cta = gen?.cta?.trim() || (brand.standardCtas[0] ?? 'Share your thoughts below.');
      const visualBrief = gen?.visualBrief?.trim() || `Clean ${skel.platform} visual highlighting ${skel.topicAngle}.`;

      // Rule 2: Concrete Hook Uniqueness Check (Jaccard > 0.55 or identical first 4 non-stop words)
      const conflict = findConflictingHook(hook, accumulatedHooks);
      if (conflict) {
        for (let attempt = 0; attempt < 2; attempt++) {
          const rewritten = await regenerateConflictingHook(ai, {
            brand,
            platform: skel.platform,
            pillar: skel.pillar,
            topicAngle: skel.topicAngle,
            caption,
            conflictingHooks: accumulatedHooks,
            attemptedHook: hook,
          });
          hook = rewritten;
          if (!findConflictingHook(hook, accumulatedHooks)) break;
        }
      }
      accumulatedHooks.push(hook);

      // Platform constraint check for X (280 chars combined)
      if (skel.platform === 'X') {
        const combined = [hook, caption, cta].filter(Boolean).join('\n\n');
        if (combined.length > 280) {
          const maxBodyLen = Math.max(40, 272 - hook.length - cta.length);
          if (caption.length > maxBodyLen) {
            caption = `${caption.slice(0, maxBodyLen - 3).trim()}...`;
          }
          const stillCombined = [hook, caption, cta].filter(Boolean).join('\n\n');
          if (stillCombined.length > 280) {
            cta = cta.slice(0, Math.max(15, 276 - hook.length - caption.length)).trim();
          }
        }
      }

      // Rule 1: Strictly partition Verified vs Suggested + strip past-year hashtags
      const { hashtags, suggestedHashtags } = partitionVerifiedAndSuggestedHashtags(
        gen?.hashtags ?? [],
        gen?.suggestedHashtags ?? [],
        brand.verifiedHashtags ?? [],
        skel.platform,
        currentYear
      );

      finalizedBatch.push({
        skeletonId: skel.id,
        scheduledDate: skel.scheduledDate,
        scheduledTime: skel.scheduledTime,
        platform: skel.platform,
        pillar: skel.pillar,
        campaignId: skel.campaignId,
        topicAngle: skel.topicAngle,
        visualBrief,
        hook,
        caption,
        cta,
        hashtags,
        suggestedHashtags,
      });
    }

    return res.json({ posts: finalizedBatch });
  } catch (err) {
    console.error('Batch generation error:', err);
    const formatted = formatUpstreamAiError(err, 'Failed to generate batch posts.');
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Per-Post Quick AI Actions (Regenerate Post, Rewrite Hook, Make Shorter, Adapt for Platform)
app.post('/api/ai/post-action', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { brand, post, action, targetPlatform, existingHooks } = req.body as {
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
      existingHooks?: string[];
    };

    if (!brand || !post || !action) {
      return res.status(400).json({ error: 'Brand, post, and action are required.' });
    }

    const effectivePlatform: Platform =
      action === 'adapt_platform' && targetPlatform ? targetPlatform : post.platform;
    const rule = PLATFORM_RULES[effectivePlatform];
    const currentYear = new Date().getFullYear();
    const ai = getGeminiClient();

    const actionDirective: Record<QuickAiAction, string> = {
      regenerate: 'Write a completely fresh variation of visualBrief, hook, caption, and cta for this topic.',
      rewrite_hook: 'Keep the core body message aligned, but write a sharper, distinct opening hook.',
      make_shorter: 'Tighten and condense the caption by ~40% while keeping the hook punchy and preserving clarity.',
      adapt_platform: `Adapt the entire post specifically for ${effectivePlatform}, following ${effectivePlatform}'s formatting rulebook strictly.`,
    };

    const response = await generateWithRetry(ai, {
      contents: [
        `Perform this edit action: ${actionDirective[action]}`,
        `Brand: ${brand.name}`,
        `Voice Guidelines: ${brand.voiceGuidelines}`,
        `Banned Words: ${brand.bannedWords.join(', ') || 'None'}`,
        `Verified Hashtag Bank (ONLY use tags from this list in "hashtags"): ${brand.verifiedHashtags.join(', ') || 'None'}`,
        `Target Platform: ${effectivePlatform}`,
        `Platform Rules:\n- Hook: ${rule.hookRule}\n- Structure: ${rule.structureRule}\n- Length: ${rule.lengthRule}\n- CTA: ${rule.ctaRule}\n- Hashtags: ${rule.minHashtags}-${rule.maxHashtags} max`,
        `Current Post:\nPillar: ${post.pillar}\nTopic Angle: ${post.topicAngle}\nVisual Brief: ${post.visualBrief}\nHook: ${post.hook}\nCaption: ${post.caption}\nCTA: ${post.cta}`,
        `Existing hooks in calendar to avoid duplicating:\n${(existingHooks ?? []).slice(0, 30).map((h) => `- ${h}`).join('\n') || 'None'}`,
      ].join('\n\n'),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visualBrief: { type: Type.STRING },
            hook: { type: Type.STRING },
            caption: { type: Type.STRING },
            cta: { type: Type.STRING },
            hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['visualBrief', 'hook', 'caption', 'cta', 'hashtags', 'suggestedHashtags'],
        },
      },
    });

    const parsed = parseJsonSafe<{
      visualBrief?: string;
      hook?: string;
      caption?: string;
      cta?: string;
      hashtags?: string[];
      suggestedHashtags?: string[];
    }>(response.text, {});

    let nextHook = parsed.hook?.trim() || post.hook;
    let nextCaption = parsed.caption?.trim() || post.caption;
    let nextCta = parsed.cta?.trim() || post.cta;
    const nextVisualBrief = parsed.visualBrief?.trim() || post.visualBrief;

    if (existingHooks && existingHooks.length > 0 && findConflictingHook(nextHook, existingHooks)) {
      nextHook = await regenerateConflictingHook(ai, {
        brand,
        platform: effectivePlatform,
        pillar: post.pillar,
        topicAngle: post.topicAngle,
        caption: nextCaption,
        conflictingHooks: existingHooks,
        attemptedHook: nextHook,
      });
    }

    if (effectivePlatform === 'X') {
      const combined = [nextHook, nextCaption, nextCta].filter(Boolean).join('\n\n');
      if (combined.length > 280) {
        const maxBody = Math.max(40, 272 - nextHook.length - nextCta.length);
        if (nextCaption.length > maxBody) {
          nextCaption = `${nextCaption.slice(0, maxBody - 3).trim()}...`;
        }
      }
    }

    const { hashtags, suggestedHashtags } = partitionVerifiedAndSuggestedHashtags(
      parsed.hashtags ?? post.hashtags,
      parsed.suggestedHashtags ?? post.suggestedHashtags,
      brand.verifiedHashtags ?? [],
      effectivePlatform,
      currentYear
    );

    return res.json({
      platform: effectivePlatform,
      visualBrief: nextVisualBrief,
      hook: nextHook,
      caption: nextCaption,
      cta: nextCta,
      hashtags,
      suggestedHashtags,
    });
  } catch (err) {
    console.error('Post quick action error:', err);
    const formatted = formatUpstreamAiError(err, 'Failed to run AI post action.');
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
