import { ProPreviewHost } from '@/components/ProPreview';
import { BadgeWatcher } from '@/components/badges/BadgeWatcher';
import { WhatsNew } from '@/components/WhatsNew';
import { AfterSignInRedirect } from '@/lib/afterSignIn';
import { Switch, Route, Router as WouterRouter, useLocation, useSearch } from "wouter";
import { gameState } from '@/lib/gameBusy';
import { isRunningStandalone } from '@/hooks/use-pwa-install';
import { isInPlayApp } from '@/lib/playApp';
import { pathLang } from "@/lib/i18n";
import { ChallengeToast } from '@/components/ChallengeToast';
import { LichessChallengeToast } from '@/components/LichessChallengeToast';
import { TournamentWelcome } from '@/components/TournamentWelcome';
import { ChallengeNotifyPrompt } from '@/components/ChallengeNotifyPrompt';
import { rememberReturnTo } from '@/components/QuickSignup';
import { BoardStyleTipHost } from '@/components/BoardStyleTip';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { RealtimeBridge } from "@/components/RealtimeBridge";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UserProvider } from "@/context/UserContext";
import { SettingsProvider, useSettings, BG_PHOTOS, LookOverride, type BoardLook } from "@/context/SettingsContext";
import { STUDIO_FRAME } from "@/lib/studioFrame";
// The four bottom-bar sections (Home, Play, Games, Analysis) are bundled up
// front rather than code-split: swiping between them must show the next
// page straight away, never a loading screen first.
import { DashboardRedesign } from "@/pages/DashboardRedesign";
import { HomeClean } from "@/pages/HomeClean";
import { useHomeStyle } from "@/lib/homeStyle";
import { useKidMode, isKidsPath } from "@/lib/kids/kidMode";
import { LearnSync } from "@/lib/learnSync";
import { axonTrack } from "@/lib/axon";
import { PlayHub } from "@/pages/PlayHub";
import { GamesRedesign } from "@/pages/GamesRedesign";
import { AnalysisRedesign } from "@/pages/AnalysisRedesign";
import { ImportStatusWatcher } from "@/components/ImportStatusWatcher";
import { AutoPushPrompt } from "@/components/AutoPushPrompt";
import { ReviewAlertsPrompt } from '@/components/GameAlerts';
import { recordEntryIntent, takeEntryIntent, openBeforeLinking } from '@/lib/entryIntent';
import { MaintenanceNotice } from '@/components/MaintenanceNotice';
import { BoardLookReporter } from '@/components/BoardLookReporter';
import { BoardSetupPrompt } from "@/components/BoardSetupPrompt";
import { PathStepToast } from "@/components/PathStepToast";
import { TrialPromo } from "@/components/TrialPromo";
import { useDashboardRedesignFlag } from "@/hooks/use-app-config";
import { BackgroundJobsWatcher } from "@/components/BackgroundJobsWatcher";
import { AudioAutoplayUnlock } from "@/components/AudioAutoplayUnlock";
import { Layout } from "@/components/Layout";
import { useUser } from "@/hooks/use-user";
import React, { useEffect, useRef, Component, Suspense, lazy, type ReactNode } from "react";
import { PageLoader } from "@/components/PageLoader";
import { PublicShell } from "@/components/PublicShell";
import { apiFetch } from "@/lib/api";

function ErrorFallback({ error, fallbackNav, onReset }: { error: Error | null; fallbackNav: string; onReset: () => void }) {
  const [, navigate] = useLocation();
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-6 p-8 text-center">
      <div className="text-5xl">♟</div>
      <h1 className="text-2xl font-bold">Something went wrong</h1>
      <p className="text-muted-foreground max-w-md">{error?.message ?? 'An unexpected error occurred.'}</p>
      <button
        onClick={() => {
          onReset();
          navigate(fallbackNav);
        }}
        className="px-6 py-3 rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition-colors"
      >
        Go back
      </button>
    </div>
  );
}

class ErrorBoundary extends Component<
  { children: ReactNode; fallbackNav?: string },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: ReactNode; fallbackNav?: string }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <ErrorFallback
          error={this.state.error}
          fallbackNav={this.props.fallbackNav ?? '/'}
          onReset={() => this.setState({ hasError: false, error: null })}
        />
      );
    }
    return this.props.children;
  }
}

// After a new deploy, a tab that was already open still points at the OLD
// page bundles, which no longer exist on the server -- so opening any page it
// hasn't loaded yet fails ("most pages don't load", usually on a desktop tab
// left open across releases). When a page bundle fails to download, reload once
// to pick up the new release; the guard stops a reload loop if the failure is
// something else.
const CHUNK_RELOAD_KEY = 'cs_chunk_reload_at';
export function reloadForNewRelease(): boolean {
  try {
    const last = parseInt(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0', 10);
    if (Date.now() - last < 15000) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch { /* storage blocked: still try once */ }
  window.location.reload();
  return true;
}
function lazyRetry<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(() => factory().catch((err) => {
    if (reloadForNewRelease()) return new Promise<{ default: T }>(() => {}); // page is reloading
    throw err;
  }));
}
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (e) => {
    if (reloadForNewRelease()) e.preventDefault();
  });
}

