import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  MessageSquare,
  MessageSquareWarning,
  RefreshCw,
} from 'lucide-react';
import {
  VersionConflictError,
  clientApproveAllPending,
  clientApprovePost,
  clientRequestEdit,
  fetchReviewLinkData,
} from '../lib/repository.ts';
import type { Platform, PostStatus, ReviewLinkHeader, ReviewPost } from '../shared/types.ts';

interface ClientReviewPageProps {
  magicToken: string;
  onExitPreview?: () => void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const PLATFORM_ACCENT: Record<Platform, string> = {
  LinkedIn: 'text-sky-700',
  Instagram: 'text-fuchsia-700',
  X: 'text-slate-950',
  Facebook: 'text-indigo-700',
};

function ClientStatusLabel({ status }: { status: PostStatus }) {
  if (status === 'Approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
        <CheckCircle2 className="w-4 h-4" />
        <span>Approved</span>
      </span>
    );
  }
  if (status === 'Needs Revision') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-700">
        <MessageSquareWarning className="w-4 h-4" />
        <span>Needs Revision</span>
      </span>
    );
  }
  if (status === 'Pending Review') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-700">
        <Clock className="w-4 h-4" />
        <span>Pending Review</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600">
      <span>Draft</span>
    </span>
  );
}

export function ClientReviewPage({ magicToken, onExitPreview }: ClientReviewPageProps) {
  const [header, setHeader] = useState<ReviewLinkHeader | null>(null);
  const [posts, setPosts] = useState<ReviewPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [commentPostId, setCommentPostId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchReviewLinkData(magicToken);
      setHeader(data.header);
      setPosts(data.posts);
      setConflictMessage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load review calendar.');
    } finally {
      setLoading(false);
    }
  }, [magicToken]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleApprove = async (post: ReviewPost) => {
    setBusyPostId(post.postId);
    setError(null);
    setConflictMessage(null);
    setSubmitNotice(null);
    try {
      await clientApprovePost(magicToken, post.postId, post.version);
      setPosts((prev) =>
        prev.map((p) => (p.postId === post.postId ? { ...p, status: 'Approved' } : p))
      );
      setSubmitNotice(`Approved ${post.platform} post for ${post.scheduledDate}. Your decision is synced with the agency.`);
    } catch (err) {
      if (err instanceof VersionConflictError) {
        setConflictMessage(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to approve post.');
      }
    } finally {
      setBusyPostId(null);
    }
  };

  const handleSubmitEditRequest = async (post: ReviewPost) => {
    if (!commentText.trim()) return;
    setBusyPostId(post.postId);
    setError(null);
    setConflictMessage(null);
    setSubmitNotice(null);
    try {
      await clientRequestEdit(magicToken, post.postId, post.version, commentText);
      const savedComment = commentText.trim();
      setPosts((prev) =>
        prev.map((p) =>
          p.postId === post.postId
            ? {
                ...p,
                status: 'Needs Revision',
                clientComment: savedComment,
                commentResolved: false,
              }
            : p
        )
      );
      setCommentPostId(null);
      setCommentText('');
      setSubmitNotice(`Revision request submitted for the ${post.platform} post on ${post.scheduledDate}.`);
    } catch (err) {
      if (err instanceof VersionConflictError) {
        setConflictMessage(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to submit edit request.');
      }
    } finally {
      setBusyPostId(null);
    }
  };

  const handleApproveAllPending = async () => {
    setApprovingAll(true);
    setError(null);
    setConflictMessage(null);
    setSubmitNotice(null);
    try {
      const res = await clientApproveAllPending(magicToken, posts);
      await loadData();
      if (res.conflictCount > 0) {
        setConflictMessage(
          `${res.approvedCount} posts approved, but ${res.conflictCount} post(s) had newer agency edits and were reloaded.`
        );
      } else if (res.approvedCount > 0) {
        setSubmitNotice(`Submitted approval for ${res.approvedCount} pending post(s).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve pending posts.');
    } finally {
      setApprovingAll(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center p-6">
        <p className="text-base text-slate-600">Loading content calendar for review...</p>
      </div>
    );
  }

  if (!header) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-2xl font-semibold text-slate-950">
            Review Link Not Found
          </h1>
          <p className="text-base text-slate-600">
            This review link is invalid or no longer active. Contact your social media manager for a fresh link.
          </p>
          {onExitPreview && (
            <button
              type="button"
              onClick={onExitPreview}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-indigo-700 rounded-xl cursor-pointer"
            >
              Back to Agency Workspace
            </button>
          )}
        </div>
      </div>
    );
  }

  const approvedCount = posts.filter((p) => p.status === 'Approved' && p.commentResolved).length;
  const draftCount = posts.filter((p) => p.status === 'Draft').length;
  const approvablePendingCount = posts.filter(
    (p) => p.status === 'Pending Review' && p.commentResolved === true
  ).length;
  const needsRevisionCount = posts.filter((p) => p.status === 'Needs Revision').length;
  const progressPct = posts.length > 0 ? Math.round((approvedCount / posts.length) * 100) : 0;

  const visiblePosts = pendingOnly
    ? posts.filter((p) => p.status === 'Pending Review')
    : posts;

  return (
    <div className="min-h-screen bg-[#F6F7FB]">
      {/* Dark Obsidian Review Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-6 py-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-indigo-400">Client Content Review</p>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-0.5">
                {header.brandName} · {MONTH_NAMES[header.month - 1]} {header.year}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {onExitPreview && (
                <button
                  type="button"
                  onClick={onExitPreview}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded-xl hover:bg-slate-800 cursor-pointer"
                >
                  Back to Agency
                </button>
              )}

              <button
                type="button"
                onClick={() => setPendingOnly((prev) => !prev)}
                className={`px-4 py-2 text-sm font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  pendingOnly
                    ? 'bg-white text-slate-950 border-white'
                    : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
                }`}
              >
                Show Pending Review Only
              </button>

              <button
                type="button"
                onClick={handleApproveAllPending}
                disabled={approvingAll || approvablePendingCount === 0}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {approvingAll
                    ? 'Approving...'
                    : `Approve All Pending (${approvablePendingCount})`}
                </span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex-1 h-2.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-sm font-mono tabular-nums font-semibold text-slate-200 whitespace-nowrap">
              {approvedCount} / {posts.length} Posts Approved
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-9 space-y-6">
        {draftCount > 0 && draftCount === posts.length && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-medium text-amber-950">
              These {draftCount} posts are still in <strong>Draft</strong> status. Open{' '}
              <strong>Calendar Editor</strong> and click <strong>Send {draftCount} Drafts for Review</strong> to unlock client approvals here.
            </div>
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="px-4 py-2 text-sm font-semibold text-amber-950 bg-amber-200 rounded-xl hover:bg-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Back to Calendar Editor
              </button>
            )}
          </div>
        )}

        {submitNotice && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 text-sm font-medium text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{submitNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setSubmitNotice(null)}
              className="text-sm font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {posts.length > 0 && draftCount === 0 && approvablePendingCount === 0 && !submitNotice && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2.5 text-sm font-medium text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>
              Review submitted: {approvedCount} approved
              {needsRevisionCount > 0 ? ` · ${needsRevisionCount} sent back for revision` : ''}.
              All responses are synced with your agency.
            </span>
          </div>
        )}

        {conflictMessage && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-sm font-medium text-amber-950">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{conflictMessage}</span>
            </div>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-amber-950 bg-amber-200 rounded-xl hover:bg-amber-300 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload Updated Posts</span>
            </button>
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {visiblePosts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-base text-slate-500">
            {pendingOnly
              ? 'No posts are currently waiting in Pending Review.'
              : 'No posts available in this calendar yet.'}
          </div>
        ) : (
          visiblePosts.map((post) => {
            const isBusy = busyPostId === post.postId;
            const canApprove =
              post.status === 'Pending Review' && post.commentResolved === true;
            const isCommenting = commentPostId === post.postId;

            return (
              <article
                key={post.postId}
                className="bg-white border border-slate-200 rounded-2xl p-6 lg:p-7"
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Left Meta & Visual Brief */}
                  <div className="lg:col-span-4 space-y-4 lg:border-r lg:border-slate-100 lg:pr-6">
                    <div className="flex items-center justify-between gap-2">
                      <ClientStatusLabel status={post.status} />
                      <span className="text-sm font-mono tabular-nums text-slate-500">
                        v{post.version}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <p className={`text-base font-semibold ${PLATFORM_ACCENT[post.platform]}`}>
                        {post.platform}
                      </p>
                      <p className="text-sm font-mono tabular-nums text-slate-700">
                        {post.scheduledDate} · {post.scheduledTime}
                      </p>
                      <p className="text-sm text-slate-500">{post.pillar}</p>
                    </div>

                    <div className="p-4 bg-[#EEF0F7] rounded-xl space-y-1">
                      <p className="text-xs font-semibold text-slate-600">Visual Brief</p>
                      <p className="text-sm text-slate-800 leading-relaxed">{post.visualBrief}</p>
                    </div>
                  </div>

                  {/* Right Copy & Client Sign-Off */}
                  <div className="lg:col-span-8 space-y-4">
                    <div className="space-y-3 whitespace-pre-line leading-relaxed">
                      <p className="text-[17px] font-semibold text-slate-950 leading-snug">
                        {post.hook}
                      </p>
                      <p className="text-[15.5px] text-slate-700">{post.caption}</p>
                      {post.cta && (
                        <p className="text-[15px] font-semibold text-slate-900">{post.cta}</p>
                      )}
                      {post.hashtags.length > 0 && (
                        <p className="text-sm font-mono text-indigo-700">
                          {post.hashtags.join(' ')}
                        </p>
                      )}
                    </div>

                    {post.clientComment && !post.commentResolved && (
                      <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-1">
                        <p className="text-sm font-semibold text-red-900">Your Requested Edit</p>
                        <p className="text-sm text-red-800">{post.clientComment}</p>
                      </div>
                    )}

                    {isCommenting && (
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                        <label className="block text-sm font-semibold text-slate-800">
                          What should be updated in this post?
                        </label>
                        <textarea
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          rows={3}
                          maxLength={1000}
                          placeholder="Describe the copy, tone, CTA, or visual change..."
                          className="w-full px-4 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                        />
                        <div className="flex justify-end gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCommentPostId(null);
                              setCommentText('');
                            }}
                            className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSubmitEditRequest(post)}
                            disabled={isBusy || !commentText.trim()}
                            className="px-5 py-2 text-sm font-semibold text-white bg-red-700 rounded-xl hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? 'Submitting...' : 'Submit Edit Request'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-sm text-slate-500">
                        {!post.commentResolved
                          ? 'Waiting for agency revision before approval.'
                          : post.status === 'Draft'
                            ? 'Draft post — waiting to be submitted for review.'
                            : post.status === 'Approved'
                              ? 'Approved for scheduling.'
                              : 'Ready for your sign-off.'}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCommentPostId(isCommenting ? null : post.postId);
                            setCommentText(post.clientComment ?? '');
                          }}
                          disabled={isBusy || post.status === 'Draft'}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-700 border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <MessageSquare className="w-4 h-4" />
                          <span>Request Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleApprove(post)}
                          disabled={isBusy || !canApprove}
                          className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-xl hover:bg-teal-800 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                          <span>{post.status === 'Approved' ? 'Approved' : 'Approve'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </main>
    </div>
  );
}
