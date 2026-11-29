import { useMemo, useState } from 'react';
import { Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { generatePostBatch, generateTopicSkeleton } from '../lib/aiClient.ts';
import { createCalendarWithPosts } from '../lib/repository.ts';
import {
  ALL_PLATFORMS,
  groupSkeletonIntoBatches,
  validateSkeletonPillarCounts,
} from '../shared/platformRules.ts';
import type {
  Brand,
  PillarTarget,
  Platform,
  Post,
  RollingLedgerEntry,
  SkeletonItem,
  Weekday,
} from '../shared/types.ts';

interface BriefSkeletonScreenProps {
  userId: string;
  brands: Brand[];
  initialBrandId: string | null;
  onCalendarCreated: (calendarId: string) => void;
  onNavigateToBrands: () => void;
}

const WEEKDAYS: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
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

export function BriefSkeletonScreen({
  userId,
  brands,
  initialBrandId,
  onCalendarCreated,
  onNavigateToBrands,
}: BriefSkeletonScreenProps) {
  const now = new Date();
  const nextMonth = now.getMonth() + 2 > 12 ? 1 : now.getMonth() + 2;
  const nextYear = now.getMonth() + 2 > 12 ? now.getFullYear() + 1 : now.getFullYear();

  const [brandId, setBrandId] = useState<string>(initialBrandId || brands[0]?.id || '');
  const [month, setMonth] = useState<number>(nextMonth);
  const [year, setYear] = useState<number>(nextYear);
  const [platforms, setPlatforms] = useState<Platform[]>(['LinkedIn', 'Instagram']);
  const [postingDays, setPostingDays] = useState<Weekday[]>(['Mon', 'Wed', 'Fri']);
  const [defaultTime, setDefaultTime] = useState<string>('09:00');
  const [pillarTargets, setPillarTargets] = useState<PillarTarget[]>([
    { pillar: 'Educational', count: 4 },
    { pillar: 'Product Spotlight', count: 4 },
    { pillar: 'Behind the Scenes', count: 2 },
    { pillar: 'Customer Proof', count: 2 },
  ]);
  const [briefNotes, setBriefNotes] = useState<string>('');

  const [skeleton, setSkeleton] = useState<SkeletonItem[]>([]);
  const [generatingSkeleton, setGeneratingSkeleton] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    active: boolean;
    currentBatch: number;
    totalBatches: number;
    completedPosts: number;
    totalPosts: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedBrand = useMemo(
    () => brands.find((b) => b.id === brandId) ?? brands[0] ?? null,
    [brands, brandId]
  );

  const totalMonthlyPosts = pillarTargets.reduce((sum, p) => sum + (Number(p.count) || 0), 0);

  const togglePlatform = (platform: Platform) => {
    setPlatforms((prev) =>
      prev.includes(platform)
        ? prev.length > 1
          ? prev.filter((p) => p !== platform)
          : prev
        : [...prev, platform]
    );
  };

  const toggleDay = (day: Weekday) => {
    setPostingDays((prev) =>
      prev.includes(day) ? (prev.length > 1 ? prev.filter((d) => d !== day) : prev) : [...prev, day]
    );
  };

  const handleGenerateSkeleton = async () => {
    if (!selectedBrand) {
      setError('Create or select a brand first.');
      return;
    }
    const validTargets = pillarTargets.filter((p) => p.pillar.trim() && p.count > 0);
    if (validTargets.length === 0) {
      setError('Add at least one content pillar with a post count of 1 or more.');
      return;
    }
    setGeneratingSkeleton(true);
    setError(null);
    try {
      const items = await generateTopicSkeleton({
        brand: selectedBrand,
        month,
        year,
        platforms,
        postingDays,
        defaultTime,
        pillarTargets: validTargets,
        briefNotes,
      });
      setSkeleton(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate topic skeleton.');
    } finally {
      setGeneratingSkeleton(false);
    }
  };

  const handleAddSkeletonRow = () => {
    const mm = String(month).padStart(2, '0');
    setSkeleton((prev) => [
      ...prev,
      {
        id: `skel_manual_${Date.now().toString(36)}`,
        scheduledDate: `${year}-${mm}-15`,
        scheduledTime: defaultTime,
        platform: platforms[0] ?? 'LinkedIn',
        pillar: pillarTargets[0]?.pillar || 'Educational',
        topicAngle: 'New topic angle...',
        campaignId: null,
      },
    ]);
  };

  const handleGenerateFullCalendar = async () => {
    if (!selectedBrand || skeleton.length === 0) return;
    setError(null);

    const batches = groupSkeletonIntoBatches(skeleton, 5, 7);
    const totalPosts = skeleton.length;
    setBatchProgress({
      active: true,
      currentBatch: 1,
      totalBatches: batches.length,
      completedPosts: 0,
      totalPosts,
    });

    try {
      const rollingLedger: RollingLedgerEntry[] = [];
      const assembledPosts: Array<
        Omit<Post, 'id' | 'userId' | 'calendarId' | 'createdAt' | 'updatedAt'>
      > = [];

      for (let i = 0; i < batches.length; i++) {
        const batchItems = batches[i];
        setBatchProgress({
          active: true,
          currentBatch: i + 1,
          totalBatches: batches.length,
          completedPosts: assembledPosts.length,
          totalPosts,
        });

        const generatedBatch = await generatePostBatch({
          brand: selectedBrand,
          briefNotes,
          batchItems,
          previousLedger: rollingLedger,
        });

        for (const post of generatedBatch) {
          rollingLedger.push({
            hook: post.hook,
            topicAngle: post.topicAngle,
            cta: post.cta,
          });
          assembledPosts.push({
            scheduledDate: post.scheduledDate,
            scheduledTime: post.scheduledTime,
            platform: post.platform,
            pillar: post.pillar,
            campaignId: post.campaignId,
            topicAngle: post.topicAngle,
            visualBrief: post.visualBrief,
            hook: post.hook,
            caption: post.caption,
            cta: post.cta,
            hashtags: post.hashtags,
            suggestedHashtags: post.suggestedHashtags,
            status: 'Draft',
            version: 1,
            clientComment: null,
            commentResolved: true,
          });
        }

        setBatchProgress({
          active: true,
          currentBatch: i + 1,
          totalBatches: batches.length,
          completedPosts: assembledPosts.length,
          totalPosts,
        });
      }

      const finalPillarMap = new Map<string, number>();
      for (const item of skeleton) {
        finalPillarMap.set(item.pillar, (finalPillarMap.get(item.pillar) ?? 0) + 1);
      }
      const finalTargets: PillarTarget[] = Array.from(finalPillarMap.entries()).map(
        ([pillar, count]) => ({ pillar, count })
      );

      const { calendarId } = await createCalendarWithPosts({
        userId,
        brand: selectedBrand,
        month,
        year,
        platforms,
        postingDays,
        defaultTime,
        pillarTargets: finalTargets,
        briefNotes,
        posts: assembledPosts,
      });

      setBatchProgress(null);
      onCalendarCreated(calendarId);
    } catch (err) {
      setBatchProgress(null);
      setError(err instanceof Error ? err.message : 'Failed to generate full calendar.');
    }
  };

  if (brands.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-xl mx-auto space-y-5">
        <h2 className="font-display text-2xl font-semibold text-slate-950">
          Create a Brand Profile First
        </h2>
        <p className="text-base text-slate-600">
          Monthly briefs require a client brand with voice guidelines and verified hashtags.
        </p>
        <button
          type="button"
          onClick={onNavigateToBrands}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 transition-colors cursor-pointer"
        >
          Go to Brand Setup
        </button>
      </div>
    );
  }

  const countCheck = validateSkeletonPillarCounts(
    skeleton,
    pillarTargets.filter((p) => p.pillar.trim() && p.count > 0)
  );

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-indigo-700">Step 2 · Monthly Strategy</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-950 mt-1">
            Monthly Brief &amp; Topic Skeleton
          </h1>
        </div>
        <div className="bg-slate-950 text-white px-5 py-3 rounded-xl flex items-center gap-4">
          <span className="text-sm text-slate-300">Monthly Volume</span>
          <span className="text-xl font-semibold font-mono tabular-nums text-white">
            {totalMonthlyPosts} posts
          </span>
        </div>
      </div>

      {/* Brief Setup Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl p-7 space-y-7">
        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {/* Row 1: Brand & Schedule */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
          <div className="md:col-span-2">
            <label className="block text-sm font-semibold text-slate-900 mb-2">Client Brand</label>
            <select
              value={selectedBrand?.id ?? ''}
              onChange={(e) => setBrandId(e.target.value)}
              className="w-full px-4 py-2.5 text-base border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.verifiedHashtags.length} verified tags)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-900 mb-2">Month</label>
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="w-full px-4 py-2.5 text-base border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {MONTH_NAMES.map((mName, idx) => (
                <option key={mName} value={idx + 1}>
                  {mName}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">Year</label>
              <input
                type="number"
                min={2024}
                max={2100}
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-base font-mono tabular-nums border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">Time</label>
              <input
                type="time"
                value={defaultTime}
                onChange={(e) => setDefaultTime(e.target.value)}
                className="w-full px-3 py-2.5 text-base font-mono tabular-nums border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>
          </div>
        </div>

        {/* Row 2: Platforms & Days */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-7 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-sm font-semibold text-slate-900 mb-3">
              Target Platforms
            </label>
            <div className="flex flex-wrap gap-2.5">
              {ALL_PLATFORMS.map((plat) => {
                const active = platforms.includes(plat);
                return (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => togglePlatform(plat)}
                    className={`px-4 py-2.5 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {plat}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-900 mb-3">
              Preferred Posting Days
            </label>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((day) => {
                const active = postingDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`px-3.5 py-2.5 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-slate-950 text-white border-slate-950'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Row 3: Exact Post Counts per Pillar */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="block text-base font-semibold text-slate-900">
                Post Counts per Pillar
              </label>
              <p className="text-sm text-slate-500 mt-0.5">
                Total posts for the month, distributed evenly across {platforms.join(', ')}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPillarTargets((prev) => [...prev, { pillar: '', count: 2 }])}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:text-indigo-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Pillar</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {pillarTargets.map((item, idx) => (
              <div key={idx} className="flex items-center gap-2.5">
                <input
                  type="text"
                  value={item.pillar}
                  onChange={(e) =>
                    setPillarTargets((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, pillar: e.target.value } : p))
                    )
                  }
                  placeholder="Pillar name"
                  className="flex-1 px-4 py-2.5 text-sm font-medium border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={item.count}
                  onChange={(e) =>
                    setPillarTargets((prev) =>
                      prev.map((p, i) =>
                        i === idx ? { ...p, count: Math.max(0, Number(e.target.value)) } : p
                      )
                    )
                  }
                  className="w-24 px-3.5 py-2.5 text-base font-mono tabular-nums border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                {pillarTargets.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPillarTargets((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Remove pillar"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Monthly Context, Launches &amp; Key Dates
          </label>
          <textarea
            value={briefNotes}
            onChange={(e) => setBriefNotes(e.target.value)}
            rows={3}
            placeholder="e.g., Dec 10 launch of Winter Single Origin Lot (teaser -> launch -> recap campaign), Dec 20 holiday shipping cutoff..."
            className="w-full px-4 py-3 text-base border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 leading-relaxed"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleGenerateSkeleton}
            disabled={generatingSkeleton || Boolean(batchProgress?.active)}
            className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {generatingSkeleton ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating Topic Skeleton...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{skeleton.length > 0 ? 'Regenerate Topic Skeleton' : 'Generate Topic Skeleton'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Topic Skeleton Checkpoint Table */}
      {skeleton.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-slate-950">
                Topic Skeleton Checkpoint ({skeleton.length} Posts)
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Review and refine topic angles or campaign groupings before writing full copy.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleAddSkeletonRow}
                disabled={Boolean(batchProgress?.active)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Row</span>
              </button>
              <button
                type="button"
                onClick={handleGenerateFullCalendar}
                disabled={Boolean(batchProgress?.active)}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-xl hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {batchProgress?.active ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      Generating batch {batchProgress.currentBatch} of {batchProgress.totalBatches} (
                      {batchProgress.completedPosts}/{batchProgress.totalPosts} posts)...
                    </span>
                  </>
                ) : (
                  <span>Generate Full Calendar</span>
                )}
              </button>
            </div>
          </div>

          {batchProgress?.active && (
            <div className="p-5 bg-[#EEF0F7] border border-indigo-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between text-sm font-semibold text-indigo-950">
                <span>
                  Sequential AI Batch Generation — Batch {batchProgress.currentBatch} of{' '}
                  {batchProgress.totalBatches}
                </span>
                <span className="font-mono tabular-nums">
                  {batchProgress.completedPosts} / {batchProgress.totalPosts} posts
                </span>
              </div>
              <div className="w-full h-2.5 bg-indigo-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-700 transition-all duration-300"
                  style={{
                    width: `${Math.max(
                      8,
                      Math.round((batchProgress.completedPosts / Math.max(1, batchProgress.totalPosts)) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {!countCheck.valid && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">
              Note: Skeleton pillar counts differ from your initial brief targets (edited rows will be used for generation).
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Platform</th>
                  <th className="py-3.5 px-4">Pillar</th>
                  <th className="py-3.5 px-4">Topic Angle</th>
                  <th className="py-3.5 px-4">Campaign ID</th>
                  <th className="py-3.5 px-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {skeleton.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4">
                      <input
                        type="date"
                        value={row.scheduledDate}
                        onChange={(e) =>
                          setSkeleton((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, scheduledDate: e.target.value } : item
                            )
                          )
                        }
                        className="px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-lg bg-white"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={row.platform}
                        onChange={(e) =>
                          setSkeleton((prev) =>
                            prev.map((item) =>
                              item.id === row.id
                                ? { ...item, platform: e.target.value as Platform }
                                : item
                            )
                          )
                        }
                        className="px-2.5 py-1.5 text-sm font-medium border border-slate-200 rounded-lg bg-white"
                      >
                        {ALL_PLATFORMS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <input
                        type="text"
                        value={row.pillar}
                        onChange={(e) =>
                          setSkeleton((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, pillar: e.target.value } : item
                            )
                          )
                        }
                        className="w-40 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                      />
                    </td>
                    <td className="py-3 px-4 min-w-[280px]">
                      <input
                        type="text"
                        value={row.topicAngle}
                        onChange={(e) =>
                          setSkeleton((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, topicAngle: e.target.value } : item
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <input
                        type="text"
                        value={row.campaignId ?? ''}
                        placeholder="Optional slug"
                        onChange={(e) =>
                          setSkeleton((prev) =>
                            prev.map((item) =>
                              item.id === row.id
                                ? { ...item, campaignId: e.target.value.trim() || null }
                                : item
                            )
                          )
                        }
                        className="w-36 px-2.5 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-white"
                      />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSkeleton((prev) => prev.filter((item) => item.id !== row.id))}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove skeleton row"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