// Pages — lazy-loaded so each page's JS only downloads when that route is
// actually visited, instead of every page (including rarely-used ones like
// Admin and ScanPosition) being bundled into the initial page load.
const Setup = lazyRetry(() => import("@/pages/Setup").then(m => ({ default: m.Setup })));
const LandingPage = lazyRetry(() => import("@/pages/LandingPage").then(m => ({ default: m.LandingPage })));
const MobileSetup = lazyRetry(() => import("@/pages/MobileSetup").then(m => ({ default: m.MobileSetup })));
const ScoutShare = lazyRetry(() => import("@/pages/ScoutShare").then(m => ({ default: m.ScoutShare })));
const ArticlesIndex = lazyRetry(() => import("@/pages/Articles").then(m => ({ default: m.ArticlesIndex })));
const SeoLanding = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.SeoLanding })));
const ChessOpeningsIndex = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.ChessOpeningsIndex })));
const ChessOpeningPage = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.ChessOpeningPage })));
const ChessTrapsIndex = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.ChessTrapsIndex })));
const ChessTrapPage = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.ChessTrapPage })));
const ChessTacticsIndex = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.ChessTacticsIndex })));
const ChessTacticPage = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.ChessTacticPage })));
const LangHome = lazyRetry(() => import("@/pages/SeoPages").then(m => ({ default: m.LangHome })));
const PublicPlayersIndex = lazyRetry(() => import("@/pages/PublicPlayers").then(m => ({ default: m.PublicPlayersIndex })));
const PublicPlayerPage = lazyRetry(() => import("@/pages/PublicPlayers").then(m => ({ default: m.PublicPlayerPage })));
const ArticlePage = lazyRetry(() => import("@/pages/Articles").then(m => ({ default: m.ArticlePage })));
const ShareCard = lazyRetry(() => import("@/pages/ShareCard").then(m => ({ default: m.ShareCard })));
const DownloadPage = lazyRetry(() => import("@/pages/Download"));
const SettingsPage = lazyRetry(() => import("@/pages/Settings"));
const ScanArchivePage = lazyRetry(() => import("@/pages/ScanArchive"));
const PrivacyPage = lazyRetry(() => import("@/pages/Privacy"));
const RafflePage = lazyRetry(() => import("@/pages/Raffle"));
const RaffleRulesPage = lazyRetry(() => import("@/pages/RaffleRules"));
const AffiliatePage = lazyRetry(() => import("@/pages/Affiliate"));
const TrapsPage = lazyRetry(() => import("@/pages/Traps"));
const BeginnerCoursesPage = lazyRetry(() => import("@/pages/BeginnerCourses"));
const StreamerStudioPage = lazyRetry(() => import("@/pages/StreamerStudio"));
const LiveStreamsPage = lazyRetry(() => import("@/pages/LiveStreams"));
const KidsHomePage = lazyRetry(() => import("@/pages/kids/KidsHome"));
const BeginnerPathPage = lazyRetry(() => import("@/pages/learn/BeginnerPath"));
const BeginnerLessonPlayPage = lazyRetry(() => import("@/pages/learn/BeginnerLessonPlay"));
const KidsWorldPage = lazyRetry(() => import("@/pages/kids/KidsWorld"));
const KidsPlayPage = lazyRetry(() => import("@/pages/kids/KidsPlay"));
const KidsGamePage = lazyRetry(() => import("@/pages/kids/KidsGame"));
const BeginnerCourseDetailPage = lazyRetry(() => import("@/pages/BeginnerCourseDetail"));
const BeginnerLessonPage = lazyRetry(() => import("@/pages/BeginnerLesson"));
const TrapTrainingPage = lazyRetry(() => import("@/pages/TrapTraining"));
const TermsPage = lazyRetry(() => import("@/pages/Terms"));
const CreditsPage = lazyRetry(() => import("@/pages/Credits"));
const AnalysisBoardPage = lazyRetry(() => import("@/pages/AnalysisBoard"));
const VsAimchessPage = lazyRetry(() => import("@/pages/VsAimchess"));
const PricingPage = lazyRetry(() => import("@/pages/Pricing"));
const ChesscomGamePage = lazyRetry(() => import("@/pages/ChesscomGame"));
const FreeReviewPage = lazyRetry(() => import("@/pages/FreeReview"));
const InstagramStartPage = lazyRetry(() => import("@/pages/InstagramStart"));
const ShareTargetPage = lazyRetry(() => import("@/pages/ShareTarget"));
const VsImproveMyChessPage = lazyRetry(() => import("@/pages/VsImproveMyChess"));
const VsFreeAnalysisPage = lazyRetry(() => import("@/pages/VsFreeAnalysis"));
const VsChessComPage = lazyRetry(() => import("@/pages/VsChessCom"));
const VsChessablePage = lazyRetry(() => import("@/pages/VsChessable"));
const VsLichessInsightsPage = lazyRetry(() => import("@/pages/VsLichessInsights"));
const Dashboard = lazyRetry(() => import("@/pages/Dashboard").then(m => ({ default: m.Dashboard })));
// Picks between the current dashboard and the new design concept based
// on the GLOBAL dashboard-redesign flag (admin-controlled, same value
// for every user -- see use-app-config.ts) -- both stay fully intact,
// this just decides which one renders at "/". Defined here (not inside
// Dashboard.tsx itself) so switching designs doesn't require loading
// the other design's whole module too. This used to read a per-account
// SettingsContext preference; replaced with the global flag per
// explicit instruction that this should apply to all users, not just
// whichever account had flipped their own switch.
function DashboardRouter() {
  const { enabled } = useDashboardRedesignFlag();
  const homeStyle = useHomeStyle();
  return !enabled ? <Dashboard /> : homeStyle === 'classic' ? <DashboardRedesign /> : <HomeClean />;
}
const Import = lazyRetry(() => import("@/pages/Import").then(m => ({ default: m.Import })));
const Games = lazyRetry(() => import("@/pages/Games").then(m => ({ default: m.Games })));
// Same global flag as DashboardRouter above -- bulk review and the H2H
// search mode only exist on the classic Games page for now, so this
// switch is purely cosmetic for anyone who hasn't touched those features.
function GamesRouter() {
  const { enabled } = useDashboardRedesignFlag();
  return enabled ? <GamesRedesign /> : <Games />;
}
const GameReplay = lazyRetry(() => import("@/pages/GameReplay").then(m => ({ default: m.GameReplay })));
const Analysis = lazyRetry(() => import("@/pages/Analysis").then(m => ({ default: m.Analysis })));
function AnalysisRouter() {
  const { enabled } = useDashboardRedesignFlag();
  return enabled ? <AnalysisRedesign /> : <Analysis />;
}
const Courses = lazyRetry(() => import("@/pages/Courses").then(m => ({ default: m.Courses })));
const LearnHub = lazyRetry(() => import("@/pages/LearnHub").then(m => ({ default: m.LearnHub })));
const CourseDetail = lazyRetry(() => import("@/pages/CourseDetail").then(m => ({ default: m.CourseDetail })));
const Endgames = lazyRetry(() => import("@/pages/Endgames").then(m => ({ default: m.Endgames })));
const TacticsPage = lazyRetry(() => import("@/pages/Tactics").then(m => ({ default: m.Tactics })));
const TacticMotifPage = lazyRetry(() => import("@/pages/Tactics").then(m => ({ default: m.TacticMotif })));
const TacticsMissedPage = lazyRetry(() => import("@/pages/Tactics").then(m => ({ default: m.TacticsMissed })));
const KidsTacticsPage = lazyRetry(() => import("@/pages/kids/KidsTactics"));
const WeaknessDetail = lazyRetry(() => import("@/pages/WeaknessDetail").then(m => ({ default: m.WeaknessDetail })));
const OpponentAnalysis = lazyRetry(() => import("@/pages/OpponentAnalysis").then(m => ({ default: m.OpponentAnalysis })));
const Openings = lazyRetry(() => import("@/pages/Openings").then(m => ({ default: m.Openings })));
const OpeningDetail = lazyRetry(() => import("@/pages/OpeningDetail").then(m => ({ default: m.OpeningDetail })));
const PracticeBots = lazyRetry(() => import("@/pages/PracticeBots").then(m => ({ default: m.PracticeBots })));
const LocalPlay = lazyRetry(() => import("@/pages/LocalPlay").then(m => ({ default: m.LocalPlay })));
// /play is the Play hub when the redesign is on; the original Local Play
// board otherwise. The board itself is always reachable at /play/local.
function PlayRouter() {
  const { enabled } = useDashboardRedesignFlag();
  return enabled ? <PlayHub /> : <LocalPlay />;
}
const LivePlay = lazyRetry(() => import("@/pages/LivePlay").then(m => ({ default: m.LivePlay })));
const FriendsPage = lazyRetry(() => import("@/pages/Friends").then(m => ({ default: m.Friends })));
const MessagesPage = lazyRetry(() => import("@/pages/Messages").then(m => ({ default: m.Messages })));
const TournamentPage = lazyRetry(() => import("@/pages/Tournament").then(m => ({ default: m.Tournament })));
const TournamentWatchPage = lazyRetry(() => import("@/pages/TournamentWatch").then(m => ({ default: m.TournamentWatch })));
const TournamentTVPage = lazyRetry(() => import("@/pages/TournamentWatch").then(m => ({ default: m.TournamentTV })));
const CreateTournamentPage = lazyRetry(() => import("@/pages/CreateTournament").then(m => ({ default: m.CreateTournament })));
const TournamentsIndexPage = lazyRetry(() => import("@/pages/TournamentsIndex").then(m => ({ default: m.TournamentsIndex })));
const LiveHistory = lazyRetry(() => import("@/pages/LiveHistory").then(m => ({ default: m.LiveHistory })));
const GameLookup = lazyRetry(() => import("@/pages/GameLookup").then(m => ({ default: m.GameLookup })));
const Subscription = lazyRetry(() => import("@/pages/Subscription").then(m => ({ default: m.Subscription })));
const Profile = lazyRetry(() => import("@/pages/Profile").then(m => ({ default: m.Profile })));
const Puzzles = lazyRetry(() => import("@/pages/Puzzles").then(m => ({ default: m.Puzzles })));
const ShopPage = lazyRetry(() => import("@/pages/Shop").then(m => ({ default: m.ShopPage })));
const SolvedPuzzles = lazyRetry(() => import("@/pages/SolvedPuzzles"));
const LastGame = lazyRetry(() => import("@/pages/LastGame"));
const PuzzleHub = lazyRetry(() => import("@/pages/PuzzleHub"));
const DailyThree = lazyRetry(() => import("@/pages/DailyThree"));
const ProgressPage = lazyRetry(() => import("@/pages/Progress"));
const ReportCard = lazyRetry(() => import("@/pages/ReportCard"));
const FieldNotes = lazyRetry(() => import("@/pages/FieldNotes"));
const ScoutSprint = lazyRetry(() => import("@/pages/ScoutSprint"));
const BotChallenge = lazyRetry(() => import("@/pages/BotChallenge"));
const Legends = lazyRetry(() => import("@/pages/Legends"));
const Coordinates = lazyRetry(() => import("@/pages/Coordinates"));
const DailyScoutPage = lazyRetry(() => import("@/pages/DailyScout"));
const LearnPath = lazyRetry(() => import("@/pages/LearnPath"));
const PathStep = lazyRetry(() => import("@/pages/PathStep"));
const ScanPosition = lazyRetry(() => import("@/pages/ScanPosition").then(m => ({ default: m.ScanPosition })));
const Explorer = lazyRetry(() => import("@/pages/Explorer").then(m => ({ default: m.Explorer })));
const Admin = lazyRetry(() => import("@/pages/Admin").then(m => ({ default: m.Admin })));
const ContentStudio = lazyRetry(() => import("@/pages/ContentStudio").then(m => ({ default: m.ContentStudio })));
const Welcome = lazyRetry(() => import("@/pages/Welcome").then(m => ({ default: m.Welcome })));
const NotFound = lazyRetry(() => import("@/pages/not-found"));
const DailyGame = lazyRetry(() => import("@/pages/DailyGame").then(m => ({ default: m.DailyGame })));
const NotificationsPage = lazyRetry(() => import("@/pages/Notifications").then(m => ({ default: m.Notifications })));
const ChallengePage = lazyRetry(() => import("@/pages/Challenge").then(m => ({ default: m.Challenge })));
const PlayNowPage = lazyRetry(() => import("@/pages/PlayNow").then(m => ({ default: m.PlayNow })));
const LichessPlayPage = lazyRetry(() => import("@/pages/LichessPlay").then(m => ({ default: m.LichessPlay })));
const LichessCallbackPage = lazyRetry(() => import("@/pages/LichessPlay").then(m => ({ default: m.LichessCallback })));
// Keyed by ?game=: going from one Lichess game to another (e.g. "next game waiting on
// your move") starts the page fresh for that game. The page never changes ?game itself.
const LichessPlayForGame = () => { const g = new URLSearchParams(useSearch()).get('game') ?? ''; return <LichessPlayPage key={g} />; };
const PLichessPlay = () => <ProtectedRoute component={LichessPlayForGame} />;
const WatchLivePage = lazyRetry(() => import("@/pages/WatchLive").then(m => ({ default: m.WatchLive })));
const PWatchLive = () => <ProtectedRoute component={WatchLivePage} />;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
    mutations: {
      retry: 0,
    },
  },
});

