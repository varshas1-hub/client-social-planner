import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import { AuthGate } from './components/AuthGate.tsx';
import { BrandWorkspace } from './components/BrandWorkspace.tsx';
import { BriefSkeletonScreen } from './components/BriefSkeletonScreen.tsx';
import { CalendarEditor } from './components/CalendarEditor.tsx';
import { ClientReviewPage } from './components/ClientReviewPage.tsx';
import { auth } from './lib/firebase.ts';
import {
  subscribeBrands,
  subscribeCalendarPosts,
  subscribeCalendars,
} from './lib/repository.ts';
import type { Brand, Calendar, Post } from './shared/types.ts';

type AgencyTab = 'brands' | 'brief' | 'calendar';

function extractReviewTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/review\/([a-zA-Z0-9_-]{24,64})\/?$/);
  return match ? match[1] : null;
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [activeTab, setActiveTab] = useState<AgencyTab>('brands');
  const [brands, setBrands] = useState<Brand[]>([]);
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (nextPath: string) => {
    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
  };

  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setBrands([]);
      setCalendars([]);
      setPosts([]);
      return;
    }

    const unsubBrands = subscribeBrands(user.uid, (items) => {
      setBrands(items);
      setSelectedBrandId((curr) =>
        curr && items.some((b) => b.id === curr) ? curr : items[0]?.id ?? null
      );
    });

    const unsubCalendars = subscribeCalendars(user.uid, (items) => {
      setCalendars(items);
      setSelectedCalendarId((curr) =>
        curr && items.some((c) => c.id === curr) ? curr : items[0]?.id ?? null
      );
    });

    return () => {
      unsubBrands();
      unsubCalendars();
    };
  }, [user]);

  const activeCalendar =
    calendars.find((c) => c.id === selectedCalendarId) ?? calendars[0] ?? null;

  useEffect(() => {
    if (!user || !activeCalendar) {
      setPosts([]);
      return;
    }
    return subscribeCalendarPosts(
      user.uid,
      activeCalendar.id,
      activeCalendar.magicLinkToken,
      setPosts
    );
  }, [user, activeCalendar?.id, activeCalendar?.magicLinkToken]);

  const reviewToken = extractReviewTokenFromPath(pathname);
  if (reviewToken) {
    return (
      <ClientReviewPage
        magicToken={reviewToken}
        onExitPreview={user ? () => navigate('/') : undefined}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center">
        <p className="text-base text-slate-600">Loading workspace...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  return (
    <div className="min-h-screen bg-[#F6F7FB] flex flex-col">
      {/* 3-Zone Obsidian Top Bar */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-3.5 flex items-center justify-between gap-8">
          {/* Zone 1: Single wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('brands')}
            className="font-display text-2xl font-semibold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cadence
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="flex items-center gap-7 text-[15px] font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('brands')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'brands'
                  ? 'border-indigo-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              1. Brand Setup
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('brief')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'brief'
                  ? 'border-indigo-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              2. Brief &amp; Skeleton
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('calendar')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'calendar'
                  ? 'border-indigo-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              3. Calendar Editor
            </button>
          </nav>

          {/* Zone 3: 1 primary workspace account control */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden lg:inline text-sm text-slate-400 max-w-[200px] truncate">
              {user.email}
            </span>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded-lg hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 lg:px-8 py-9">
        {activeTab === 'brands' && (
          <BrandWorkspace
            userId={user.uid}
            brands={brands}
            selectedBrandId={selectedBrandId}
            onSelectBrand={setSelectedBrandId}
            onProceedToBrief={(bId) => {
              setSelectedBrandId(bId);
              setActiveTab('brief');
            }}
          />
        )}

        {activeTab === 'brief' && (
          <BriefSkeletonScreen
            userId={user.uid}
            brands={brands}
            initialBrandId={selectedBrandId}
            onCalendarCreated={(calId) => {
              setSelectedCalendarId(calId);
              setActiveTab('calendar');
            }}
            onNavigateToBrands={() => setActiveTab('brands')}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarEditor
            userId={user.uid}
            brands={brands}
            calendars={calendars}
            selectedCalendarId={selectedCalendarId}
            onSelectCalendar={setSelectedCalendarId}
            posts={posts}
            onGoToBrief={() => setActiveTab('brief')}
            onPreviewReviewLink={(token) => navigate(`/review/${token}`)}
          />
        )}
      </main>
    </div>
  );
}
