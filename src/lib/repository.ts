import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase.ts';
import type { Brand, Calendar, Post, PostStatus, ReviewLinkHeader, ReviewPost } from '../shared/types.ts';

export class VersionConflictError extends Error {
  statusCode = 409;
  latestVersion: number;

  constructor(message: string, latestVersion: number) {
    super(message);
    this.name = 'VersionConflictError';
    this.latestVersion = latestVersion;
  }
}

export function generateId(prefix: string): string {
  const randomBytes = new Uint8Array(8);
  crypto.getRandomValues(randomBytes);
  const hex = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${hex}`;
}

export function generateMagicToken(): string {
  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  return Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 36);
}

function toReviewPostPayload(post: Post) {
  return {
    postId: post.id,
    calendarId: post.calendarId,
    userId: post.userId,
    scheduledDate: post.scheduledDate,
    scheduledTime: post.scheduledTime,
    platform: post.platform,
    pillar: post.pillar,
    campaignId: post.campaignId ?? null,
    topicAngle: post.topicAngle,
    visualBrief: post.visualBrief,
    hook: post.hook,
    caption: post.caption,
    cta: post.cta,
    hashtags: post.hashtags,
    status: post.status,
    version: post.version,
    clientComment: post.clientComment ?? null,
    commentResolved: post.commentResolved,
    updatedAt: serverTimestamp(),
  };
}

// ---------------- BRANDS ----------------

export function subscribeBrands(
  userId: string,
  onChange: (brands: Brand[]) => void
): Unsubscribe {
  const q = query(collection(db, 'brands'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Brand, 'id'>),
      }));
      items.sort((a, b) => a.name.localeCompare(b.name));
      onChange(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'brands')
  );
}

export async function saveBrand(
  userId: string,
  input: Omit<Brand, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || generateId('brand');
  const ref = doc(db, 'brands', id);
  try {
    if (existingId) {
      await updateDoc(ref, {
        name: input.name.trim(),
        voiceGuidelines: input.voiceGuidelines.trim(),
        bannedWords: input.bannedWords,
        samplePosts: input.samplePosts,
        standardCtas: input.standardCtas,
        verifiedHashtags: input.verifiedHashtags,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId,
        name: input.name.trim(),
        voiceGuidelines: input.voiceGuidelines.trim(),
        bannedWords: input.bannedWords,
        samplePosts: input.samplePosts,
        standardCtas: input.standardCtas,
        verifiedHashtags: input.verifiedHashtags,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, `brands/${id}`);
  }
}

export async function deleteBrand(brandId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'brands', brandId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `brands/${brandId}`);
  }
}

export async function seedSampleBrand(userId: string): Promise<string> {
  return saveBrand(userId, {
    name: 'Northstar Roasters',
    voiceGuidelines:
      "Warm, craft-obsessed, grounded specialty coffee roaster speaking to home espresso enthusiasts and boutique café buyers. Direct, sensory language (origin, roast curve, extraction) with zero corporate jargon. Do's: share concrete brewing numbers, farmer stories, and practical tasting tips. Don'ts: never sound hypey, avoid exclamation spam, never use generic coffee clichés.",
    bannedWords: ['synergy', 'disrupt', 'game-changer', 'elevate your morning', 'liquid gold', 'unlock'],
    samplePosts: [
      'Most bitter espresso shots are not over-extracted—they are under-dosed by 1.2 grams. Before changing your grind setting, weigh your basket dry and aim for a 1:2.1 ratio in 29 seconds.',
      'Harvest week in Huila starts at 5:15 a.m. when cherries still hold overnight mountain chill. We cup every micro-lot within 48 hours of milling before locking our winter allocation.',
      'A washed Ethiopian coffee does not need dark roast sugar to taste sweet. Drop the charge temperature by 4°C and watch jasmine and bergamot open up cleanly.',
    ],
    standardCtas: [
      'What brew ratio is dialed in on your bar this week?',
      'Save this recipe card for your Saturday morning pull.',
      'Reply with your grinder setup and we will suggest a starting click range.',
      'Order the fresh Tuesday roast window before 4 p.m. via the link in bio.',
    ],
    verifiedHashtags: [
      '#SpecialtyCoffee',
      '#SingleOrigin',
      '#EspressoDialIn',
      '#CoffeeRoastery',
      '#DirectTradeCoffee',
      '#HomeBarista',
      '#PourOverCoffee',
      '#CoffeeScience',
      '#SmallBatchRoast',
      '#NorthstarRoasters',
      '#MorningExtraction',
      '#CafeQuality',
      '#RoastProfile',
      '#FilterCoffee',
      '#CoffeeCraft',
      '#TraceableCoffee',
      '#BaristaTips',
      '#FreshlyRoasted',
    ],
  });
}

// ---------------- CALENDARS & POSTS ----------------

export function subscribeCalendars(
  userId: string,
  onChange: (calendars: Calendar[]) => void
): Unsubscribe {
  const q = query(collection(db, 'calendars'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Calendar, 'id'>),
      }));
      items.sort((a, b) => (b.year * 100 + b.month) - (a.year * 100 + a.month));
      onChange(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'calendars')
  );
}

export async function createCalendarWithPosts(params: {
  userId: string;
  brand: Brand;
  month: number;
  year: number;
  platforms: Calendar['platforms'];
  postingDays: Calendar['postingDays'];
  defaultTime: string;
  pillarTargets: Calendar['pillarTargets'];
  briefNotes: string;
  posts: Array<Omit<Post, 'id' | 'userId' | 'calendarId' | 'createdAt' | 'updatedAt'>>;
}): Promise<{ calendarId: string; magicLinkToken: string }> {
  const calendarId = generateId('cal');
  const magicLinkToken = generateMagicToken();
  const safeTime = /^\d{2}:\d{2}$/.test(params.defaultTime) ? params.defaultTime : '09:00';
  const safeBrandName = params.brand.name.trim().slice(0, 100) || 'Brand';
  const safeBriefNotes = params.briefNotes.trim().slice(0, 4000);
  const safeTargets = params.pillarTargets.slice(0, 10).map((t) => ({
    pillar: String(t.pillar || 'General').trim().slice(0, 80) || 'General',
    count: Math.max(1, Number(t.count) || 1),
  }));

  try {
    const batch = writeBatch(db);
    const calRef = doc(db, 'calendars', calendarId);
    batch.set(calRef, {
      userId: params.userId,
      brandId: params.brand.id,
      brandName: safeBrandName,
      month: params.month,
      year: params.year,
      platforms: params.platforms.slice(0, 4),
      postingDays: params.postingDays.slice(0, 7),
      defaultTime: safeTime,
      pillarTargets: safeTargets,
      briefNotes: safeBriefNotes,
      magicLinkToken,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const reviewLinkRef = doc(db, 'review_links', magicLinkToken);
    batch.set(reviewLinkRef, {
      userId: params.userId,
      calendarId,
      brandName: safeBrandName,
      month: params.month,
      year: params.year,
      platforms: params.platforms.slice(0, 4),
      magicLinkToken,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    // Commit posts in chunks of 100 writes (50 posts = 100 docs across /posts and /review_links/posts)
    const chunkSize = 100;
    for (let i = 0; i < params.posts.length; i += chunkSize) {
      const postBatch = writeBatch(db);
      const slice = params.posts.slice(i, i + chunkSize);
      for (const p of slice) {
        const postId = generateId('post');
        const fullPost: Post = {
          ...p,
          id: postId,
          userId: params.userId,
          calendarId,
          scheduledDate: /^\d{4}-\d{2}-\d{2}$/.test(p.scheduledDate)
            ? p.scheduledDate
            : `${params.year}-${String(params.month).padStart(2, '0')}-01`,
          scheduledTime: /^\d{2}:\d{2}$/.test(p.scheduledTime) ? p.scheduledTime : safeTime,
          pillar: (p.pillar || 'General').trim().slice(0, 80) || 'General',
          campaignId: p.campaignId ? p.campaignId.trim().slice(0, 64) : null,
          topicAngle: (p.topicAngle || 'Monthly post').trim().slice(0, 300) || 'Monthly post',
          visualBrief: (p.visualBrief || '').trim().slice(0, 600),
          hook: (p.hook || '').trim().slice(0, 400),
          caption: (p.caption || '').trim().slice(0, 4000),
          cta: (p.cta || '').trim().slice(0, 400),
          hashtags: (p.hashtags ?? []).slice(0, 30).map((t) => t.slice(0, 60)),
          suggestedHashtags: (p.suggestedHashtags ?? []).slice(0, 30).map((t) => t.slice(0, 60)),
        };
        postBatch.set(doc(db, 'posts', postId), {
          userId: fullPost.userId,
          calendarId: fullPost.calendarId,
          scheduledDate: fullPost.scheduledDate,
          scheduledTime: fullPost.scheduledTime,
          platform: fullPost.platform,
          pillar: fullPost.pillar,
          campaignId: fullPost.campaignId ?? null,
          topicAngle: fullPost.topicAngle,
          visualBrief: fullPost.visualBrief,
          hook: fullPost.hook,
          caption: fullPost.caption,
          cta: fullPost.cta,
          hashtags: fullPost.hashtags,
          suggestedHashtags: fullPost.suggestedHashtags,
          status: fullPost.status,
          version: fullPost.version,
          clientComment: fullPost.clientComment ?? null,
          commentResolved: fullPost.commentResolved,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        postBatch.set(
          doc(db, 'review_links', magicLinkToken, 'posts', postId),
          toReviewPostPayload(fullPost)
        );
      }
      await postBatch.commit();
    }

    return { calendarId, magicLinkToken };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `calendars/${calendarId}`);
  }
}

export function subscribeCalendarPosts(
  userId: string,
  calendarId: string,
  magicLinkToken: string,
  onChange: (posts: Post[]) => void
): Unsubscribe {
  const postsQuery = query(
    collection(db, 'posts'),
    where('userId', '==', userId),
    where('calendarId', '==', calendarId)
  );

  let latestAgencyPosts: Post[] = [];
  let latestReviewMap = new Map<string, ReviewPost>();

  const emitMerged = () => {
    const merged = latestAgencyPosts.map((p) => {
      const rev = latestReviewMap.get(p.id);
      if (rev && rev.version === p.version) {
        // Reconcile client review feedback onto agency view immediately
        if (
          rev.status !== p.status ||
          rev.clientComment !== p.clientComment ||
          rev.commentResolved !== p.commentResolved
        ) {
          // Persist reconciliation silently back to /posts/{postId}
          void updateDoc(doc(db, 'posts', p.id), {
            status: rev.status,
            clientComment: rev.clientComment ?? null,
            commentResolved: rev.commentResolved,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          return {
            ...p,
            status: rev.status,
            clientComment: rev.clientComment ?? null,
            commentResolved: rev.commentResolved,
          };
        }
      }
      return p;
    });
    merged.sort((a, b) => `${a.scheduledDate} ${a.scheduledTime}`.localeCompare(`${b.scheduledDate} ${b.scheduledTime}`));
    onChange(merged);
  };

  const unsubPosts = onSnapshot(
    postsQuery,
    (snapshot) => {
      latestAgencyPosts = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Post, 'id'>),
      }));
      emitMerged();
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'posts')
  );

  const reviewPostsRef = collection(db, 'review_links', magicLinkToken, 'posts');
  const unsubReview = onSnapshot(
    reviewPostsRef,
    (snapshot) => {
      const nextMap = new Map<string, ReviewPost>();
      for (const d of snapshot.docs) {
        nextMap.set(d.id, d.data() as ReviewPost);
      }
      latestReviewMap = nextMap;
      emitMerged();
    },
    (error) => handleFirestoreError(error, OperationType.LIST, `review_links/${magicLinkToken}/posts`)
  );

  return () => {
    unsubPosts();
    unsubReview();
  };
}

/**
 * Rule 3: Edits to visualBrief, hook, caption, cta, or hashtags increment version (+1)
 * and reset Approved -> Pending Review (preserving Needs Revision until explicitly resolved).
 */
export async function updatePostAgency(
  existing: Post,
  magicLinkToken: string,
  patch: Partial<
    Pick<
      Post,
      | 'scheduledDate'
      | 'scheduledTime'
      | 'platform'
      | 'pillar'
      | 'campaignId'
      | 'topicAngle'
      | 'visualBrief'
      | 'hook'
      | 'caption'
      | 'cta'
      | 'hashtags'
      | 'suggestedHashtags'
      | 'status'
    >
  >
): Promise<void> {
  const contentEdited =
    (patch.visualBrief !== undefined && patch.visualBrief !== existing.visualBrief) ||
    (patch.hook !== undefined && patch.hook !== existing.hook) ||
    (patch.caption !== undefined && patch.caption !== existing.caption) ||
    (patch.cta !== undefined && patch.cta !== existing.cta) ||
    (patch.hashtags !== undefined &&
      JSON.stringify(patch.hashtags) !== JSON.stringify(existing.hashtags)) ||
    (patch.platform !== undefined && patch.platform !== existing.platform);

  let nextVersion = existing.version;
  let nextStatus: PostStatus = patch.status ?? existing.status;

  if (contentEdited) {
    nextVersion = existing.version + 1;
    if (existing.status === 'Approved') {
      nextStatus = 'Pending Review';
    } else if (existing.status === 'Needs Revision') {
      nextStatus = 'Needs Revision';
    }
  }

  const updated: Post = {
    ...existing,
    ...patch,
    version: nextVersion,
    status: nextStatus,
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'posts', existing.id), {
      scheduledDate: updated.scheduledDate,
      scheduledTime: updated.scheduledTime,
      platform: updated.platform,
      pillar: updated.pillar,
      campaignId: updated.campaignId ?? null,
      topicAngle: updated.topicAngle,
      visualBrief: updated.visualBrief,
      hook: updated.hook,
      caption: updated.caption,
      cta: updated.cta,
      hashtags: updated.hashtags,
      suggestedHashtags: updated.suggestedHashtags,
      status: updated.status,
      version: updated.version,
      updatedAt: serverTimestamp(),
    });
    batch.update(
      doc(db, 'review_links', magicLinkToken, 'posts', existing.id),
      toReviewPostPayload(updated)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${existing.id}`);
  }
}