// Protected Route Wrapper
/** Signed out on a puzzle / traps landing page: remember it for after sign-up. */
function EntryIntentRecorder() {
  const [location] = useLocation();
  const { isAuthenticated, isAuthLoading } = useUser();
  useEffect(() => { if (!isAuthLoading && !isAuthenticated) recordEntryIntent(location); }, [location, isAuthenticated, isAuthLoading]);
  return null;
}

function ProtectedRoute({ component: Component, fallbackNav, requireAdmin, skipWelcomeRedirect, fullscreen }: { component: React.ComponentType; fallbackNav?: string; requireAdmin?: boolean; skipWelcomeRedirect?: boolean; fullscreen?: boolean }) {
  const { username, isLoaded, isAuthenticated, isAuthLoading, authUser } = useUser();
  const [location, navigate] = useLocation();

  useEffect(() => {
    if (isLoaded && !isAuthLoading && !username && !isAuthenticated) {
      // Signed out on a tournament link: come back to it after signing up.
      const m = location.match(/^\/tournaments\/([a-z0-9]+)$/i);
      if (m && m[1] !== 'new') { try { localStorage.setItem('cs_pending_tournament', m[1]); } catch { /* ignore */ } }
      // Anything else (a tournament to create, a profile, a feature from a
      // shared link): come back to it after signing up, and open the sign-up
      // box right away instead of the plain landing page.
      if (location !== '/' && !(m && m[1] !== 'new')) {
        rememberReturnTo(location + window.location.search);
        navigate('/setup?signup=1', { replace: true } as never);
        return;
      }
      navigate('/setup', { replace: true } as never);
      return;
    }
    if (requireAdmin && !isAuthLoading && isAuthenticated && !authUser?.isAdmin) {
      navigate('/', { replace: true } as never);
      return;
    }
    if (
      !skipWelcomeRedirect &&
      !isAuthLoading &&
      isAuthenticated &&
      authUser &&
      !authUser.chesscomUsername &&
      !authUser.lichessUsername &&
      !authUser.scoutUsername &&
      location !== '/welcome' &&
      // pages that don't need their games work before linking (they used to bounce back here)
      !openBeforeLinking(location)
    ) {
      // came in from a puzzle / traps page: straight there, not the account-linking welcome
      const to = takeEntryIntent();
      navigate(to ?? '/welcome', { replace: true } as never);
    }
  }, [isLoaded, username, navigate, isAuthenticated, isAuthLoading, requireAdmin, authUser, skipWelcomeRedirect, location]);

  if (!isLoaded || isAuthLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background">
        <div className="text-4xl animate-bounce">&#9820;</div>
        <div className="w-32 h-1 bg-primary/15 rounded-full overflow-hidden">
          <div className="h-full w-[30%] bg-primary rounded-full animate-[barSlide_1.4s_ease-in-out_infinite]"
            style={{ animation: 'barSlide 1.4s ease-in-out infinite' }} />
        </div>
      </div>
    );
  }
  if (!username && !isAuthenticated) return null;
  if (requireAdmin && !authUser?.isAdmin) return null;

  return (
    <Layout fullscreen={fullscreen}>
      <ErrorBoundary fallbackNav={fallbackNav ?? '/'}>
        <Component />
      </ErrorBoundary>
    </Layout>
  );
}

