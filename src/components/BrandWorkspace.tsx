import { useEffect, useState } from 'react';
import { ArrowRight, Check, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { generateStarterHashtags } from '../lib/aiClient.ts';
import { deleteBrand, saveBrand, seedSampleBrand } from '../lib/repository.ts';
import { filterSafeHashtags } from '../shared/platformRules.ts';
import type { Brand, StarterHashtagIdea } from '../shared/types.ts';

interface BrandWorkspaceProps {
  userId: string;
  brands: Brand[];
  selectedBrandId: string | null;
  onSelectBrand: (brandId: string | null) => void;
  onProceedToBrief: (brandId: string) => void;
}

export function BrandWorkspace({
  userId,
  brands,
  selectedBrandId,
  onSelectBrand,
  onProceedToBrief,
}: BrandWorkspaceProps) {
  const activeBrand = brands.find((b) => b.id === selectedBrandId) ?? null;

  const [name, setName] = useState('');
  const [voiceGuidelines, setVoiceGuidelines] = useState('');
  const [bannedWords, setBannedWords] = useState<string[]>([]);
  const [bannedInput, setBannedInput] = useState('');
  const [samplePosts, setSamplePosts] = useState<string[]>(['', '', '']);
  const [standardCtas, setStandardCtas] = useState<string[]>(['']);
  const [verifiedHashtags, setVerifiedHashtags] = useState<string[]>([]);
  const [hashtagInput, setHashtagInput] = useState('');

  const [starterIdeas, setStarterIdeas] = useState<StarterHashtagIdea[]>([]);
  const [generatingTags, setGeneratingTags] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (activeBrand) {
      setName(activeBrand.name);
      setVoiceGuidelines(activeBrand.voiceGuidelines);
      setBannedWords(activeBrand.bannedWords ?? []);
      setSamplePosts(activeBrand.samplePosts.length > 0 ? activeBrand.samplePosts : ['', '', '']);
      setStandardCtas(activeBrand.standardCtas.length > 0 ? activeBrand.standardCtas : ['']);
      setVerifiedHashtags(activeBrand.verifiedHashtags ?? []);
      setStarterIdeas([]);
    } else {
      setName('');
      setVoiceGuidelines('');
      setBannedWords([]);
      setSamplePosts(['', '', '']);
      setStandardCtas(['']);
      setVerifiedHashtags([]);
      setStarterIdeas([]);
    }
    setFeedback(null);
  }, [activeBrand?.id]);

  const handleNewBrand = () => {
    onSelectBrand(null);
    setName('');
    setVoiceGuidelines('');
    setBannedWords([]);
    setSamplePosts(['', '', '']);
    setStandardCtas(['']);
    setVerifiedHashtags([]);
    setStarterIdeas([]);
    setFeedback(null);
  };

  const handleLoadSampleBrand = async () => {
    setSeeding(true);
    setFeedback(null);
    try {
      const id = await seedSampleBrand(userId);
      onSelectBrand(id);
      setFeedback({ type: 'success', text: 'Sample brand "Northstar Roasters" created.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load sample brand.',
      });
    } finally {
      setSeeding(false);
    }
  };

  const handleAddBannedWord = () => {
    const tokens = bannedInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    setBannedWords((prev) => Array.from(new Set([...prev, ...tokens])).slice(0, 50));
    setBannedInput('');
  };

  const handleAddCustomHashtags = () => {
    const rawTags = hashtagInput
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (rawTags.length === 0) return;
    const safe = filterSafeHashtags([...verifiedHashtags, ...rawTags]);
    setVerifiedHashtags(safe.slice(0, 150));
    setHashtagInput('');
  };

  const handleGenerateStarterHashtags = async () => {
    if (!name.trim() || !voiceGuidelines.trim()) {
      setFeedback({
        type: 'error',
        text: 'Enter a Brand Name and Voice Guidelines before generating starter hashtags.',
      });
      return;
    }
    setGeneratingTags(true);
    setFeedback(null);
    try {
      const ideas = await generateStarterHashtags({
        brandName: name.trim(),
        voiceGuidelines: voiceGuidelines.trim(),
        existingTags: verifiedHashtags,
      });
      setStarterIdeas(ideas);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate starter hashtags.',
      });
    } finally {
      setGeneratingTags(false);
    }
  };

  const handleAddSelectedIdeasToBank = () => {
    const selectedTags = starterIdeas.filter((i) => i.selected).map((i) => i.tag);
    if (selectedTags.length === 0) return;
    const merged = filterSafeHashtags([...verifiedHashtags, ...selectedTags]).slice(0, 150);
    setVerifiedHashtags(merged);
    setStarterIdeas([]);
    setFeedback({
      type: 'success',
      text: `Added ${selectedTags.length} verified hashtags to the brand bank.`,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !voiceGuidelines.trim()) {
      setFeedback({ type: 'error', text: 'Brand Name and Voice Guidelines are required.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const cleanSamples = samplePosts.map((s) => s.trim()).filter(Boolean).slice(0, 10);
      const cleanCtas = standardCtas.map((c) => c.trim()).filter(Boolean).slice(0, 20);
      const cleanTags = filterSafeHashtags(verifiedHashtags).slice(0, 150);

      const savedId = await saveBrand(
        userId,
        {
          name: name.trim(),
          voiceGuidelines: voiceGuidelines.trim(),
          bannedWords,
          samplePosts: cleanSamples,
          standardCtas: cleanCtas,
          verifiedHashtags: cleanTags,
        },
        activeBrand?.id
      );
      onSelectBrand(savedId);
      setFeedback({ type: 'success', text: 'Brand profile saved.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save brand.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!activeBrand) return;
    setSaving(true);
    try {
      await deleteBrand(activeBrand.id);
      onSelectBrand(null);
      setFeedback({ type: 'success', text: 'Brand deleted.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete brand.',
      });
    } finally {
      setSaving(false);
    }
  };

  const groupedIdeas: Record<'Broad' | 'Niche' | 'Branded', StarterHashtagIdea[]> = {
    Broad: starterIdeas.filter((i) => i.category === 'Broad'),
    Niche: starterIdeas.filter((i) => i.category === 'Niche'),
    Branded: starterIdeas.filter((i) => i.category === 'Branded'),
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-indigo-700">Step 1 · Voice &amp; Guardrails</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-950 mt-1">
            Brand Voice Studio
          </h1>
        </div>
        <p className="text-sm text-slate-600">
          Configure each client&apos;s tone, banned clichés, real example posts, and verified hashtag bank.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Brand Directory */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-950">Client Roster</h2>
              <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
                {brands.length} {brands.length === 1 ? 'brand' : 'brands'} saved
              </p>
            </div>
            <button
              type="button"
              onClick={handleNewBrand}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Brand</span>
            </button>
          </div>

          {brands.length === 0 ? (
            <div className="py-8 px-5 border border-dashed border-slate-300 rounded-xl text-center space-y-4 bg-slate-50/70">
              <p className="text-base font-semibold text-slate-900">No client brands yet</p>
              <p className="text-sm text-slate-600 leading-relaxed">
                Create a client profile on the right, or load our sample specialty coffee brand to explore the full workflow immediately.
              </p>
              <button
                type="button"
                onClick={handleLoadSampleBrand}
                disabled={seeding}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {seeding ? 'Loading Sample Brand...' : 'Load Sample Brand (Northstar Roasters)'}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {brands.map((brand) => {
                const isSelected = brand.id === selectedBrandId;
                return (
                  <button
                    key={brand.id}
                    type="button"
                    onClick={() => onSelectBrand(brand.id)}
                    className={`w-full text-left py-3.5 px-3.5 rounded-xl transition-colors cursor-pointer ${
                      isSelected ? 'bg-indigo-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className={`text-base font-semibold truncate ${
                          isSelected ? 'text-indigo-900' : 'text-slate-900'
                        }`}
                      >
                        {brand.name}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                        {brand.verifiedHashtags.length} tags
                      </span>
                    </div>
                    <p className="text-sm text-slate-500 mt-1">
                      {brand.samplePosts.length} sample posts · {brand.standardCtas.length} CTAs
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {brands.length > 0 && (
            <button
              type="button"
              onClick={handleLoadSampleBrand}
              disabled={seeding}
              className="w-full px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {seeding ? 'Adding Sample Brand...' : '+ Add Sample Brand (Northstar Roasters)'}
            </button>
          )}
        </aside>

        {/* Right Brand Editor */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-7 space-y-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-slate-950">
                {activeBrand ? activeBrand.name : 'Create Client Brand'}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Everything here anchors AI generation so copy matches your client&apos;s exact voice.
              </p>
            </div>
            {activeBrand && (
              <button
                type="button"
                onClick={() => onProceedToBrief(activeBrand.id)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Plan Monthly Brief</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>

          {feedback && (
            <div
              className={`p-4 rounded-xl text-sm font-medium border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="space-y-6">
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">Brand Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Kaveri Craft Roasters"
                required
                maxLength={100}
                className="w-full px-4 py-2.5 text-base border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">
                Voice Guidelines (Audience, Tone, Do&apos;s &amp; Don&apos;ts)
              </label>
              <textarea
                value={voiceGuidelines}
                onChange={(e) => setVoiceGuidelines(e.target.value)}
                rows={4}
                required
                maxLength={4000}
                placeholder="Describe target audience, tone attributes, sentence rhythm, and concrete Do's & Don'ts..."
                className="w-full px-4 py-3 text-base border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent leading-relaxed"
              />
            </div>

            {/* Banned Words */}
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">
                Banned Words &amp; Clichés
              </label>
              <div className="flex gap-2.5">
                <input
                  type="text"
                  value={bannedInput}
                  onChange={(e) => setBannedInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddBannedWord();
                    }
                  }}
                  placeholder="Add words comma-separated (e.g., synergy, game-changer, unlock)"
                  className="flex-1 px-4 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                />
                <button
                  type="button"
                  onClick={handleAddBannedWord}
                  className="px-5 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Add
                </button>
              </div>
              {bannedWords.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {bannedWords.map((word) => (
                    <button
                      key={word}
                      type="button"
                      onClick={() => setBannedWords((prev) => prev.filter((w) => w !== word))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                      title="Remove banned word"
                    >
                      <span>{word}</span>
                      <X className="w-3.5 h-3.5 text-slate-500" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 3-5 Sample Posts */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-semibold text-slate-900">
                  Sample Posts (3–5 Real Posts to Anchor AI Style)
                </label>
                {samplePosts.length < 5 && (
                  <button
                    type="button"
                    onClick={() => setSamplePosts((prev) => [...prev, ''])}
                    className="text-sm font-semibold text-indigo-700 hover:text-indigo-800 cursor-pointer"
                  >
                    + Add Sample Post
                  </button>
                )}
              </div>
              {samplePosts.map((sample, idx) => (
                <div key={idx} className="flex gap-2.5 items-start">
                  <textarea
                    value={sample}
                    onChange={(e) =>
                      setSamplePosts((prev) =>
                        prev.map((item, i) => (i === idx ? e.target.value : item))
                      )
                    }
                    rows={2}
                    placeholder={`Sample post ${idx + 1}...`}
                    className="flex-1 px-4 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent leading-relaxed"
                  />
                  {samplePosts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSamplePosts((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="Remove sample post"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Standard CTAs */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-semibold text-slate-900">
                  Standard Approved CTAs
                </label>
                <button
                  type="button"
                  onClick={() => setStandardCtas((prev) => [...prev, ''])}
                  className="text-sm font-semibold text-indigo-700 hover:text-indigo-800 cursor-pointer"
                >
                  + Add CTA
                </button>
              </div>
              {standardCtas.map((cta, idx) => (
                <div key={idx} className="flex gap-2.5">
                  <input
                    type="text"
                    value={cta}
                    onChange={(e) =>
                      setStandardCtas((prev) =>
                        prev.map((item, i) => (i === idx ? e.target.value : item))
                      )
                    }
                    placeholder="e.g., Save this checklist for your next launch."
                    className="flex-1 px-4 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                  />
                  {standardCtas.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setStandardCtas((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="Remove CTA"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Verified Hashtag Bank */}
            <div className="pt-4 border-t border-slate-100 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <label className="block text-base font-semibold text-slate-900">
                    Verified Hashtag Bank ({verifiedHashtags.length})
                  </label>
                  <p className="text-sm text-slate-500 mt-0.5">
                    Published posts only use tags from this human-vetted bank.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateStarterHashtags}
                  disabled={generatingTags}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-xl hover:bg-indigo-100 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{generatingTags ? 'Generating Ideas...' : 'Generate Starter Hashtag Ideas'}</span>
                </button>
              </div>

              <div className="flex gap-2.5">
                <input
                  type="text"
                  value={hashtagInput}
                  onChange={(e) => setHashtagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomHashtags();
                    }
                  }}
                  placeholder="Type hashtags separated by space or comma (e.g., #SpecialtyCoffee #PourOver)"
                  className="flex-1 px-4 py-2.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                />
                <button
                  type="button"
                  onClick={handleAddCustomHashtags}
                  className="px-5 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Add Tags
                </button>
              </div>

              {starterIdeas.length > 0 && (
                <div className="p-5 bg-[#EEF0F7] border border-indigo-200 rounded-xl space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-lg font-semibold text-slate-950">
                        Starter Hashtag Review Checklist
                      </h3>
                      <p className="text-sm text-slate-600">
                        Check, uncheck, or edit tags before adding them to your Verified Bank.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setStarterIdeas([])}
                        className="px-3.5 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={handleAddSelectedIdeasToBank}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 transition-colors cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          Add Selected ({starterIdeas.filter((i) => i.selected).length}) to Verified Bank
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {(['Broad', 'Niche', 'Branded'] as const).map((cat) => (
                      <div key={cat} className="space-y-2.5">
                        <p className="text-sm font-semibold text-slate-800 border-b border-slate-300 pb-1.5">
                          {cat} ({groupedIdeas[cat].length})
                        </p>
                        <div className="space-y-2">
                          {groupedIdeas[cat].map((idea) => {
                            const globalIdx = starterIdeas.findIndex(
                              (x) => x.tag === idea.tag && x.category === idea.category
                            );
                            return (
                              <div key={`${cat}-${idea.tag}`} className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={idea.selected}
                                  onChange={() =>
                                    setStarterIdeas((prev) =>
                                      prev.map((item, idx) =>
                                        idx === globalIdx ? { ...item, selected: !item.selected } : item
                                      )
                                    )
                                  }
                                  className="w-4 h-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                                />
                                <input
                                  type="text"
                                  value={idea.tag}
                                  onChange={(e) =>
                                    setStarterIdeas((prev) =>
                                      prev.map((item, idx) =>
                                        idx === globalIdx ? { ...item, tag: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="flex-1 px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {verifiedHashtags.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {verifiedHashtags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setVerifiedHashtags((prev) => prev.filter((t) => t !== tag))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-mono text-indigo-900 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                      title="Click to remove from Verified Bank"
                    >
                      <span>{tag}</span>
                      <X className="w-3.5 h-3.5 text-indigo-500" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  No verified hashtags yet. Click &ldquo;Generate Starter Hashtag Ideas&rdquo; above to seed your bank in seconds.
                </p>
              )}
            </div>
          </div>

          <div className="pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            {activeBrand ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
              >
                Delete Brand
              </button>
            ) : (
              <div />
            )}

            <button
              type="submit"
              disabled={saving}
              className="px-6 py-3 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? 'Saving Brand...' : activeBrand ? 'Save Brand Changes' : 'Create Brand'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