/**
 * Rule 3: Mark Revised & Send for Re-Review
 * Increments version, sets commentResolved = true, moves status to Pending Review.
 */
export async function markPostRevisedAndSend(post: Post, magicLinkToken: string): Promise<void> {
  const updated: Post = {
    ...post,
    version: post.version + 1,
    commentResolved: true,
    status: 'Pending Review',
  };
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'posts', post.id), {
      version: updated.version,
      commentResolved: true,
      status: 'Pending Review',
      updatedAt: serverTimestamp(),
    });
    batch.update(
      doc(db, 'review_links', magicLinkToken, 'posts', post.id),
      toReviewPostPayload(updated)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${post.id}`);
  }
}

export async function addManualPost(
  userId: string,
  calendar: Calendar,
  input: Omit<Post, 'id' | 'userId' | 'calendarId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const postId = generateId('post');
  const fullPost: Post = {
    ...input,
    id: postId,
    userId,
    calendarId: calendar.id,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'posts', postId), {
      userId,
      calendarId: calendar.id,
      scheduledDate: fullPost.scheduledDate,
      scheduledTime: fullPost.scheduledTime,
      platform: fullPost.platform,
      pillar: fullPost.pillar,
      campaignId: fullPost.campaignId ?? null,
      topicAngle: fullPost.topicAngle,
      visualBrief: fullPost.visualBrief,
      hook: fullPost.hook,
      caption: fullPost.caption,
      cta: fullPost.cta,
      hashtags: fullPost.hashtags,
      suggestedHashtags: fullPost.suggestedHashtags,
      status: fullPost.status,
      version: fullPost.version,
      clientComment: fullPost.clientComment ?? null,
      commentResolved: fullPost.commentResolved,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'review_links', calendar.magicLinkToken, 'posts', postId),
      toReviewPostPayload(fullPost)
    );
    await batch.commit();
    return postId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
  }
}

export async function deletePostAgency(postId: string, magicLinkToken: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'posts', postId));
    batch.delete(doc(db, 'review_links', magicLinkToken, 'posts', postId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function bulkMoveDraftsToPendingReview(
  posts: Post[],
  magicLinkToken: string
): Promise<number> {
  const drafts = posts.filter((p) => p.status === 'Draft');
  if (drafts.length === 0) return 0;
  try {
    const batch = writeBatch(db);
    for (const p of drafts) {
      batch.update(doc(db, 'posts', p.id), {
        status: 'Pending Review',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'review_links', magicLinkToken, 'posts', p.id), {
        status: 'Pending Review',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return drafts.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `review_links/${magicLinkToken}`);
  }
}

export async function promoteSuggestedHashtag(
  brand: Brand,
  post: Post,
  magicLinkToken: string,
  tag: string
): Promise<void> {
  const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
  const updatedBank = Array.from(new Set([...brand.verifiedHashtags, cleanTag]));
  const updatedPostHashtags = Array.from(new Set([...post.hashtags, cleanTag]));
  const updatedSuggested = post.suggestedHashtags.filter(
    (t) => t.toLowerCase() !== cleanTag.toLowerCase()
  );

  const nextVersion = post.version + 1;
  const nextStatus: PostStatus =
    post.status === 'Approved' ? 'Pending Review' : post.status;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'brands', brand.id), {
      verifiedHashtags: updatedBank,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'posts', post.id), {
      hashtags: updatedPostHashtags,
      suggestedHashtags: updatedSuggested,
      version: nextVersion,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'review_links', magicLinkToken, 'posts', post.id), {
      hashtags: updatedPostHashtags,
      version: nextVersion,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${post.id}`);
  }
}