const PDashboard     = () => <ProtectedRoute component={DashboardRouter} />;
const PImport        = () => <ProtectedRoute component={Import} />;
const PGames         = () => <ProtectedRoute component={GamesRouter} />;
const PGameReplay    = () => <ProtectedRoute component={GameReplay} fallbackNav="/games" />;
const PAnalysis      = () => <ProtectedRoute component={AnalysisRouter} />;
const PWeakness      = () => <ProtectedRoute component={WeaknessDetail} fallbackNav="/analysis" />;
const PCourses       = () => <ProtectedRoute component={Courses} />;
const PLearnHub      = () => <ProtectedRoute component={LearnHub} />;
const PCourseDetail  = () => <ProtectedRoute component={CourseDetail} fallbackNav="/courses" fullscreen />;
const PEndgames      = () => <ProtectedRoute component={Endgames} />;
const POpenings      = () => <ProtectedRoute component={Openings} />;
const POpeningDetail = () => <ProtectedRoute component={OpeningDetail} fallbackNav="/openings" />;
const POpponents     = () => <ProtectedRoute component={OpponentAnalysis} />;
const PPracticeBots  = () => <ProtectedRoute component={PracticeBots} />;
const PLocalPlay     = () => <ProtectedRoute component={PlayRouter} />;
const PLocalBoard    = () => <ProtectedRoute component={LocalPlay} />;
const PLivePlay      = () => <ProtectedRoute component={LivePlay} />;
const PFriends       = () => <ProtectedRoute component={FriendsPage} />;
const PMessages      = () => <ProtectedRoute component={MessagesPage} />;
// Tournaments are public: signed-out visitors get them in a light frame,
// signed-in players inside the app as usual.
function PublicOrApp({ component: Component, skipWelcomeRedirect, fullscreen }: { component: React.ComponentType; skipWelcomeRedirect?: boolean; fullscreen?: boolean }) {
  const { isAuthenticated, isAuthLoading } = useUser();
  if (isAuthLoading) return <PageLoader />;
  if (!isAuthenticated) return <PublicShell><Suspense fallback={<PageLoader />}><Component /></Suspense></PublicShell>;
  return <ProtectedRoute component={Component} skipWelcomeRedirect={skipWelcomeRedirect} fullscreen={fullscreen} />;
}
const PTournament    = () => <PublicOrApp component={TournamentPage} />;
const PTournaments   = () => <PublicOrApp component={TournamentsIndexPage} />;
const PTournamentWatch = () => <PublicOrApp component={TournamentWatchPage} />;
const PTournamentTV  = () => <PublicOrApp component={TournamentTVPage} />;
const PCreateTournament = () => <ProtectedRoute component={CreateTournamentPage} />;
// Daily games are a tab of Play Online now; /daily (old links, notifications) opens that tab.
const DailyTab = () => <LivePlay initialTab="daily" />;
const PDailyGames    = () => <ProtectedRoute component={DailyTab} />;
const PDailyGame     = () => <ProtectedRoute component={DailyGame} />;
const PNotifications = () => <ProtectedRoute component={NotificationsPage} />;
const PTraps         = () => <ProtectedRoute component={TrapsPage} />;
const PTactics       = () => <ProtectedRoute component={TacticsPage} />;
const PTacticMotif   = () => <ProtectedRoute component={TacticMotifPage} />;
const PTacticsMissed = () => <ProtectedRoute component={TacticsMissedPage} />;
const PTrapTraining  = () => <ProtectedRoute component={TrapTrainingPage} />;
const PBeginnerCourses = () => <ProtectedRoute component={BeginnerCoursesPage} requireAdmin />;
const PStreamerStudio = () => <ProtectedRoute component={StreamerStudioPage} requireAdmin fullscreen />;
const PLiveStreams = () => <ProtectedRoute component={LiveStreamsPage} requireAdmin fullscreen />;
// Pro members' studio (the page itself checks Pro) and the watch page for anyone signed in
const PStudio = () => <ProtectedRoute component={StreamerStudioPage} fullscreen />;
const PStreams = () => <ProtectedRoute component={LiveStreamsPage} fullscreen />;
// Chess for Kids works without signing in (progress stays on the device), so
// a child locked in Kid Mode is never bounced to a login screen.
const kidsPage = (C: React.ComponentType) => () => <ErrorBoundary fallbackNav="/kids"><C /></ErrorBoundary>;
const PKidsHome = kidsPage(KidsHomePage);
const PKidsWorld = kidsPage(KidsWorldPage);
const PKidsPlay = kidsPage(KidsPlayPage);
const PKidsGame = kidsPage(KidsGamePage);
const PKidsTactics = kidsPage(KidsTacticsPage);
// The Beginner Path is open to visitors too (a shareable way in: try a lesson
// before signing up). Signed in, it skips the link-your-account redirect,
// since brand-new players may not have a chess.com / Lichess account yet.
const PBeginnerPath = () => <PublicOrApp component={BeginnerPathPage} skipWelcomeRedirect />;
const PBeginnerLessonPlay = () => <PublicOrApp component={BeginnerLessonPlayPage} skipWelcomeRedirect fullscreen />;
const PBeginnerCourseDetail = () => <ProtectedRoute component={BeginnerCourseDetailPage} requireAdmin />;
const PBeginnerLesson = () => <ProtectedRoute component={BeginnerLessonPage} requireAdmin />;
const PLiveHistory   = () => <ProtectedRoute component={LiveHistory} fallbackNav="/live" />;
const PGameLookup    = () => <ProtectedRoute component={GameLookup} />;
const PSubscription  = () => <ProtectedRoute component={Subscription} />;
const PProfile       = () => <ProtectedRoute component={Profile} />;
const PPuzzles       = () => <ProtectedRoute component={Puzzles} />;
const PShop          = () => <ProtectedRoute component={ShopPage} />;
const PSolvedPuzzles = () => <ProtectedRoute component={SolvedPuzzles} />;
const PLastGame = () => <ProtectedRoute component={LastGame} />;
const PPuzzleHub = () => <ProtectedRoute component={PuzzleHub} />;
const PDailyThree = () => <ProtectedRoute component={DailyThree} />;
const PProgress = () => <ProtectedRoute component={ProgressPage} />;
const PReportCard = () => <ProtectedRoute component={ReportCard} />;
const PFieldNotes = () => <ProtectedRoute component={FieldNotes} />;
const PScoutSprint = () => <ProtectedRoute component={ScoutSprint} />;
const PBotChallenge = () => <ProtectedRoute component={BotChallenge} />;
const PLearnPath = () => <ProtectedRoute component={LearnPath} />;
const PPathStep = () => <ProtectedRoute component={PathStep} />;
const PScanPosition  = () => <ProtectedRoute component={ScanPosition} />;
const PExplorer      = () => <ProtectedRoute component={Explorer} />;
const PAdmin         = () => <ProtectedRoute component={Admin} />;
const PContentStudio = () => <ProtectedRoute component={ContentStudio} />;
const StudioRender = lazyRetry(() => import("@/pages/StudioRender").then(m => ({ default: m.StudioRender })));
const PStudioRender = () => <ProtectedRoute component={StudioRender} />;
const PWelcome       = () => <ProtectedRoute component={Welcome} skipWelcomeRedirect />;

