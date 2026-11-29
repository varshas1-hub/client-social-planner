import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MessageSquareWarning,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { runQuickPostAction } from '../lib/aiClient.ts';
import { exportApprovedCalendarCsv, type CsvExportSummary } from '../lib/csvExport.ts';
import {
  addManualPost,
  bulkMoveDraftsToPendingReview,
  deletePostAgency,
  markPostRevisedAndSend,
  promoteSuggestedHashtag,
  updatePostAgency,
} from '../lib/repository.ts';
import { ALL_PLATFORMS, filterSafeHashtags, formatFullCaptionForExport } from '../shared/platformRules.ts';
import type { Brand, Calendar, Platform, Post, PostStatus, QuickAiAction } from '../shared/types.ts';

interface CalendarEditorProps {
  userId: string;
  brands: Brand[];
  calendars: Calendar[];
  selectedCalendarId: string | null;
  onSelectCalendar: (calendarId: string) => void;
  posts: Post[];
  onGoToBrief: () => void;
  onPreviewReviewLink: (token: string) => void;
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

function StatusIndicator({ status }: { status: PostStatus }) {
  if (status === 'Approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-4 h-4" />
        <span>Approved</span>
      </span>
    );
  }
  if (status === 'Needs Revision') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-700 whitespace-nowrap">
        <MessageSquareWarning className="w-4 h-4" />
        <span>Needs Revision</span>
      </span>
    );
  }
  if (status === 'Pending Review') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="w-4 h-4" />
        <span>Pending Review</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 whitespace-nowrap">
      <span>Draft</span>
    </span>
  );
}