// ---------------- ZERO-LOGIN MAGIC LINK CLIENT REVIEW ----------------

export async function fetchReviewLinkData(magicToken: string): Promise<{
  header: ReviewLinkHeader | null;
  posts: ReviewPost[];
}> {
  try {
    const headerSnap = await getDoc(doc(db, 'review_links', magicToken));
    if (!headerSnap.exists()) {
      return { header: null, posts: [] };
    }
    const header = headerSnap.data() as ReviewLinkHeader;
    const postsSnap = await getDocs(collection(db, 'review_links', magicToken, 'posts'));
    const posts = postsSnap.docs.map((d) => d.data() as ReviewPost);
    posts.sort((a, b) => `${a.scheduledDate} ${a.scheduledTime}`.localeCompare(`${b.scheduledDate} ${b.scheduledTime}`));
    return { header, posts };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `review_links/${magicToken}`);
  }
}

export async function clientApprovePost(
  magicToken: string,
  postId: string,
  loadedVersion: number
): Promise<void> {
  const ref = doc(db, 'review_links', magicToken, 'posts', postId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error('Post not found.');
      }
      const data = snap.data() as ReviewPost;
      if (data.version !== loadedVersion) {
        throw new VersionConflictError(
          `This post was updated by the agency (now v${data.version}). Reload to review the latest copy before approving.`,
          data.version
        );
      }
      if (!data.commentResolved) {
        throw new Error('This post has an unresolved revision comment and cannot be approved yet.');
      }
      if (data.status !== 'Pending Review') {
        throw new Error(`Only posts in Pending Review can be approved (current status: ${data.status}).`);
      }
      tx.update(ref, {
        status: 'Approved',
        commentResolved: true,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof VersionConflictError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `review_links/${magicToken}/posts/${postId}`);
  }
}

