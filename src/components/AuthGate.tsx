import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, CalendarCheck2, CheckSquare, FileSpreadsheet, Sparkles } from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase.ts';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7FB] flex flex-col justify-between">
      <header className="bg-slate-950 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-4 flex items-center justify-between gap-8">
          <span className="font-display text-2xl font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
            Cadence
          </span>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <span className="whitespace-nowrap shrink-0">Brand Voice</span>
            <span className="whitespace-nowrap shrink-0">Topic Skeleton</span>
            <span className="whitespace-nowrap shrink-0">Client Magic Links</span>
            <span className="whitespace-nowrap shrink-0">CSV Export</span>
          </nav>
          <button
            type="button"
            onClick={handleSignIn}
            disabled={loading}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? 'Signing in...' : 'Agency Sign In'}
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 lg:px-8 py-16 lg:py-20 w-full grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-sm font-semibold tracking-wide text-indigo-700">
            Agency Content Operations
          </p>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.35rem] font-semibold tracking-tight text-slate-950 leading-[1.12]">
            Monthly social calendars built for client sign-off, not endless spreadsheets.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
            Turn each client&apos;s brand voice, verified hashtags, and monthly pillar counts into an editable topic skeleton, platform-tuned copy, a zero-login client review link, and a clean scheduler-ready CSV.
          </p>

          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={loading}
              className="inline-flex items-center gap-2.5 px-7 py-3.5 text-base font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <span>{loading ? 'Connecting Google Account...' : 'Sign in with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <span className="text-sm text-slate-500">
              Agency workspace access · Zero-login Magic Links for clients
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 bg-slate-950 text-slate-100 rounded-2xl p-8 space-y-5 border border-slate-800">
          <h2 className="font-display text-xl font-semibold text-white">
            Four-Step Agency Workflow
          </h2>
          <div className="divide-y divide-slate-800">
            <div className="py-4 flex items-start gap-4">
              <Sparkles className="w-5 h-5 text-indigo-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-base font-semibold text-white">
                  01. Brand Voice &amp; Verified Hashtag Bank
                </p>
                <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                  Anchor AI copy in 3–5 real example posts, banned clichés, standard CTAs, and vetted tags.
                </p>
              </div>
            </div>
            <div className="py-4 flex items-start gap-4">
              <CheckSquare className="w-5 h-5 text-teal-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-base font-semibold text-white">
                  02. Topic Skeleton Checkpoint
                </p>
                <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                  Lock exact pillar counts, campaign arcs, and posting days before sequential batch generation.
                </p>
              </div>
            </div>
            <div className="py-4 flex items-start gap-4">
              <CalendarCheck2 className="w-5 h-5 text-amber-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-base font-semibold text-white">
                  03. Version-Locked Client Magic Link
                </p>
                <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                  Clients approve or request edits with zero login; agency edits automatically reset approvals.
                </p>
              </div>
            </div>
            <div className="pt-4 flex items-start gap-4">
              <FileSpreadsheet className="w-5 h-5 text-emerald-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-base font-semibold text-white">
                  04. Scheduler-Ready Approved CSV
                </p>
                <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                  Strict export gate ships only approved, comment-resolved posts ready for scheduling tools.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-4 flex items-center justify-between text-sm text-slate-500">
          <span>Cadence Agency Workspace</span>
          <span>Built for multi-brand social teams</span>
        </div>
      </footer>
    </div>
  );
}