function getVisitorId(): string {
  const key = 'chess_coach_visitor_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}

// Where this visit came from: utm tags on the link, or the site that linked
// here. Sent once, with the first page of the visit.
let sourceSent = false;
function visitSource(): { utmSource?: string; utmCampaign?: string; referrerHost?: string } {
  if (sourceSent) return {};
  sourceSent = true;
  try {
    const q = new URLSearchParams(window.location.search);
    const out: { utmSource?: string; utmCampaign?: string; referrerHost?: string } = {};
    if (q.get('utm_source')) out.utmSource = q.get('utm_source')!;
    if (q.get('utm_campaign')) out.utmCampaign = q.get('utm_campaign')!;
    if (document.referrer) {
      const h = new URL(document.referrer).hostname.replace(/^www\./, '');
      if (h && h !== window.location.hostname.replace(/^www\./, '')) out.referrerHost = h;
    }
    return out;
  } catch { return {}; }
}

// Where this visitor is (country, city, time zone), looked up once per visit
// from chessscout.net/api/geo and sent with the next page view.
let geoPromise: Promise<Record<string, string | null> | null> | null = null;
// Sent again after signing in, so it lands on the new account too.
let geoSentFor: string | null = null;
function visitGeo(who: string): Promise<Record<string, string | null> | null> {
  if (geoSentFor === who) return Promise.resolve(null);
  if (!geoPromise) {
    let tz: string | null = null;
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { /* ignore */ }
    geoPromise = fetch(`${import.meta.env.BASE_URL}api/geo`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((g: Record<string, string | null>) => ({ country: g.country ?? null, region: g.region ?? null, city: g.city ?? null, timezone: tz || g.timezone || null }));
  }
  return geoPromise.then((g) => { geoSentFor = who; return g; });
}

// New releases: an app that stays open (above all the Android app) keeps running the code
// it opened with. It checks for a new release when it comes back on screen and every 10
// minutes, then reloads at a safe moment: on the next change of page, or straight away when
// it comes back on screen. Never while a game could be going on.
const GAME_PAGE = /^\/(live|lichess|daily|play|practice|play-now|kids)(\/|$)/;
const bundleOf = (html: string) => html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1] ?? null;
function ReleaseWatcher() {
  const [location] = useLocation();
  const stale = useRef(false);
  const where = useRef(location);
  where.current = location;
  // Safe to reload: not on a game page, or on one that says no game is being played.
  const safe = () => !GAME_PAGE.test(where.current) || gameState() === 'idle';
  useEffect(() => {
    const el = document.querySelector('script[type="module"][src*="/assets/index-"]') as HTMLScriptElement | null;
    const mine = el ? new URL(el.src).pathname : null;
    if (!mine) return; // development build
    let last = 0;
    const check = async (comingBack: boolean) => {
      if (Date.now() - last < 60_000) { if (comingBack && stale.current && safe()) window.location.reload(); return; }
      last = Date.now();
      try {
        const r = await fetch(`/index.html?release=${Date.now()}`, { cache: 'no-store' });
        const latest = r.ok ? bundleOf(await r.text()) : null;
        if (latest && latest !== mine) stale.current = true;
      } catch { /* offline */ }
      if (comingBack && stale.current && safe()) window.location.reload();
    };
    const onVis = () => { if (document.visibilityState === 'visible') void check(true); };
    document.addEventListener('visibilitychange', onVis);
    const t = setInterval(() => void check(false), 10 * 60_000);
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(t); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Moving to another page: a good moment to pick up the new release. Leaving a finished
  // game for the Live or Lichess lobby (New game) counts too: the search starts again
  // from the same link after the reload.
  const first = useRef(true);
  const prev = useRef(location);
  useEffect(() => {
    const from = prev.current; prev.current = location;
    if (first.current) { first.current = false; return; }
    if (!stale.current) return;
    const lobby = /^\/(live|lichess)\/?$/.test(location.split('?')[0]);
    const leftIdleGame = GAME_PAGE.test(from) && gameState() === 'idle';
    if (!GAME_PAGE.test(location) || (lobby && leftIdleGame)) window.location.reload();
  }, [location]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Inside a frame (the Content Studio's app footage) nothing is counted.
const IN_FRAME = (() => { try { return window.self !== window.top; } catch { return true; } })();
function PageTracker() {
  if (IN_FRAME) return null;
  return <PageTrackerInner />;
}
function PageTrackerInner() {
  const [location] = useLocation();
  const { authUser } = useUser();
  const who = authUser?.id ?? 'visitor';
  const whoRef = useRef(who);
  // AppLovin Axon: a page view on every screen change (never for kids pages).
  useEffect(() => { if (!isKidsPath(location)) axonTrack('page_view'); }, [location]);
  // A referral code on any shared link (?ref=CODE) is kept for signup.
  useEffect(() => {
    try {
      const ref = new URLSearchParams(window.location.search).get('ref');
      if (ref && /^[A-Za-z0-9_-]{3,40}$/.test(ref)) localStorage.setItem('chessscout_ref', ref.toUpperCase());
    } catch { /* ignore */ }
  }, [location]);
  useEffect(() => {
    const source = visitSource();
    void visitGeo(whoRef.current).catch(() => null).then((geo) => apiFetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      // automated: the browser says it's driven by a script (headless/test tools)
      // ownTool: our own screenshot tools add ?cs_shot=1 (Share Kit, store and link-preview shots)
      body: JSON.stringify({ path: location, visitorId: getVisitorId(), automated: navigator.webdriver === true, ownTool: new URLSearchParams(window.location.search).has('cs_shot'), touchPoints: navigator.maxTouchPoints ?? 0, appMode: isInPlayApp() ? 'android_app' : isRunningStandalone() ? 'installed' : 'browser', ...source, ...(geo ? { geo } : {}) }),
    })).catch(() => {});
  }, [location]);
  // Signed in after the first page: put the location on the account too.
  useEffect(() => {
    whoRef.current = who;
    if (who === 'visitor') return;
    void visitGeo(who).then((geo) => {
      if (!geo) return;
      void apiFetch('/api/track/geo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ geo }) }).catch(() => {});
    }).catch(() => {});
  }, [who]);
  return null;
}

// Scroll the window (and the main scroll container, if any) to the top
// whenever the route path changes, so each page starts at the top.
function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    } catch {
      window.scrollTo(0, 0);
    }
    const main = document.querySelector('main');
    if (main && typeof main.scrollTo === 'function') {
      main.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [location]);
  return null;
}

// Every device now gets the full LandingPage. It used to be desktop-only: phones
// (including the installed app) were sent to the minimal one-screen sign-up, so a
// landing-page redesign was never visible on mobile. That minimal screen is kept,
// not removed -- open /setup?quick=1 to get it (e.g. for a deep link from the app).
function SetupRouter() {
  const quick = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('quick') === '1';
  return quick ? <MobileSetup /> : <LandingPage />;
}

function RedirectTo({ to }: { to: string }) {
  const [, navigate] = useLocation();
  useEffect(() => { navigate(to, { replace: true } as never); }, [to, navigate]);
  return null;
}

// Kid Mode: while it's on, the only pages are the kids ones. Anything else
// (a bookmark, the back button, a notification link) goes back to /kids.
function KidModeLock() {
  const [location, navigate] = useLocation();
  useEffect(() => { navigate('/kids', { replace: true } as never); }, [location, navigate]);
  return null;
}

// Search-friendly public pages (English addresses; /xx/... for other languages).
const SEO_PATHS = ['play-chess-online', 'chess-for-kids', 'learn-chess', 'chess-puzzles', 'chess-tournaments', 'chess-game-analysis', 'scout-chess-opponent',
  'review-chess-com-games-free', 'analyze-lichess-games', 'best-free-chess-game-review', 'how-to-stop-blundering', 'find-chess-weaknesses', 'chess-com-review-extension', 'chess-puzzles-from-your-games',
  'learn-chess-step-by-step', 'chess-improvement-plan'];

/** /es, /pt/chess-for-kids, ...: a public page in another language. */
function LangRoutes({ lang, rest }: { lang: string; rest: string }) {
  const key = rest.replace(/^\/|\/$/g, '');
  if (!key) return <LangHome Landing={SetupRouter} />;
  if (SEO_PATHS.includes(key) || key === 'pricing') return <SeoLanding pageKey={key} lang={lang} />;
  return <RedirectTo to={rest} />;
}

function Router() {
  const kidMode = useKidMode();
  const [where] = useLocation();
  if (kidMode && !isKidsPath(where)) return <KidModeLock />;
  const pl = pathLang(where);
  if (pl) return <><ScrollToTop /><PageTracker /><ReleaseWatcher /><LangRoutes lang={pl.lang} rest={pl.rest} /></>;
  return (
    <><ScrollToTop /><PageTracker /><ReleaseWatcher /><BoardStyleTipHost /><Switch>
      <Route path="/setup" component={SetupRouter} />
      {SEO_PATHS.map((k) => <Route key={k} path={`/${k}`}>{() => <SeoLanding pageKey={k} />}</Route>)}
      <Route path="/chess-openings" component={ChessOpeningsIndex} />
      <Route path="/chess-openings/:slug" component={ChessOpeningPage} />
      <Route path="/chess-traps" component={ChessTrapsIndex} />
      <Route path="/chess-traps/:slug" component={ChessTrapPage} />
      <Route path="/chess-tactics" component={ChessTacticsIndex} />
      <Route path="/chess-tactics/:slug" component={ChessTacticPage} />
      <Route path="/scout/:data" component={ScoutShare} />
      <Route path="/players" component={PublicPlayersIndex} />
      <Route path="/players/:slug" component={PublicPlayerPage} />
      <Route path="/learn" component={ArticlesIndex} />
      <Route path="/learn/:slug" component={ArticlePage} />
      <Route path="/blog/:slug">{(p: { slug: string }) => <RedirectTo to={`/learn/${p.slug}`} />}</Route>
      <Route path="/blog"><RedirectTo to="/learn" /></Route>
      <Route path="/share/:data" component={ShareCard} />
      <Route path="/download" component={DownloadPage} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/scan-archive" component={ScanArchivePage} />
      <Route path="/privacy" component={PrivacyPage} />
      <Route path="/challenge/:code" component={ChallengePage} />
      {/* Play a bot straight away, no account (for visitors from ads, reels and links) */}
      <Route path="/play-now" component={PlayNowPage} />
      {/* Lichess sign-in comes back here (Play on Lichess) */}
      <Route path="/lichess-callback" component={LichessCallbackPage} />
      <Route path="/raffle" component={RafflePage} />
      <Route path="/raffle-rules" component={RaffleRulesPage} />
      <Route path="/affiliate" component={AffiliatePage} />
      <Route path="/terms" component={TermsPage} />
      <Route path="/credits" component={CreditsPage} />
      {/* Free analysis board: Stockfish on the device, no account */}
      <Route path="/analysis-board" component={AnalysisBoardPage} />
      {/* free, no account: guess-the-move with famous games, the coordinate drill, today's Daily Scout */}
      <Route path="/legends" component={Legends} />
      <Route path="/coordinates" component={Coordinates} />
      <Route path="/daily" component={DailyScoutPage} />
      <Route path="/vs/aimchess" component={VsAimchessPage} />
      <Route path="/pricing" component={PricingPage} />
      <Route path="/review" component={FreeReviewPage} />
      <Route path="/instagram" component={InstagramStartPage} />
      <Route path="/share" component={ShareTargetPage} />
      <Route path="/cc/:gameId" component={ChesscomGamePage} />
      <Route path="/vs/improve-my-chess" component={VsImproveMyChessPage} />
      <Route path="/vs/free-chess-analysis" component={VsFreeAnalysisPage} />
      <Route path="/vs/chess-com-game-review" component={VsChessComPage} />
      <Route path="/vs/chessable" component={VsChessablePage} />
      <Route path="/vs/lichess-insights" component={VsLichessInsightsPage} />
      <Route path="/welcome" component={PWelcome} />

      {/* Protected Routes — stable named components prevent remounting on every render */}
      <Route path="/"            component={PDashboard} />
      <Route path="/import"      component={PImport} />
      <Route path="/games"       component={PGames} />
      <Route path="/games/:id"   component={PGameReplay} />
      <Route path="/analysis"    component={PAnalysis} />
      <Route path="/analysis/:id" component={PWeakness} />
      <Route path="/courses"     component={PCourses} />
      <Route path="/learning"    component={PLearnHub} />
      <Route path="/courses/:id" component={PCourseDetail} />
      <Route path="/endgames"    component={PEndgames} />
      <Route path="/openings"        component={POpenings} />
      <Route path="/openings/:eco"   component={POpeningDetail} />
      <Route path="/opponents"       component={POpponents} />
      <Route path="/practice"        component={PPracticeBots} />
      <Route path="/play"            component={PLocalPlay} />
      <Route path="/play/local"      component={PLocalBoard} />
      <Route path="/live"            component={PLivePlay} />
      <Route path="/lichess"         component={PLichessPlay} />
      <Route path="/watch"           component={PWatchLive} />
      <Route path="/friends"         component={PFriends} />
      <Route path="/messages/:userId" component={PMessages} />
      <Route path="/tournaments" component={PTournaments} />
      <Route path="/tournaments/new" component={PCreateTournament} />
      <Route path="/tournaments/:id/watch/:gameId" component={PTournamentWatch} />
      <Route path="/tournaments/:id/tv" component={PTournamentTV} />
      <Route path="/tournaments/:id" component={PTournament} />
      <Route path="/daily"           component={PDailyGames} />
      <Route path="/notifications"   component={PNotifications} />
      <Route path="/daily/:id"       component={PDailyGame} />
      <Route path="/correspondence/:id" component={PDailyGame} />
      <Route path="/traps/:id" component={PTrapTraining} />
<Route path="/admin/beginner-courses/:id" component={PBeginnerCourseDetail} />
<Route path="/admin/beginner-courses" component={PBeginnerCourses} />
<Route path="/admin/streamer" component={PStreamerStudio} />
<Route path="/admin/live-streams" component={PLiveStreams} />
      <Route path="/studio" component={PStudio} />
      <Route path="/streams" component={PStreams} />
      <Route path="/beginner/:unit/:lesson" component={PBeginnerLessonPlay} />
      <Route path="/beginner" component={PBeginnerPath} />
      <Route path="/beginners" component={PBeginnerPath} />
      <Route path="/kids/benny" component={PKidsGame} />
      <Route path="/kids/tactics" component={PKidsTactics} />
      <Route path="/kids/:world/:level" component={PKidsPlay} />
      <Route path="/kids/:world" component={PKidsWorld} />
      <Route path="/kids" component={PKidsHome} />
      {/* old admin-preview addresses keep working */}
      <Route path="/admin/beginner/:unit/:lesson">{(p) => <RedirectTo to={`/beginner/${p.unit}/${p.lesson}`} />}</Route>
      <Route path="/admin/beginner"><RedirectTo to="/beginner" /></Route>
      <Route path="/admin/kids/:a/:b">{(p) => <RedirectTo to={`/kids/${p.a}/${p.b}`} />}</Route>
      <Route path="/admin/kids/:a">{(p) => <RedirectTo to={`/kids/${p.a}`} />}</Route>
      <Route path="/admin/kids"><RedirectTo to="/kids" /></Route>
<Route path="/admin/beginner-lessons/:id" component={PBeginnerLesson} />
      <Route path="/traps"     component={PTraps} />
      <Route path="/tactics"         component={PTactics} />
      <Route path="/tactics/missed"  component={PTacticsMissed} />
      <Route path="/tactics/:id"     component={PTacticMotif} />
      <Route path="/live/history"    component={PLiveHistory} />
      <Route path="/lookup"          component={PGameLookup} />
      <Route path="/puzzles"          component={PPuzzles} />
      <Route path="/shop"             component={PShop} />
      <Route path="/puzzles/solved"   component={PSolvedPuzzles} />
      <Route path="/puzzles/hub"      component={PPuzzleHub} />
      <Route path="/daily-three"      component={PDailyThree} />
      <Route path="/progress"         component={PProgress} />
      <Route path="/report-card"      component={PReportCard} />
      <Route path="/field-notes"      component={PFieldNotes} />
      <Route path="/sprint"           component={PScoutSprint} />
      <Route path="/bot-challenge"    component={PBotChallenge} />
      <Route path="/path/step/:key"   component={PPathStep} />
      <Route path="/path"             component={PLearnPath} />
      <Route path="/last-game"        component={PLastGame} />
      <Route path="/scan"             component={PScanPosition} />
      <Route path="/explore"          component={PExplorer} />
      <Route path="/admin/studio"     component={PContentStudio} />
      <Route path="/studio-render"    component={PStudioRender} />
      <Route path="/admin"            component={PAdmin} />
      <Route path="/subscription"    component={PSubscription} />
      <Route path="/profile"          component={PProfile} />

      <Route component={NotFound} />
    </Switch></>
  );
}

function PageLoadingFallback() {
  return <PageLoader />;
}

function AppBackgroundWrapper({ children }: { children: React.ReactNode }) {
  const { appBackgroundCss, uiStyle, bgPhoto, cardGlass } = useSettings();
  const photo = uiStyle === 'photo' ? BG_PHOTOS.find((p) => p.id === bgPhoto) ?? BG_PHOTOS[0] : null;
  // Photo look: the html class switches every card to see-through (index.css).
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle('cs-photo', !!photo);
    if (photo) el.dataset.glass = cardGlass; else delete el.dataset.glass;
    // bright backdrops (white, green) get firmer cards and shadowed text
    if (photo?.tone === 'light') el.dataset.tone = 'light'; else delete el.dataset.tone;
  }, [photo, cardGlass]);
  // Per-backdrop blur/shade (plain colours and boards aren't blurred).
  const backdropVars = photo ? {
    ...(photo.blur != null ? { '--photo-blur': `${photo.blur}px` } : {}),
    ...(photo.shade != null ? { '--photo-shade': String(photo.shade) } : {}),
  } as React.CSSProperties : undefined;
  return (
    <div style={{ minHeight: '100vh', ...(photo ? {} : appBackgroundCss) }}>
      {photo && (
        <div className="cs-photo-backdrop" aria-hidden="true" style={backdropVars}>
          <div className="cs-photo-backdrop-img" style={photo.css ? { background: photo.css } : { backgroundImage: `url("${photo.src}")` }} />
          <div className="cs-photo-backdrop-shade" />
        </div>
      )}
      {children}
    </div>
  );
}

/** Grown-up pop-ups (notification prompts, live challenges, import toasts) stay out of Kid Mode. */
function NotInKidMode({ children }: { children: ReactNode }) {
  return useKidMode() ? null : <>{children}</>;
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <UserProvider>
          <SettingsProvider>
            <AppBackgroundWrapper>
              <TooltipProvider>
                <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
                  <Suspense fallback={<PageLoadingFallback />}>
                    {STUDIO_FRAME?.look ? <LookOverride look={STUDIO_FRAME.look as unknown as BoardLook}><Router /></LookOverride> : <Router />}
                  </Suspense>
                  <NotInKidMode>
                    <ImportStatusWatcher />
                    <ChallengeToast />
                    <LichessChallengeToast />
                    <TournamentWelcome />
                    <ChallengeNotifyPrompt />
                    <BackgroundJobsWatcher />
                    <AutoPushPrompt />
                    <TrialPromo />
                    <MaintenanceNotice />
                    <BoardSetupPrompt />
                    <PathStepToast />
                    <BadgeWatcher />
                    <WhatsNew />
                    <ProPreviewHost />
                    <BoardLookReporter />
                    <EntryIntentRecorder />
                    <ReviewAlertsPrompt />
                    <AfterSignInRedirect />
                    <RealtimeBridge />
                  </NotInKidMode>
                  <AudioAutoplayUnlock />
                  <LearnSync />
                </WouterRouter>
                <Toaster />
              </TooltipProvider>
            </AppBackgroundWrapper>
          </SettingsProvider>
        </UserProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