export function CalendarEditor({
  userId,
  brands,
  calendars,
  selectedCalendarId,
  onSelectCalendar,
  posts,
  onGoToBrief,
  onPreviewReviewLink,
}: CalendarEditorProps) {
  const calendar = calendars.find((c) => c.id === selectedCalendarId) ?? calendars[0] ?? null;
  const brand = useMemo(
    () => (calendar ? brands.find((b) => b.id === calendar.brandId) ?? null : null),
    [brands, calendar]
  );

  const [statusFilter, setStatusFilter] = useState<'ALL' | PostStatus>('ALL');
  const [platformFilter, setPlatformFilter] = useState<'ALL' | Platform>('ALL');
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    scheduledDate: string;
    scheduledTime: string;
    platform: Platform;
    pillar: string;
    visualBrief: string;
    hook: string;
    caption: string;
    cta: string;
    hashtagsText: string;
  } | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newPost, setNewPost] = useState<{
    scheduledDate: string;
    scheduledTime: string;
    platform: Platform;
    pillar: string;
    topicAngle: string;
    visualBrief: string;
    hook: string;
    caption: string;
    cta: string;
  }>({
    scheduledDate: '2026-12-15',
    scheduledTime: '09:00',
    platform: 'LinkedIn',
    pillar: 'Educational',
    topicAngle: '',
    visualBrief: '',
    hook: '',
    caption: '',
    cta: '',
  });

  const [openDrawerIds, setOpenDrawerIds] = useState<Set<string>>(new Set());
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [adaptMenuPostId, setAdaptMenuPostId] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [exportNotice, setExportNotice] = useState<CsvExportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!calendar) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-xl mx-auto space-y-5">
        <h2 className="font-display text-2xl font-semibold text-slate-950">
          No Content Calendars Yet
        </h2>
        <p className="text-base text-slate-600">
          Create a monthly brief and topic skeleton first to populate your Calendar Editor.
        </p>
        <button
          type="button"
          onClick={onGoToBrief}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 transition-colors cursor-pointer"
        >
          Create Monthly Brief
        </button>
      </div>
    );
  }

  const approvedCount = posts.filter((p) => p.status === 'Approved' && p.commentResolved).length;
  const draftCount = posts.filter((p) => p.status === 'Draft').length;
  const revisionCount = posts.filter((p) => p.status === 'Needs Revision' || !p.commentResolved).length;
  const progressPct = posts.length > 0 ? Math.round((approvedCount / posts.length) * 100) : 0;

  const filteredPosts = posts.filter((p) => {
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    if (platformFilter !== 'ALL' && p.platform !== platformFilter) return false;
    return true;
  });

  const startEditing = (post: Post) => {
    setEditingPostId(post.id);
    setEditDraft({
      scheduledDate: post.scheduledDate,
      scheduledTime: post.scheduledTime,
      platform: post.platform,
      pillar: post.pillar,
      visualBrief: post.visualBrief,
      hook: post.hook,
      caption: post.caption,
      cta: post.cta,
      hashtagsText: post.hashtags.join(' '),
    });
  };

  const handleSaveEdit = async (post: Post) => {
    if (!editDraft || !calendar) return;
    setBusyPostId(post.id);
    setError(null);
    try {
      const bankSet = new Set((brand?.verifiedHashtags ?? []).map((t) => t.toLowerCase()));
      const parsedTags = filterSafeHashtags(editDraft.hashtagsText.split(/[\s,]+/).filter(Boolean));
      const finalTags = parsedTags.map((t) => {
        if (bankSet.size === 0) return t;
        const match = brand?.verifiedHashtags.find((b) => b.toLowerCase() === t.toLowerCase());
        return match ?? t;
      });

      await updatePostAgency(post, calendar.magicLinkToken, {
        scheduledDate: editDraft.scheduledDate,
        scheduledTime: editDraft.scheduledTime,
        platform: editDraft.platform,
        pillar: editDraft.pillar.trim() || post.pillar,
        visualBrief: editDraft.visualBrief,
        hook: editDraft.hook,
        caption: editDraft.caption,
        cta: editDraft.cta,
        hashtags: finalTags,
      });
      setEditingPostId(null);
      setEditDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save post edits.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleQuickAction = async (
    post: Post,
    action: QuickAiAction,
    targetPlatform?: Platform
  ) => {
    if (!brand) {
      setError('Parent brand profile not found.');
      return;
    }
    setBusyPostId(post.id);
    setAdaptMenuPostId(null);
    setError(null);
    try {
      const otherHooks = posts.filter((p) => p.id !== post.id).map((p) => p.hook);
      const res = await runQuickPostAction({
        brand,
        post: {
          platform: post.platform,
          pillar: post.pillar,
          topicAngle: post.topicAngle,
          visualBrief: post.visualBrief,
          hook: post.hook,
          caption: post.caption,
          cta: post.cta,
          hashtags: post.hashtags,
          suggestedHashtags: post.suggestedHashtags,
        },
        action,
        targetPlatform,
        existingHooks: otherHooks,
      });

      await updatePostAgency(post, calendar.magicLinkToken, {
        platform: res.platform,
        visualBrief: res.visualBrief,
        hook: res.hook,
        caption: res.caption,
        cta: res.cta,
        hashtags: res.hashtags,
        suggestedHashtags: res.suggestedHashtags,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run AI post action.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleMarkRevised = async (post: Post) => {
    setBusyPostId(post.id);
    setError(null);
    try {
      await markPostRevisedAndSend(post, calendar.magicLinkToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve revision.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handlePromoteTag = async (post: Post, tag: string) => {
    if (!brand) return;
    setBusyPostId(post.id);
    setError(null);
    try {
      await promoteSuggestedHashtag(brand, post, calendar.magicLinkToken, tag);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to promote hashtag.');
    } finally {
      setBusyPostId(post.id);
    }
  };

  const handleDeletePost = async (postId: string) => {
    setBusyPostId(postId);
    setError(null);
    try {
      await deletePostAgency(postId, calendar.magicLinkToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete post.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleAddManualPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPost.hook.trim() || !newPost.caption.trim()) {
      setError('Hook and caption are required to add a post.');
      return;
    }
    setBusyPostId('adding');
    setError(null);
    try {
      await addManualPost(userId, calendar, {
        scheduledDate: newPost.scheduledDate,
        scheduledTime: newPost.scheduledTime,
        platform: newPost.platform,
        pillar: newPost.pillar.trim() || 'Educational',
        campaignId: null,
        topicAngle: newPost.topicAngle.trim() || newPost.hook.trim(),
        visualBrief: newPost.visualBrief.trim() || `Clean ${newPost.platform} post creative.`,
        hook: newPost.hook.trim(),
        caption: newPost.caption.trim(),
        cta: newPost.cta.trim() || (brand?.standardCtas[0] ?? ''),
        hashtags: (brand?.verifiedHashtags ?? []).slice(0, 3),
        suggestedHashtags: [],
        status: 'Draft',
        version: 1,
        clientComment: null,
        commentResolved: true,
      });
      setShowAddForm(false);
      setNewPost({
        scheduledDate: `${calendar.year}-${String(calendar.month).padStart(2, '0')}-15`,
        scheduledTime: calendar.defaultTime,
        platform: calendar.platforms[0] ?? 'LinkedIn',
        pillar: calendar.pillarTargets[0]?.pillar ?? 'Educational',
        topicAngle: '',
        visualBrief: '',
        hook: '',
        caption: '',
        cta: '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add post.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleCopyMagicLink = async () => {
    const url = `${window.location.origin}/review/${calendar.magicLinkToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch {
      setError(`Copy this review link: ${url}`);
    }
  };

  const handleSendAllDraftsForReview = async () => {
    setError(null);
    try {
      await bulkMoveDraftsToPendingReview(posts, calendar.magicLinkToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to move drafts to Pending Review.');
    }
  };

  const handleExportCsv = () => {
    const slug = `${calendar.brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${calendar.year}-${String(
      calendar.month
    ).padStart(2, '0')}`;
    const summary = exportApprovedCalendarCsv(posts, slug);
    setExportNotice(summary);
  };

  const toggleDrawer = (postId: string) => {
    setOpenDrawerIds((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  return (
    <div className="space-y-7">
      {/* Top Overview & Actions */}
      <div className="bg-white border border-slate-200 rounded-2xl p-7 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-indigo-700">Step 3 · Agency Review &amp; Export</p>
            <div className="flex flex-wrap items-center gap-4">
              <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-950">
                {calendar.brandName} — {MONTH_NAMES[calendar.month - 1]} {calendar.year}
              </h1>
              {calendars.length > 1 && (
                <select
                  value={calendar.id}
                  onChange={(e) => onSelectCalendar(e.target.value)}
                  className="px-3.5 py-2 text-sm font-medium text-slate-800 border border-slate-300 rounded-xl bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  {calendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.brandName} ({MONTH_NAMES[c.month - 1]} {c.year})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <p className="text-sm font-mono tabular-nums text-slate-600">
              {approvedCount} / {posts.length} Approved ({progressPct}%)
              {revisionCount > 0 ? ` · ${revisionCount} needs revision` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {posts.length > 0 && (
              draftCount > 0 ? (
                <button
                  type="button"
                  onClick={handleSendAllDraftsForReview}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-amber-950 bg-amber-100 border border-amber-300 rounded-xl hover:bg-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>Send {draftCount} Drafts for Review</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  title="All posts in this calendar have already been sent for review."
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl opacity-90 whitespace-nowrap shrink-0 cursor-default"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Sent for Review</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={handleCopyMagicLink}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {shareCopied ? (
                <Check className="w-4 h-4 text-emerald-700" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{shareCopied ? 'Magic Link Copied' : 'Copy Client Magic Link'}</span>
            </button>

            <button
              type="button"
              onClick={() => onPreviewReviewLink(calendar.magicLinkToken)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-xl hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Preview Client Page</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-xl hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-teal-600 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {exportNotice && (
          <div
            className={`p-4 rounded-xl border flex items-start justify-between gap-3 text-sm font-medium ${
              exportNotice.downloaded && exportNotice.excludedCount === 0
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                {exportNotice.downloaded
                  ? exportNotice.excludedCount > 0
                    ? `Exported ${exportNotice.exportedCount} approved posts; ${exportNotice.excludedCount} unapproved or unresolved posts were excluded.`
                    : `Exported all ${exportNotice.exportedCount} approved posts to CSV.`
                  : `CSV export blocked: 0 posts are currently Approved with resolved comments (${exportNotice.excludedCount} unapproved posts excluded).`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-sm font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {/* Filter Bar + Add Post */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(['ALL', 'Draft', 'Pending Review', 'Needs Revision', 'Approved'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3.5 py-1.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {st === 'ALL' ? `All (${posts.length})` : st}
                </button>
              ))}
            </div>

            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value as 'ALL' | Platform)}
              className="px-3.5 py-2 text-sm font-medium border border-slate-200 rounded-xl bg-white text-slate-700"
            >
              <option value="ALL">All Platforms</option>
              {ALL_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-xl hover:bg-indigo-100 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Post</span>
          </button>
        </div>
      </div>

      {/* Add Manual Post Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddManualPost}
          className="bg-white border border-slate-200 rounded-2xl p-7 space-y-4"
        >
          <h3 className="font-display text-xl font-semibold text-slate-950">Add Post Manually</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <input
              type="date"
              value={newPost.scheduledDate}
              onChange={(e) => setNewPost((p) => ({ ...p, scheduledDate: e.target.value }))}
              className="px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-xl"
            />
            <input
              type="time"
              value={newPost.scheduledTime}
              onChange={(e) => setNewPost((p) => ({ ...p, scheduledTime: e.target.value }))}
              className="px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-xl"
            />
            <select
              value={newPost.platform}
              onChange={(e) => setNewPost((p) => ({ ...p, platform: e.target.value as Platform }))}
              className="px-3.5 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              {ALL_PLATFORMS.map((pl) => (
                <option key={pl} value={pl}>
                  {pl}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newPost.pillar}
              onChange={(e) => setNewPost((p) => ({ ...p, pillar: e.target.value }))}
              placeholder="Pillar"
              className="px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <input
            type="text"
            value={newPost.visualBrief}
            onChange={(e) => setNewPost((p) => ({ ...p, visualBrief: e.target.value }))}
            placeholder="Visual brief (1-2 sentence format/creative direction)"
            className="w-full px-4 py-2.5 text-sm border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            value={newPost.hook}
            onChange={(e) => setNewPost((p) => ({ ...p, hook: e.target.value }))}
            placeholder="Opening hook line"
            required
            className="w-full px-4 py-2.5 text-base font-medium border border-slate-300 rounded-xl"
          />
          <textarea
            value={newPost.caption}
            onChange={(e) => setNewPost((p) => ({ ...p, caption: e.target.value }))}
            rows={4}
            placeholder="Body copy..."
            required
            className="w-full px-4 py-3 text-base border border-slate-300 rounded-xl"
          />
          <input
            type="text"
            value={newPost.cta}
            onChange={(e) => setNewPost((p) => ({ ...p, cta: e.target.value }))}
            placeholder="Call to action"
            className="w-full px-4 py-2.5 text-sm border border-slate-300 rounded-xl"
          />
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyPostId === 'adding'}
              className="px-5 py-2 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 disabled:opacity-60 cursor-pointer"
            >
              {busyPostId === 'adding' ? 'Adding...' : 'Save New Post'}
            </button>
          </div>
        </form>
      )}

      {/* Structured 2-Zone Post Cards */}
      <div className="space-y-5">
        {filteredPosts.map((post) => {
          const isEditing = editingPostId === post.id && editDraft !== null;
          const isBusy = busyPostId === post.id;
          const drawerOpen = openDrawerIds.has(post.id);

          return (
            <article
              key={post.id}
              className="bg-white border border-slate-200 rounded-2xl p-6 lg:p-7 space-y-5"
            >
              {/* Client Revision Banner (Rule 3) */}
              {(!post.commentResolved || post.status === 'Needs Revision') && post.clientComment && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-red-900">Client Revision Request</p>
                    <p className="text-sm text-red-800">{post.clientComment}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleMarkRevised(post)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-red-700 rounded-xl hover:bg-red-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>Mark Revised &amp; Send for Re-Review</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Column: Schedule, Channel, Status & Visual Brief */}
                <div className="lg:col-span-4 space-y-4 lg:border-r lg:border-slate-100 lg:pr-6">
                  <div className="flex items-center justify-between gap-2">
                    <StatusIndicator status={post.status} />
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
                    <p className="text-sm text-slate-500">
                      {post.pillar}
                      {post.campaignId ? ` · Campaign: ${post.campaignId}` : ''}
                    </p>
                  </div>

                  <div className="p-4 bg-[#EEF0F7] rounded-xl space-y-1">
                    <p className="text-xs font-semibold text-slate-600">Visual Brief</p>
                    <p className="text-sm text-slate-800 leading-relaxed">{post.visualBrief}</p>
                  </div>

                  {post.suggestedHashtags.length > 0 && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => toggleDrawer(post.id)}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-800 hover:text-amber-900 cursor-pointer"
                      >
                        {drawerOpen ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                        <span>Needs Verification ({post.suggestedHashtags.length})</span>
                      </button>

                      {drawerOpen && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {post.suggestedHashtags.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => handlePromoteTag(post, tag)}
                              disabled={isBusy}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono text-amber-950 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors cursor-pointer"
                              title="Verify and add to Brand Hashtag Bank + this post"
                            >
                              <span>{tag}</span>
                              <span className="font-sans font-semibold text-indigo-700">+ Verify</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Right Column: Copy Display or Inline Editor + Quick Actions */}
                <div className="lg:col-span-8 space-y-5">
                  {isEditing && editDraft ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                          <input
                            type="date"
                            value={editDraft.scheduledDate}
                            onChange={(e) =>
                              setEditDraft((d) => (d ? { ...d, scheduledDate: e.target.value } : d))
                            }
                            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Time</label>
                          <input
                            type="time"
                            value={editDraft.scheduledTime}
                            onChange={(e) =>
                              setEditDraft((d) => (d ? { ...d, scheduledTime: e.target.value } : d))
                            }
                            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Platform
                          </label>
                          <select
                            value={editDraft.platform}
                            onChange={(e) =>
                              setEditDraft((d) =>
                                d ? { ...d, platform: e.target.value as Platform } : d
                              )
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                          >
                            {ALL_PLATFORMS.map((pl) => (
                              <option key={pl} value={pl}>
                                {pl}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Pillar</label>
                          <input
                            type="text"
                            value={editDraft.pillar}
                            onChange={(e) =>
                              setEditDraft((d) => (d ? { ...d, pillar: e.target.value } : d))
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Visual Brief
                        </label>
                        <input
                          type="text"
                          value={editDraft.visualBrief}
                          onChange={(e) =>
                            setEditDraft((d) => (d ? { ...d, visualBrief: e.target.value } : d))
                          }
                          className="w-full px-4 py-2 text-sm border border-slate-300 rounded-xl"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Hook</label>
                        <input
                          type="text"
                          value={editDraft.hook}
                          onChange={(e) =>
                            setEditDraft((d) => (d ? { ...d, hook: e.target.value } : d))
                          }
                          className="w-full px-4 py-2.5 text-base font-semibold border border-slate-300 rounded-xl"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Caption</label>
                        <textarea
                          rows={5}
                          value={editDraft.caption}
                          onChange={(e) =>
                            setEditDraft((d) => (d ? { ...d, caption: e.target.value } : d))
                          }
                          className="w-full px-4 py-3 text-base border border-slate-300 rounded-xl leading-relaxed"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">CTA</label>
                          <input
                            type="text"
                            value={editDraft.cta}
                            onChange={(e) =>
                              setEditDraft((d) => (d ? { ...d, cta: e.target.value } : d))
                            }
                            className="w-full px-4 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Verified Hashtags (space-separated)
                          </label>
                          <input
                            type="text"
                            value={editDraft.hashtagsText}
                            onChange={(e) =>
                              setEditDraft((d) => (d ? { ...d, hashtagsText: e.target.value } : d))
                            }
                            className="w-full px-4 py-2 text-sm font-mono border border-slate-300 rounded-xl"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <span className="text-sm text-slate-500">
                          Saving edits increments version to v{post.version + 1}
                          {post.status === 'Approved' ? ' and resets status to Pending Review.' : '.'}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPostId(null);
                              setEditDraft(null);
                            }}
                            className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(post)}
                            disabled={isBusy}
                            className="px-5 py-2 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 disabled:opacity-60 cursor-pointer"
                          >
                            {isBusy ? 'Saving...' : 'Save Edit'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      <p className="text-[17px] font-semibold text-slate-950 leading-snug">
                        {post.hook}
                      </p>
                      <p className="text-[15.5px] text-slate-700 whitespace-pre-line leading-relaxed">
                        {post.caption}
                      </p>
                      {post.cta && (
                        <p className="text-[15px] font-semibold text-slate-900">{post.cta}</p>
                      )}
                      {post.hashtags.length > 0 ? (
                        <p className="text-sm font-mono text-indigo-700">{post.hashtags.join(' ')}</p>
                      ) : (
                        <p className="text-sm text-slate-400">
                          No verified hashtags attached yet.
                        </p>
                      )}

                      {post.platform === 'X' && (
                        <p className="text-xs font-mono tabular-nums text-slate-500">
                          X length:{' '}
                          {
                            formatFullCaptionForExport({
                              hook: post.hook,
                              caption: post.caption,
                              cta: post.cta,
                              hashtags: [],
                            }).length
                          }
                          /280 chars
                        </p>
                      )}
                    </div>
                  )}

                  {/* Post Action Bar */}
                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleQuickAction(post, 'regenerate')}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>Regenerate Post</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAction(post, 'rewrite_hook')}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Rewrite Hook</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAction(post, 'make_shorter')}
                        disabled={isBusy}
                        className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
                      >
                        Make Shorter
                      </button>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setAdaptMenuPostId((prev) => (prev === post.id ? null : post.id))
                          }
                          disabled={isBusy}
                          className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
                        >
                          Adapt for Platform
                        </button>
                        {adaptMenuPostId === post.id && (
                          <div className="absolute left-0 bottom-full mb-1.5 z-20 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 min-w-[160px]">
                            {ALL_PLATFORMS.filter((pl) => pl !== post.platform).map((pl) => (
                              <button
                                key={pl}
                                type="button"
                                onClick={() => handleQuickAction(post, 'adapt_platform', pl)}
                                className="w-full text-left px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Adapt for {pl}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => startEditing(post)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeletePost(post.id)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 p-2 text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                        aria-label="Delete post"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          );
        })}

        {filteredPosts.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
            <p className="text-base text-slate-600">
              {posts.length === 0
                ? 'This calendar does not have any posts yet. Generate posts in Brief & Skeleton or click Add Post above.'
                : 'No posts match the current filter.'}
            </p>
            {posts.length === 0 && (
              <button
                type="button"
                onClick={onGoToBrief}
                className="px-4 py-2 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 cursor-pointer"
              >
                Go to Brief &amp; Skeleton
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