export async function clientRequestEdit(
  magicToken: string,
  postId: string,
  loadedVersion: number,
  comment: string
): Promise<void> {
  const trimmed = comment.trim();
  if (!trimmed) {
    throw new Error('Please describe the requested edit before submitting.');
  }
  const ref = doc(db, 'review_links', magicToken, 'posts', postId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error('Post not found.');
      }
      const data = snap.data() as ReviewPost;
      if (data.version !== loadedVersion) {
        throw new VersionConflictError(
          `This post was updated by the agency (now v${data.version}). Reload to see the latest version before requesting edits.`,
          data.version
        );
      }
      tx.update(ref, {
        status: 'Needs Revision',
        clientComment: trimmed,
        commentResolved: false,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof VersionConflictError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `review_links/${magicToken}/posts/${postId}`);
  }
}

export async function clientApproveAllPending(
  magicToken: string,
  visiblePosts: ReviewPost[]
): Promise<{ approvedCount: number; conflictCount: number }> {
  const eligible = visiblePosts.filter(
    (p) => p.status === 'Pending Review' && p.commentResolved === true
  );
  let approvedCount = 0;
  let conflictCount = 0;

  for (const post of eligible) {
    try {
      await clientApprovePost(magicToken, post.postId, post.version);
      approvedCount++;
    } catch (err) {
      if (err instanceof VersionConflictError) {
        conflictCount++;
      } else {
        throw err;
      }
    }
  }
  return { approvedCount, conflictCount };
}
