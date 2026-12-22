// Public, search-friendly pages (chessscout.net/play-chess-online,
// /chess-for-kids, ... and their translations at /es/..., /pt/..., etc.).
//
// The English copy below is the source of truth. A slow background job
// translates each translatable page into every site language with the same
// AI model the article engine uses, and stores the result in
// seo_translations. A page is only offered in a language (hreflang tags,
// sitemap, /xx/ address) once its translation exists, so nothing half-done
// is ever shown to search engines.
//
// Links inside the copy use "@key" for other pages here, so a translated
// page links to the same language's version of the other page.
//
// Keep every claim true: features, prices and limits must match the app.

import { askFreeAi, freeAiAvailable, stripFence } from "./freeAi";
import OpenAI from "openai";
import { createHash } from "crypto";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";
import { pingIndexNow } from "./indexNow";
import { trackAiUsage, AI_FEATURES } from "./aiUsageTracker";

export const SITE_LANGS = ["en", "es", "pt", "fr", "de", "it", "nl", "pl", "ru", "uk", "tr", "ro", "cs", "hu", "el", "sv", "ar", "fa", "hi", "bn", "id", "vi", "th", "tl", "zh-CN", "zh-TW", "ja", "ko"] as const;
export const LANG_NAMES: Record<string, string> = {
  en: "English", es: "Spanish", pt: "Portuguese (Brazil)", fr: "French", de: "German", it: "Italian", nl: "Dutch", pl: "Polish", ru: "Russian",
  uk: "Ukrainian", tr: "Turkish", ro: "Romanian", cs: "Czech", hu: "Hungarian", el: "Greek", sv: "Swedish", ar: "Arabic", fa: "Persian (Farsi)",
  hi: "Hindi", bn: "Bengali", id: "Indonesian", vi: "Vietnamese", th: "Thai", tl: "Filipino (Tagalog)", "zh-CN": "Simplified Chinese",
  "zh-TW": "Traditional Chinese", ja: "Japanese", ko: "Korean",
};
/** URL prefix for a language: "es" -> "es", "zh-CN" -> "zh-cn". */
export const langPrefix = (lang: string) => lang.toLowerCase();
export const langFromPrefix = (p: string) => SITE_LANGS.find((l) => l.toLowerCase() === p.toLowerCase()) ?? null;

export interface SeoLink { label: string; href: string }
export interface SeoSection { h: string; p: string; links?: SeoLink[] }
export interface SeoFaq { q: string; a: string }
export interface SeoPage {
  key: string;
  path: string;            // English address
  translate: boolean;      // offered in other languages
  title: string;           // <title>, under ~65 characters
  description: string;     // meta description, under ~160 characters
  h1: string;
  intro: string;
  sections: SeoSection[];
  faq: SeoFaq[];
  cta: SeoLink;
  related: string[];       // keys of other pages to link at the bottom
  /** A comparison table shown after the intro (English-only pages). */
  table?: { head: string[]; rows: string[][] };
  image?: string;          // og image file in /public
  /** A YouTube video shown near the top of the page, with VideoObject markup for search. */
  video?: SeoVideo;
}
export interface SeoVideo { youtubeId: string; title: string; description: string; uploadDate: string; duration: string; vertical?: boolean }

/** The side-by-side review video (same game on Chess.com and ChessScout.net), on YouTube. */
const REVIEW_COMPARE_VIDEO: SeoVideo = {
  youtubeId: "Knvca7QGyPo",
  title: "Same chess game, two reviews: Chess.com vs ChessScout.net",
  description: "One real game reviewed on Chess.com and on ChessScout.net side by side: the summary, move-by-move grades, the moments that decided the game, and the full Pro Report.",
  uploadDate: "2026-12-22",
  duration: "PT1M2S",
  vertical: true,
};

const SIGNUP = "/setup?signup=1";

// A new key here must also be added to SEO_KEYS in cloudflare/worker.ts, or crawlers get the home page.
export const SEO_PAGES: SeoPage[] = [
  {
    key: "home", path: "/", translate: true, image: "og-default.jpg",
    title: "ChessScout.net — Play Chess Online. Get Better.",
    description: "Play chess live or daily against real people and bots, join tournaments, and get every game reviewed, including your Chess.com and Lichess games. Free.",
    h1: "Play chess online. Get better with every game.",
    intro: "ChessScout.net is a free place to play chess and improve. Play live and daily games against real people, practice against bots rated 400 to 3000, join tournaments and solve unlimited puzzles. Your games, including the ones you play on Chess.com and Lichess, get reviewed so you can see what to fix.",
    sections: [
      { h: "Play live, daily or against bots", p: "Start a live game against a real opponent, play daily games where you have time to think between moves, or challenge a friend with a link. Ten practice bots, from 400 to 3000, give live feedback on your moves.", links: [{ label: "Play chess online", href: "@play-chess-online" }, { label: "Chess tournaments", href: "@chess-tournaments" }] },
      { h: "Get your games reviewed", p: "Every game you play here can be reviewed with Stockfish for free. Link your Chess.com or Lichess account and those games come in too, so all your chess is in one place.", links: [{ label: "Analyze your chess games", href: "@chess-game-analysis" }] },
      { h: "Scout your next opponent", p: "Type any Chess.com or Lichess username to see their record, the openings they play as White and Black, and your head-to-head results before you sit down to play.", links: [{ label: "Scout a chess opponent", href: "@scout-chess-opponent" }, { label: "What top players play", href: "/players" }] },
      { h: "Chess for kids and complete beginners", p: "Chess for Kids teaches children one piece at a time through nine colorful worlds, and the Beginner Path takes adults from the rules to their first real games. ChessScout.net is Teacher Approved on Google Play.", links: [{ label: "Chess for kids", href: "@chess-for-kids" }, { label: "Learn chess", href: "@learn-chess" }] },
      { h: "Train with puzzles, openings and traps", p: "Solve unlimited puzzles, drill your openings with the Opening Trainer, and practice classic opening traps from both sides of the board.", links: [{ label: "Chess puzzles", href: "@chess-puzzles" }, { label: "Chess openings", href: "/chess-openings" }, { label: "Chess traps", href: "/chess-traps" }] },
      { h: "In your language, on any device", p: "ChessScout.net works in any web browser and as an Android app on Google Play, in 28 languages." },
    ],
    faq: [
      { q: "Is ChessScout.net free?", a: "Yes. Playing live and daily games, tournaments, practice bots, unlimited puzzles, game review with Stockfish, opponent scouting, Chess for Kids and the Beginner Path are all free. Pro costs $5 a month and adds the AI coach, AI scouting reports, personalized courses and Scan Position." },
      { q: "Does it work with Chess.com and Lichess?", a: "Yes. Link your Chess.com or Lichess username and your games from there are imported and reviewed alongside the games you play on ChessScout.net." },
      { q: "Is there an app?", a: "Yes. ChessScout.net is on Google Play for Android, and it works in any browser on iPhone, iPad and computers." },
    ],
    cta: { label: "Start playing free", href: SIGNUP },
    related: ["play-chess-online", "chess-for-kids", "chess-game-analysis", "chess-puzzles"],
  },
  {
    key: "play-chess-online", path: "/play-chess-online", translate: true, image: "og-challenge-v2.jpg",
    title: "Play Chess Online Free — Live, Daily & vs Bots | ChessScout.net",
    description: "Play chess online for free: live games against real people, daily games, tournaments, challenges with friends and practice bots from 400 to 3000.",
    h1: "Play chess online, free",
    intro: "Play a live game against a real opponent, a daily game you can move in whenever you have a minute, or a practice bot at exactly your level. Everything on this page is free, with no card needed.",
    sections: [
      { h: "Live games against real people", p: "Pick a time control and get paired with another player. Play ranked games to build your rating or casual games just for fun." },
      { h: "Daily games", p: "Daily games give you time to think between moves, so you can play on your phone around school, work or family. You get a notification when it's your move." },
      { h: "Challenge a friend", p: "Create a challenge and send the link to anyone. They can open it on any phone or computer and play you straight away." },
      { h: "Practice bots from 400 to 3000", p: "Ten bots, from a gentle 400 to a 3000 that plays like a top engine. Each move you make gets live feedback, so you learn while you play." },
      { h: "Tournaments", p: "Join arena and knockout tournaments, or create your own for your club, class or friends and share the link.", links: [{ label: "Chess tournaments", href: "@chess-tournaments" }] },
      { h: "Review every game", p: "After the game, open the review to see your best moves, your mistakes and what you should have played instead.", links: [{ label: "Game analysis", href: "@chess-game-analysis" }] },
    ],
    faq: [
      { q: "Is it really free to play chess here?", a: "Yes. Live games, daily games, challenges, tournaments and practice bots are all free." },
      { q: "Can I play on my phone?", a: "Yes. Play in any mobile browser, or install the Android app from Google Play." },
      { q: "Can I play against a friend?", a: "Yes. Create a challenge, send the link, and the game starts when your friend opens it." },
    ],
    cta: { label: "Play now, free", href: SIGNUP },
    related: ["chess-tournaments", "chess-puzzles", "chess-game-analysis", "learn-chess"],
  },
  {
    key: "chess-for-kids", path: "/chess-for-kids", translate: true, image: "og-default.jpg",
    title: "Chess for Kids — Fun, Free Lessons & Games | ChessScout.net",
    description: "Chess for Kids teaches children chess one piece at a time through nine colorful worlds with friendly characters. Free, and Teacher Approved on Google Play.",
    h1: "Chess for kids, one piece at a time",
    intro: "Chess for Kids turns learning chess into a journey through nine colorful worlds. Each world teaches one idea, with a friendly character as a guide, short levels and plenty of stars to collect. It's free, and ChessScout.net is Teacher Approved on Google Play.",
    sections: [
      { h: "Nine worlds to explore", p: "Pawn Village, Knight Forest, Bishop Hills, Rook Castle, Queen Palace and King Garden teach how each piece moves. Capture Cove, Check Mountain and Checkmate Castle then teach how to win pieces, give check and finish the game." },
      { h: "Short levels, real progress", p: "Every level is a small puzzle on a real board. Children learn by moving the pieces themselves, not by reading rules." },
      { h: "From first moves to first games", p: "Once the worlds are done, kids can play practice bots starting at 400, solve puzzles, and play games against family and friends with a challenge link.", links: [{ label: "Play chess online", href: "@play-chess-online" }, { label: "Chess puzzles", href: "@chess-puzzles" }] },
      { h: "For parents and teachers", p: "It works in any browser and as an Android app on Google Play, in 28 languages. Teachers and clubs can run their own tournaments for a class or group.", links: [{ label: "Chess tournaments", href: "@chess-tournaments" }] },
    ],
    faq: [
      { q: "What age is Chess for Kids for?", a: "It's designed for young beginners who are just learning how the pieces move. Older children who know the rules can go straight to puzzles, bots and games." },
      { q: "Is Chess for Kids free?", a: "Yes. Chess for Kids is free, and children can start playing without an account." },
      { q: "Is ChessScout.net Teacher Approved?", a: "Yes, ChessScout.net is Teacher Approved on Google Play." },
    ],
    cta: { label: "Start Chess for Kids free", href: "/kids" },
    related: ["learn-chess", "chess-puzzles", "play-chess-online", "chess-tournaments"],
  },
  {
    key: "learn-chess", path: "/learn-chess", translate: true, image: "og-learn.jpg",
    title: "Learn Chess Free — From the Rules to Your First Win | ChessScout.net",
    description: "Learn chess from scratch with the free Beginner Path: interactive lessons, then practice bots from 400, puzzles, opening traps and real games.",
    h1: "Learn chess from scratch, free",
    intro: "The Beginner Path takes you from how the pieces move to playing real games with confidence. Every lesson is interactive: you learn each idea by playing it on the board.",
    sections: [
      { h: "The Beginner Path", p: "Short units cover how the pieces move, checkmate, simple tactics and how to start a game well. Each lesson ends with exercises on a real board." },
      { h: "Practice against a bot at your level", p: "Start against the 400 bot and move up as you win. Every move gets live feedback, so you see your mistakes the moment you make them.", links: [{ label: "Play chess online", href: "@play-chess-online" }] },
      { h: "Puzzles for every level", p: "Puzzles train the patterns that win games: forks, pins, skewers and checkmates. You can solve as many as you like.", links: [{ label: "Chess puzzles", href: "@chess-puzzles" }] },
      { h: "Don't fall for the classic traps", p: "Learn the opening traps beginners fall into most, and practice both setting them and avoiding them.", links: [{ label: "Chess opening traps", href: "/chess-traps" }] },
      { h: "Teaching a child?", p: "Chess for Kids teaches the same ideas through nine colorful worlds made for young beginners.", links: [{ label: "Chess for kids", href: "@chess-for-kids" }] },
    ],
    faq: [
      { q: "Can I learn chess as a complete beginner?", a: "Yes. The Beginner Path starts with how each piece moves and assumes no experience." },
      { q: "Is the Beginner Path free?", a: "Yes. The Beginner Path is free and you can start it without an account. Practice bots and puzzles are free too." },
      { q: "How do I practice what I learn?", a: "Play the practice bots starting at 400, solve puzzles, and when you're ready, play real people in live or daily games." },
    ],
    cta: { label: "Start learning free", href: "/beginner" },
    related: ["chess-for-kids", "chess-puzzles", "play-chess-online", "chess-game-analysis"],
  },
  {
    key: "chess-puzzles", path: "/chess-puzzles", translate: true, image: "og-puzzle-v2.jpg",
    title: "Free Chess Puzzles — Unlimited, Every Level | ChessScout.net",
    description: "Solve unlimited free chess puzzles: mates in 1, 2 and 3, forks, pins, skewers and endgames. Track your puzzle rating as you improve.",
    h1: "Unlimited chess puzzles, free",
    intro: "Puzzles are the fastest way to get better at spotting tactics in your own games. Solve as many as you like, pick the themes you want to work on, and watch your puzzle rating climb.",
    sections: [
      { h: "Pick a theme", p: "Work on mate in 1, mate in 2, mate in 3, forks, pins, skewers or endgames, or mix them all together." },
      { h: "A puzzle rating that follows you", p: "Every puzzle you solve updates your puzzle rating, so you always get puzzles that are hard enough to teach you something." },
      { h: "Understand the answer", p: "When a puzzle beats you, step through the solution move by move. Pro members also get a plain-language explanation of why it works." },
      { h: "Then use it in a game", p: "Tactics stick when you use them. Play a practice bot or a real opponent and look for the patterns you've just trained.", links: [{ label: "Play chess online", href: "@play-chess-online" }] },
    ],
    faq: [
      { q: "Are the puzzles really unlimited?", a: "Yes. Puzzles are unlimited on the free plan." },
      { q: "What level are the puzzles?", a: "From beginner to advanced. Your puzzle rating decides how hard the next one is." },
      { q: "Can kids use the puzzles?", a: "Yes. Young beginners can also start with Chess for Kids, which teaches the ideas puzzles are built on." },
    ],
    cta: { label: "Solve puzzles free", href: SIGNUP },
    related: ["learn-chess", "play-chess-online", "chess-for-kids", "chess-game-analysis"],
  },
  {
    key: "chess-tournaments", path: "/chess-tournaments", translate: true, image: "og-tournaments.jpg",
    title: "Free Online Chess Tournaments — Join or Host | ChessScout.net",
    description: "Join free online chess tournaments or create your own for a club, school or group of friends. Arena and knockout formats, live or daily.",
    h1: "Online chess tournaments: join one or run your own",
    intro: "Play in arena and knockout tournaments, live or daily, ranked or casual. Running a club, a class or a group chat? Create a tournament in a minute and share the link.",
    sections: [
      { h: "Arena and knockout formats", p: "Arena tournaments let you play as many games as you can in the time, scoring points for each result. Knockout tournaments pair players in a bracket until one is left." },
      { h: "Live or daily", p: "Live tournaments are played in one sitting. Daily tournaments run over days, so players in different time zones and busy schedules can take part." },
      { h: "Host your own", p: "Creating a tournament is free. Pick the format and time control, then share the link with your club, class or friends." },
      { h: "Review your tournament games", p: "Every tournament game can be reviewed afterwards, so each event teaches you something.", links: [{ label: "Game analysis", href: "@chess-game-analysis" }] },
    ],
    faq: [
      { q: "Are the tournaments free?", a: "Yes. Joining and creating tournaments is free. Some special tournaments are for Pro members." },
      { q: "Can a school or club run a private tournament?", a: "Yes. Create a tournament and share the link only with your group." },
      { q: "Can I play tournament games on my phone?", a: "Yes, in any mobile browser or the Android app." },
    ],
    cta: { label: "See tournaments", href: "/tournaments" },
    related: ["play-chess-online", "chess-for-kids", "chess-game-analysis", "scout-chess-opponent"],
  },
  {
    key: "chess-game-analysis", path: "/chess-game-analysis", translate: true, image: "og-default.jpg",
    title: "Free Chess Game Analysis for Chess.com & Lichess | ChessScout.net",
    description: "Import your Chess.com and Lichess games and review them with Stockfish for free. See your mistakes, the better moves, and the weaknesses you keep repeating.",
    h1: "Analyze your chess games, including Chess.com and Lichess",
    intro: "Link your Chess.com or Lichess username and your games come in automatically. Review any game with Stockfish for free, and see the weaknesses that show up in your reviewed games.",
    sections: [
      { h: "Your games from anywhere", p: "Games you play on ChessScout.net, Chess.com and Lichess sit side by side, so you can review all of your chess in one place. Importing is free and unlimited." },
      { h: "Stockfish review, free", p: "Step through any game and see where you went wrong, how much each mistake cost, and the move you should have played." },
      { h: "Weaknesses from your games", p: "As you review games, ChessScout.net shows the kinds of mistakes you make most, such as missed tactics, opening trouble or endgame slips." },
      { h: "Go deeper with Pro", p: "Pro ($5 a month) adds an AI coach that explains each game in plain language, finds the patterns across all your games, and builds personalized courses from your own mistakes. Scan Position turns a photo of a board into a position you can analyze." },
    ],
    faq: [
      { q: "Can I analyze my Chess.com games for free?", a: "Yes. Importing your Chess.com games and reviewing them with Stockfish is free and unlimited." },
      { q: "Does it work with Lichess?", a: "Yes. Link your Lichess username the same way." },
      { q: "How is this different from Chess.com game review?", a: "Chess.com reviews one game at a time. ChessScout.net also looks across your games to show the mistakes you keep repeating." },
    ],
    cta: { label: "Analyze my games free", href: SIGNUP },
    related: ["scout-chess-opponent", "play-chess-online", "chess-puzzles", "learn-chess"],
  },
  {
    key: "scout-chess-opponent", path: "/scout-chess-opponent", translate: true, image: "og-players.jpg",
    title: "Scout Any Chess Opponent — Chess.com & Lichess | ChessScout.net",
    description: "Look up any Chess.com or Lichess player: their record, the openings they play as White and Black, and your head-to-head results. Free and unlimited.",
    h1: "Scout your opponent before you play",
    intro: "Type any Chess.com or Lichess username to see how they play: their results, their favorite openings with each color, and your games against them. Scouting is free and unlimited.",
    sections: [
      { h: "Their openings, with both colors", p: "See what they open with as White and how they answer 1.e4 and 1.d4 as Black, with their results in each line, so you can prepare something they don't like." },
      { h: "Record and form", p: "Their recent results and ratings in each time control show you who you're up against." },
      { h: "Head-to-head", p: "If you've played them before, your previous games are listed so you can see what worked." },
      { h: "AI scouting reports with Pro", p: "Pro adds a written report on your opponent's weaknesses and a plan to prepare against them." },
      { h: "See what the top players play", p: "Browse the repertoires of top Chess.com players and streamers, built from their real games.", links: [{ label: "Top players' openings", href: "/players" }] },
    ],
    faq: [
      { q: "Is opponent scouting free?", a: "Yes. Opponent stats, openings and head-to-head are free and unlimited." },
      { q: "Which sites can I scout players from?", a: "Chess.com and Lichess." },
      { q: "Do I need the player's permission?", a: "No. Scouting uses games that are already public on Chess.com and Lichess." },
    ],
    cta: { label: "Scout a player free", href: SIGNUP },
    related: ["chess-game-analysis", "chess-tournaments", "play-chess-online", "chess-puzzles"],
  },
  // ── Guides for the questions players actually ask (Nov 2026) ──
  {
    key: "review-chess-com-games-free", path: "/review-chess-com-games-free", translate: true, image: "og-default.jpg",
    title: "How to Review Your Chess.com Games for Free | ChessScout.net",
    description: "Chess.com's free plan includes one full Game Review a day. Here's how to review every Chess.com game you play with Stockfish, free, in about two minutes.",
    h1: "How to review your Chess.com games for free",
    intro: "Chess.com's free plan gives you one full Game Review a day. If you play more than one game, you can still review every one of them with Stockfish for free: link your Chess.com username to ChessScout.net and your games come in and get reviewed automatically.",
    sections: [
      { h: "Step 1: Make a free account", p: "Sign up with Google or email. No card, no trial that turns into a bill." },
      { h: "Step 2: Add your Chess.com username", p: "Type your Chess.com username. Your recent games are imported straight away, and every new game you play on Chess.com comes in on its own after that. Nothing on your Chess.com account changes; only your public games are read." },
      { h: "Step 3: Open any game", p: "Every move is graded (best, good, inaccuracy, mistake, blunder), with your accuracy, the move that decided the game, and the better move wherever you went wrong. Step through it move by move, or jump straight to the turning points.", links: [{ label: "Free chess game analysis", href: "@chess-game-analysis" }] },
      { h: "Step 4: Turn your mistakes into practice", p: "Each day, three puzzles are made from positions in your own games where there was a better move. Two minutes a day on your own mistakes does more than an hour of random puzzles.", links: [{ label: "Puzzles from your own games", href: "@chess-puzzles-from-your-games" }] },
      { h: "Review the moment a game ends", p: "On a computer, the free ChessScout Chrome extension adds a Review in ChessScout button to Chess.com as soon as your game finishes.", links: [{ label: "The Chrome extension", href: "@chess-com-review-extension" }] },
    ],
    faq: [
      { q: "How many free Game Reviews does Chess.com give?", a: "Chess.com's free plan includes one full Game Review per day. Unlimited reviews are part of its paid memberships." },
      { q: "Is reviewing Chess.com games on ChessScout.net really free?", a: "Yes. Importing your Chess.com games and reviewing them with Stockfish is free, with no daily review limit for your games." },
      { q: "Do I need to give my Chess.com password?", a: "No. Only your username. ChessScout.net reads your public games, the same games anyone can see on your Chess.com profile." },
      { q: "What does Pro add?", a: "Pro ($5 a month) adds a coach that explains each move and each game in plain English, the patterns across all your games, and courses built from your own mistakes. New members can try it free for 3 days." },
    ],
    cta: { label: "Review my Chess.com games free", href: SIGNUP },
    related: ["chess-game-analysis", "chess-com-review-extension", "find-chess-weaknesses", "best-free-chess-game-review"],
  },
  {
    key: "analyze-lichess-games", path: "/analyze-lichess-games", translate: true, image: "og-default.jpg",
    title: "How to Analyze Your Lichess Games (and Learn From Them) | ChessScout.net",
    description: "Lichess's computer analysis is free. Here's how to use it well, and how to see the mistakes you repeat across all your Lichess games, not just one.",
    h1: "How to analyze your Lichess games",
    intro: "Lichess gives every player free computer analysis, and it's excellent for one game at a time. The harder question is what you keep getting wrong across dozens of games. Here's how to do both.",
    sections: [
      { h: "On Lichess: one game at a time", p: "Open a finished game, choose Request a computer analysis, and Lichess marks your inaccuracies, mistakes and blunders. Learn from your mistakes then walks you through them so you can find the better move yourself. It's free and worth doing after any game that mattered." },
      { h: "On ChessScout.net: all your games together", p: "Link your Lichess username and your games come in and get reviewed automatically. Instead of one game, you see your patterns: which kinds of mistakes keep costing you points, in which phase of the game, and how that changes over time.", links: [{ label: "Find your chess weaknesses", href: "@find-chess-weaknesses" }] },
      { h: "Practice the exact positions you got wrong", p: "Every day, three positions from your own games where the better move was there to find. You'll recognise them, which is exactly why they stick.", links: [{ label: "Puzzles from your own games", href: "@chess-puzzles-from-your-games" }] },
      { h: "Play Lichess games right here", p: "Connect your Lichess account and you can play rated or casual Lichess games on ChessScout.net. They count on your Lichess rating and get reviewed here when they finish.", links: [{ label: "Play chess online", href: "@play-chess-online" }] },
    ],
    faq: [
      { q: "Is Lichess analysis free?", a: "Yes. Lichess's computer analysis and Learn from your mistakes are free for everyone." },
      { q: "Why use ChessScout.net as well?", a: "Lichess reviews a game; ChessScout.net looks across all your games to show the mistakes you keep repeating, and turns them into daily practice." },
      { q: "Do I need my Lichess password?", a: "Not to import your games: your username is enough. Playing Lichess games here uses Lichess's own sign-in, and ChessScout.net never sees your password." },
    ],
    cta: { label: "Analyze my Lichess games free", href: SIGNUP },
    related: ["chess-game-analysis", "find-chess-weaknesses", "play-chess-online", "best-free-chess-game-review"],
  },
  {
    key: "best-free-chess-game-review", path: "/best-free-chess-game-review", translate: true, image: "og-default.jpg", video: REVIEW_COMPARE_VIDEO,
    title: "The Best Free Chess Game Review Tools, Compared | ChessScout.net",
    description: "Chess.com, Lichess, Aimchess and ChessScout.net: what each one reviews for free, what costs money, and which to use for what. An honest comparison.",
    h1: "The best free chess game review tools",
    intro: "Every chess player should review their games. The good news is that you can do it well without paying. Here's what the main tools give you for free, what they charge for, and which is best for what. We make ChessScout.net, so we've tried to be fair to the others.",
    sections: [
      { h: "Lichess: the best free single-game analysis", p: "Lichess's computer analysis is free and unlimited in spirit, with no paid tier at all, and Learn from your mistakes turns your errors into quick exercises. If you play on Lichess, use it after every game that mattered. What it doesn't do is connect the dots across many games." },
      { h: "Chess.com Game Review: the most polished, one a day free", p: "Chess.com's Game Review is polished and easy to read, with move grades and explanations. Its free plan includes one full review a day; unlimited reviews come with a paid membership." },
      { h: "Aimchess: weakness reports from your games", p: "Aimchess connects to your Chess.com and Lichess games and builds reports and training around your weak areas. It has a limited free plan, and most of its depth is in the paid Premium plan.", links: [{ label: "ChessScout.net vs Aimchess", href: "/vs/aimchess" }] },
      { h: "ChessScout.net: every game reviewed, and the patterns across them", p: "Link your Chess.com or Lichess username and every game is reviewed with Stockfish for free, including the ones you play after you sign up. On top of single games, you see the mistakes you repeat and get three puzzles a day from your own positions. Pro ($5 a month) adds a coach that explains each move in plain English.", links: [{ label: "Review Chess.com games free", href: "@review-chess-com-games-free" }] },
      { h: "Which should you use?", p: "Play on Lichess and want one game checked? Lichess. Want the most polished single review on Chess.com and only play a game a day? Chess.com's free review. Want every game reviewed automatically and to see what you keep getting wrong? That's what ChessScout.net is built for. Many players use two of these together." },
    ],
    faq: [
      { q: "What's the best completely free option?", a: "For a single game, Lichess's analysis. For reviewing all your games automatically and seeing your patterns, ChessScout.net's free plan." },
      { q: "Is Stockfish analysis the same everywhere?", a: "The engine is very similar; what differs is how the results are explained and whether you see one game or your patterns across many." },
      { q: "Do these tools work with each other?", a: "ChessScout.net imports from both Chess.com and Lichess, so you can keep playing where you play now." },
    ],
    cta: { label: "Review my games free", href: SIGNUP },
    related: ["review-chess-com-games-free", "analyze-lichess-games", "chess-game-analysis", "find-chess-weaknesses"],
  },
  {
    key: "where-to-get-chess-games-reviewed", path: "/where-to-get-chess-games-reviewed", translate: true, image: "og-default.jpg", video: REVIEW_COMPARE_VIDEO,
    title: "Where to Get Your Chess Games Reviewed (Video) | ChessScout.net",
    description: "Watch one game reviewed on Chess.com and ChessScout.net side by side, and see why reviewing your own games is the fastest way to get better at chess.",
    h1: "Where to get your chess games reviewed, and how it makes you better",
    intro: "The fastest way to get better at chess is to look back at your own games: find the moves that cost you, understand why, and stop repeating them. In the video, the same game is reviewed on Chess.com and on ChessScout.net side by side, so you can see what each review shows you.",
    sections: [
      { h: "Watch: the same game, reviewed on both", p: "A real 10-minute game, won with White. Both reviews flag the same turning points: a queen move that wasted time, a rook left hanging, a queen given away, and a check that threw away a winning position. ChessScout.net also names the move that was missed (f3+, which wins the queen), says what each mistake cost, and ends with a full report: where the game was decided, the mistakes you repeat, and every turning point." },
      { h: "Why reviewing your games is the fastest way to improve", p: "Puzzles and openings help, but your own games show what actually loses you points. Most players lose the same way again and again: a piece left undefended, a check not looked at, a winning move missed. A review makes those moments visible so you can fix them.", links: [{ label: "How to stop blundering", href: "@how-to-stop-blundering" }] },
      { h: "What a good game review shows you", p: "Every move graded, the better move where you went wrong, why it was better, and what your mistake cost. The best reviews also connect your games together, so you see the habits behind your mistakes rather than one game at a time.", links: [{ label: "Find your chess weaknesses", href: "@find-chess-weaknesses" }] },
      { h: "Where you can get your chess games reviewed", p: "Chess.com's Game Review is polished, with one full review a day on its free plan. Lichess gives free computer analysis of your Lichess games. ChessScout.net connects to both: link your Chess.com or Lichess username and every game is reviewed with Stockfish for free, and Pro ($5 a month) adds a coach that explains every move in plain English plus the full Pro Report.", links: [{ label: "The best free review tools, compared", href: "@best-free-chess-game-review" }] },
      { h: "How to get your games reviewed on ChessScout.net", p: "Sign up free, enter your Chess.com or Lichess username, and your recent games import and get reviewed automatically. New games are picked up as you play them. Open any game and tap Start review to step through it move by move.", links: [{ label: "Review Chess.com games free", href: "@review-chess-com-games-free" }, { label: "Analyze Lichess games", href: "@analyze-lichess-games" }] },
      { h: "Turn your reviews into a plan to get better", p: "After a few reviews, the patterns show: the openings that go wrong, the tactics you miss, the phase of the game where you lose points. Practice those with puzzles taken from your own positions, and review again after every session.", links: [{ label: "Your chess improvement plan", href: "@chess-improvement-plan" }, { label: "Puzzles from your own games", href: "@chess-puzzles-from-your-games" }] },
    ],
    faq: [
      { q: "Where can I get my chess games reviewed for free?", a: "Lichess analyzes Lichess games for free, Chess.com gives one full Game Review a day on its free plan, and ChessScout.net reviews every Chess.com and Lichess game you link with Stockfish for free." },
      { q: "What is the best way to get better at chess?", a: "Play regularly, review every game you lose or that felt close, and practice the mistakes you keep making. Reviewing your own games shows you exactly what to work on." },
      { q: "Do I have to stop playing on Chess.com or Lichess?", a: "No. ChessScout.net imports your games from Chess.com and Lichess, so you keep playing where you play now and get every game reviewed." },
      { q: "What does ChessScout.net Pro add?", a: "A coach that explains every move in plain English, and the full Pro Report for each game: where it was decided, your mistake patterns and every turning point. Pro is $5 a month, with a 3-day free trial." },
    ],
    cta: { label: "Review my games free", href: SIGNUP },
    related: ["best-free-chess-game-review", "review-chess-com-games-free", "how-to-stop-blundering", "chess-improvement-plan"],
  },
  {
    key: "how-to-stop-blundering", path: "/how-to-stop-blundering", translate: true, image: "og-puzzle-v2.jpg",
    title: "How to Stop Blundering in Chess: 6 Habits That Work | ChessScout.net",
    description: "Most blunders come from a few habits: not checking your opponent's reply, leaving pieces undefended, moving too fast. Here's how to fix them, and find yours.",
    h1: "How to stop blundering in chess",
    intro: "Almost every player blunders for the same few reasons, and most of them are habits rather than a lack of talent. Fix the habits and your rating follows. Here are the ones that matter most, and how to find out which ones are yours.",
    sections: [
      { h: "1. Check every check, capture and threat", p: "Before you move, look at what your opponent can do next: every check, every capture, every attack on something of yours. It takes a few seconds and catches most one-move blunders." },
      { h: "2. Ask whether each piece is defended", p: "Hanging pieces are the most common blunder at every level below master. When you move a piece, ask: is it defended where it lands, and did moving it leave something else undefended?" },
      { h: "3. Slow down on the moves that matter", p: "Blunders cluster in sharp positions and in time trouble. If the position just changed (a capture, a check, a new threat), that is the move to spend your time on, not the quiet ones." },
      { h: "4. Look for your opponent's best reply, not their likely one", p: "Hope chess (playing a move and hoping they don't see the answer) is how good positions get thrown away. Assume they'll find the strongest reply." },
      { h: "5. Know the patterns that catch you", p: "Forks, pins, skewers and back-rank mates catch the same players again and again. Drilling the few patterns that catch you is worth far more than random puzzles.", links: [{ label: "Chess tactics", href: "/chess-tactics" }] },
      { h: "6. Find your own blunder patterns", p: "Everyone blunders differently. Review your games and you'll find your own repeats: maybe it's pieces left hanging, maybe it's missing back-rank threats, maybe it's the endgame. ChessScout.net reviews every game you play on Chess.com and Lichess and shows which mistakes you make most, then gives you three puzzles a day from those exact positions.", links: [{ label: "Find your chess weaknesses", href: "@find-chess-weaknesses" }, { label: "Puzzles from your own games", href: "@chess-puzzles-from-your-games" }] },
    ],
    faq: [
      { q: "Why do I keep blundering even though I know better?", a: "Usually it's speed and habit: moving before checking the opponent's checks and captures. A short checklist before every move fixes most of it." },
      { q: "Do puzzles help you stop blundering?", a: "Yes, especially puzzles from your own games, because they train the exact patterns that catch you." },
      { q: "How can I find my own blunders?", a: "Review your games. ChessScout.net does it automatically for your Chess.com and Lichess games and groups your mistakes by type." },
    ],
    cta: { label: "Find my blunder patterns free", href: SIGNUP },
    related: ["find-chess-weaknesses", "chess-puzzles-from-your-games", "chess-puzzles", "review-chess-com-games-free"],
  },
  {
    key: "find-chess-weaknesses", path: "/find-chess-weaknesses", translate: true, image: "og-default.jpg",
    title: "How to Find Your Chess Weaknesses From Your Own Games | ChessScout.net",
    description: "Your weaknesses are in your games, not in a quiz. Here's how to find the mistakes you repeat across your Chess.com and Lichess games, and what to train first.",
    h1: "How to find your chess weaknesses",
    intro: "Reviewing one game tells you what went wrong in that game. Your real weaknesses are the mistakes you make again and again, and you only see those by looking across many games. Here's how.",
    sections: [
      { h: "Look at many games, not one", p: "One loss can be bad luck. Ten losses that turn on the same kind of mistake is a weakness. Review at least the last 20 to 30 games you played at your usual time control." },
      { h: "Sort your mistakes by type", p: "Group them: pieces left undefended, tactics you walked into (forks, pins, skewers), tactics you missed, opening trouble, king safety, endgames. One or two groups usually hold most of your lost points." },
      { h: "Check which phase costs you", p: "Do you come out of the opening worse? Lose won positions in the endgame? Collapse in sharp middlegames? Where your mistakes happen tells you what to study." },
      { h: "Train the exact positions", p: "The fastest fix is to practice the positions where you went wrong, until you see the better move at a glance.", links: [{ label: "Puzzles from your own games", href: "@chess-puzzles-from-your-games" }] },
      { h: "Let ChessScout.net do the counting", p: "Link your Chess.com or Lichess username and every game is reviewed. Your Analysis page shows the mistakes you make most and how your accuracy changes by phase and over time. Pro adds a written report on each game: what you did well, what to work on, and your key mistakes.", links: [{ label: "Free chess game analysis", href: "@chess-game-analysis" }] },
    ],
    faq: [
      { q: "How many games do I need?", a: "Twenty or more at your usual time control gives a clear picture; more is better." },
      { q: "Is this free?", a: "Yes. Importing and reviewing your games and seeing your mistake patterns is free. Pro ($5 a month) adds the written coach reports." },
      { q: "What should I train first?", a: "Whatever costs you the most points. For most players below 1500 that's pieces left undefended and simple tactics they walk into." },
    ],
    cta: { label: "Find my weaknesses free", href: SIGNUP },
    related: ["how-to-stop-blundering", "chess-puzzles-from-your-games", "chess-game-analysis", "analyze-lichess-games"],
  },
  {
    key: "chess-com-review-extension", path: "/chess-com-review-extension", translate: true, image: "og-default.jpg",
    title: "Review Chess.com Games in One Click — Free Chrome Extension | ChessScout.net",
    description: "The free ChessScout Chrome extension adds a Review in ChessScout button to Chess.com the moment your game ends. Free Stockfish review, no daily limit.",
    h1: "Review every Chess.com game in one click",
    intro: "The free ChessScout.net extension for Chrome adds a Review in ChessScout button to Chess.com as soon as your game finishes. One click and the game is reviewed with Stockfish, with no daily limit.",
    sections: [
      { h: "How it works", p: "Install the extension from the Chrome Web Store and play on Chess.com as usual. When a game ends, the Review in ChessScout button appears. Click it to open the review: every move graded, the move that decided the game, and the better moves." },
      { h: "Free, with no daily limit", p: "Chess.com's free plan includes one full Game Review a day. Reviews on ChessScout.net don't have that limit for your games." },
      { h: "Your games add up to a picture", p: "Every game you review builds your profile: the mistakes you repeat, which phase costs you, and three daily puzzles from your own positions.", links: [{ label: "Find your chess weaknesses", href: "@find-chess-weaknesses" }] },
      { h: "No extension? No problem", p: "On a phone, or in another browser, just link your Chess.com username: your games are imported and reviewed automatically.", links: [{ label: "Review Chess.com games free", href: "@review-chess-com-games-free" }] },
    ],
    faq: [
      { q: "Is the extension free?", a: "Yes, and the reviews it opens are free too." },
      { q: "Which browsers does it work in?", a: "Chrome, and browsers that install Chrome Web Store extensions." },
      { q: "Does it change anything on my Chess.com account?", a: "No. It only adds a button after your game ends." },
    ],
    cta: { label: "Get the Chrome extension", href: "https://chromewebstore.google.com/detail/hebbonhdppancbikdmclokijiofdfmfj" },
    related: ["review-chess-com-games-free", "chess-game-analysis", "best-free-chess-game-review", "find-chess-weaknesses"],
  },
  {
    key: "chess-puzzles-from-your-games", path: "/chess-puzzles-from-your-games", translate: true, image: "og-puzzle-v2.jpg",
    title: "Chess Puzzles From Your Own Games — 3 a Day, Free | ChessScout.net",
    description: "Three puzzles a day made from positions in your own Chess.com and Lichess games, where the better move was there to find. Two minutes, with a streak.",
    h1: "Chess puzzles from your own games",
    intro: "Random puzzles train random patterns. The positions you actually got wrong train the patterns that cost you games. Every day, ChessScout.net gives you three of them, taken from your own Chess.com and Lichess games.",
    sections: [
      { h: "Your positions, your mistakes", p: "When your games are reviewed, every position where you missed a better move becomes a puzzle. Today's 3 picks three you haven't solved yet, newest games first." },
      { h: "Two minutes a day, with a streak", p: "Three puzzles take about two minutes. Solve them every day to keep your streak going; a reminder at the time you usually play is optional." },
      { h: "You'll recognise them, and that's the point", p: "Because they come from your own games, you remember the moment. Seeing the better move in a position you once got wrong is what stops you getting it wrong again." },
      { h: "Plus unlimited regular puzzles", p: "Want more? Solve unlimited rated puzzles by theme: mate in 1, 2 or 3, forks, pins, endgames and more.", links: [{ label: "Chess puzzles", href: "@chess-puzzles" }] },
    ],
    faq: [
      { q: "Is it free?", a: "Yes. Today's 3 and your puzzle streak are free." },
      { q: "Where do the puzzles come from?", a: "From your own reviewed games on Chess.com, Lichess and ChessScout.net. Until you have enough of your own, rated puzzles at your level fill in." },
      { q: "Do I need to play on ChessScout.net?", a: "No. Link your Chess.com or Lichess username and keep playing where you play now." },
    ],
    cta: { label: "Get my 3 puzzles free", href: SIGNUP },
    related: ["how-to-stop-blundering", "find-chess-weaknesses", "chess-puzzles", "review-chess-com-games-free"],
  },
  // English-only pages (their own app pages already exist).
  {
    key: "learn-chess-step-by-step", path: "/learn-chess-step-by-step", translate: true, image: "og-learn.jpg",
    title: "Learn Chess Step by Step: a Free 10-Level Path | ChessScout.net",
    description: "A free chess learning path with 10 levels, Pawn to Emerald King. Each level: a tactic lesson, puzzles, an opening for White and Black, a trap, and a bot to beat.",
    h1: "Learn chess step by step, one level at a time",
    intro: "Most players improve in bursts and then stall, because nobody tells them what to learn next. ChessScout.net's Learn Path does: ten levels, from Pawn to Emerald King, each a short checklist you can finish in a few sittings. It's free.",
    sections: [
      { h: "What's in each level", p: "A short lesson on one tactic (forks, pins, skewers and so on), practice puzzles on that tactic, more puzzles at your level, an opening to play as White and one as Black, a classic trap to learn, and then a test: beat that level's practice bot. After the game you review your biggest moments from it, and you can review one of your own recent games too." },
      { h: "Ten levels, Pawn to Emerald King", p: "Level 1 is the Pawn, then Knight, Bishop, Rook, Queen and King, then Bronze, Silver, Gold and Emerald King. The bots run from about 400 at the start to about 3000 at the top, so the path grows with you from beginner to strong club player." },
      { h: "Why a path works", p: "Every level mixes the three things that make players better: tactics (where most games are decided), a small opening repertoire you actually understand, and playing a real game and looking back at it. Finishing a level earns a badge, so you can see how far you've come." },
      { h: "Built around your own games", p: "Link your Chess.com or Lichess username and the path uses your own games too: reviewing them, and turning your missed chances into puzzles (Today's 3).", links: [{ label: "Puzzles from your games", href: "@chess-puzzles-from-your-games" }] },
    ],
    faq: [
      { q: "Is the Learn Path free?", a: "Yes. Every level is on the free plan." },
      { q: "I'm a complete beginner. Is this for me?", a: "If you know how the pieces move, start at Level 1. If you don't yet, start with the Beginner Path or Chess for Kids, which teach the rules first." },
      { q: "Do I have to play on ChessScout.net?", a: "The level tests are games against practice bots here. Your other games can stay on Chess.com or Lichess; link your username and they're reviewed too." },
      { q: "How long does a level take?", a: "Most people finish a level in a few short sessions. There's no timer: do a step a day if that suits you." },
    ],
    cta: { label: "Start the Learn Path free", href: SIGNUP },
    related: ["learn-chess", "chess-puzzles", "chess-improvement-plan", "how-to-stop-blundering"],
  },
  {
    key: "chess-improvement-plan", path: "/chess-improvement-plan", translate: true, image: "og-default.jpg",
    title: "A Free Chess Improvement Plan From Your Own Games | ChessScout.net",
    description: "See your chess skills mapped from your own games, get a weekly report card, and three puzzles a day from your mistakes. Free with your Chess.com or Lichess games.",
    h1: "A chess improvement plan built from your own games",
    intro: "Generic advice (study endgames, learn openings) doesn't tell you what YOU should work on. ChessScout.net reads your own games and shows you which parts of your game are strong, which are holding you back, and something small to do about it each day.",
    sections: [
      { h: "Skill Map: where you're strong and where you're not", p: "From your reviewed games, the Skill Map scores your openings, tactics, endgames and more, and shows how they've changed since you started, so you can see whether what you're practising is working." },
      { h: "A weekly report card", p: "Each week: what you played, how accurately, what improved and what to try next. Short enough to read in a minute." },
      { h: "Today's 3: puzzles from your own mistakes", p: "Every day, three positions from your own games where you missed something. Solve them and the pattern starts to stick, and each one links back to the game it came from.", links: [{ label: "Puzzles from your games", href: "@chess-puzzles-from-your-games" }] },
      { h: "A path for what to learn next", p: "The Learn Path gives you a step-by-step plan alongside: ten levels of tactics, openings, traps and bot games.", links: [{ label: "Learn chess step by step", href: "@learn-chess-step-by-step" }] },
      { h: "Works with Chess.com and Lichess", p: "Link your username and your games are imported and reviewed with Stockfish, free, including the ones you play after you sign up. Keep playing wherever you play now." },
    ],
    faq: [
      { q: "Is this free?", a: "Yes: the Skill Map, the weekly report card, Today's 3 and the Learn Path are all on the free plan. Pro ($5 a month) adds an AI coach that explains every move in plain English." },
      { q: "How many games do I need?", a: "A few reviewed games are enough to start; the more games, the clearer your Skill Map gets." },
      { q: "Is it better than Lichess Insights?", a: "Different. Lichess Insights is excellent, free, and very flexible for charting your Lichess games. ChessScout.net works with Chess.com games too and turns what it finds into daily puzzles and a plan." },
    ],
    cta: { label: "Build my plan free", href: SIGNUP },
    related: ["find-chess-weaknesses", "chess-puzzles-from-your-games", "learn-chess-step-by-step", "best-free-chess-game-review"],
  },
  {
    key: "pricing", path: "/pricing", translate: false, image: "og-pricing.jpg",
    title: "Pricing — ChessScout.net",
    description: "ChessScout.net pricing: a free plan and a $5/month Pro plan. See exactly what's included in each.",
    h1: "Simple pricing",
    intro: "Free forever, or $5 a month for everything. Try Pro free for 3 days first. No credits to count, cancel anytime.",
    table: {
      head: ["", "Free", "Pro"],
      rows: [
        ["Live and daily games, tournaments", "✓", "✓"],
        ["Import games from Chess.com and Lichess", "Unlimited", "Unlimited"],
        ["Game review with Stockfish, every move graded", "✓", "✓"],
        ["Move explanations", "Rule-based", "AI coach on every move"],
        ["Full in-depth analysis and game summary", "—", "✓"],
        ["Puzzles", "Unlimited", "Unlimited, with AI explanations"],
        ["Opponent scouting", "Stats", "Stats and an AI scouting report"],
        ["Your weaknesses", "From your reviewed games", "Full AI analysis across your games"],
        ["Personalized courses from your mistakes", "—", "✓"],
        ["Scan Position from a photo", "—", "✓"],
        ["Practice bots and Opening Trainer", "Unlimited", "Unlimited"],
        ["Pro tournaments", "—", "Free entry, and host to earn $1 per new Pro signup"],
        ["Price", "$0, forever", "$5 a month, 3-day free trial"],
      ],
    },
    sections: [
      { h: "Free", p: "Unlimited game import and Stockfish review, unlimited opponent scouts (stats), unlimited puzzles, weaknesses from your reviewed games, unlimited practice bots and Opening Trainer, unlimited Local Play, live and daily games, creating tournaments, the Beginner Path and Chess for Kids." },
      { h: "Pro: $5 a month", p: "Everything in Free, plus the AI coach on every game you review, personalized courses from your mistakes, AI scouting reports, full AI weakness analysis across your games, Scan Position from a photo, AI puzzle explanations and natural-voice lessons, free entry to every Pro tournament, and hosting Pro tournaments that earn $1 per new Pro signup." },
    ],
    faq: [
      { q: "Can I cancel anytime?", a: "Yes, from your account settings, with no phone call and no retention flow." },
      { q: "Is there a free trial?", a: "Yes: 3 days of Pro free. A card is needed to start it; you're not charged for 3 days, then it's $5 a month unless you cancel. Cancelling during the trial ends Pro right away." },
    ],
    cta: { label: "Get started free", href: SIGNUP },
    related: ["chess-game-analysis", "play-chess-online", "scout-chess-opponent"],
  },
];

export const VS_PAGES: { path: string; title: string; description: string; competitor: string; intro: string; rows: { feature: string; us: string; them: string }[]; note: string }[] = [
  {
    path: "/vs/chess-com-game-review", competitor: "Chess.com Game Review", title: "ChessScout.net vs Chess.com Game Review — Honest Comparison",
    description: "Chess.com's free plan includes one full Game Review a day. How ChessScout.net compares on reviews, patterns across games, and price.",
    intro: "Chess.com's Game Review is polished, friendly and well explained, and its free plan includes one full review a day. Here's how ChessScout.net compares, honestly.",
    rows: [
      { feature: "Full game reviews on the free plan", us: "Every game you import or play", them: "1 per day" },
      { feature: "Reviews Chess.com games", us: "Yes (link your username)", them: "Yes" },
      { feature: "Reviews Lichess games", us: "Yes", them: "No" },
      { feature: "Mistakes you repeat across all your games", us: "Yes", them: "No" },
      { feature: "Daily puzzles from your own games", us: "Yes (Today's 3)", them: "No" },
      { feature: "Plain-English coach on every move", us: "Pro, $5/mo", them: "Paid memberships" },
      { feature: "Play millions of players", us: "Via Lichess, plus ChessScout games", them: "Yes, the biggest site" },
    ],
    note: "Chess.com is the biggest chess site in the world, and its Game Review is excellent: if you play one important game a day, its free review covers you. ChessScout.net doesn't replace Chess.com; most of our members keep playing there. It reviews every game you play there automatically, with no daily limit, and shows the mistakes you keep repeating across all of them.",
  },
  {
    path: "/vs/aimchess", competitor: "Aimchess", title: "ChessScout.net vs Aimchess — Honest Comparison",
    description: "How ChessScout.net compares to Aimchess on price, features, and opponent scouting.",
    intro: "Aimchess is a well-established chess analytics tool that diagnoses weaknesses across six dimensions (opening accuracy, time management, resourcefulness, endgame conversion, advantage capitalization, and blunder prevention) and builds training around them. Here's how it compares to ChessScout.net, honestly.",
    rows: [
      { feature: "Price", us: "$5/mo, cancel anytime", them: "~$8–14/mo (varies by billing)" },
      { feature: "Free tier", us: "Yes", them: "Limited free reports" },
      { feature: "Imports Chess.com & Lichess", us: "Yes", them: "Yes" },
      { feature: "Opponent scouting", us: "Yes", them: "Yes" },
      { feature: "Puzzles from your own games", us: "Yes", them: "Yes" },
      { feature: "Scan a board photo mid-game", us: "Yes", them: "No" },
      { feature: "Practice bots", us: "Yes", them: "No" },
    ],
    note: "Aimchess has been around longer and has a deep, well-regarded training system across more dimensions than ChessScout.net currently covers. Where ChessScout.net is different: it's priced lower, has a genuinely free tier (not just a limited trial report), and includes Scan Position and Practice Bots, which Aimchess doesn't offer. If you want the deepest, most established weakness-diagnosis system and don't mind paying more for it, Aimchess is a real option worth considering.",
  },
  {
    path: "/vs/improve-my-chess", competitor: "Improve My Chess", title: "ChessScout.net vs Improve My Chess — Honest Comparison",
    description: "How ChessScout.net compares to Improve My Chess on price, features, and opponent scouting.",
    intro: "Improve My Chess uses Stockfish plus an AI (Claude) to explain your blunders in plain English, and offers opponent scouting and personalized drills through a credit-based system — every feature spends from the same credit pool. Here's how it compares to ChessScout.net, honestly.",
    rows: [
      { feature: "Price", us: "$5/mo, cancel anytime", them: "£4.99/mo or £39/yr, credit-based" },
      { feature: "Free tier", us: "Unlimited puzzles + limits elsewhere", them: "\"Try the core experience\" tier" },
      { feature: "Plain-English blunder explanations", us: "Yes", them: "Yes" },
      { feature: "Opponent scouting", us: "Yes", them: "Yes" },
      { feature: "Personalized drills from your mistakes", us: "Yes", them: "Yes" },
      { feature: "Scan a board photo mid-game", us: "Yes", them: "No" },
      { feature: "Practice bots", us: "Yes", them: "No" },
      { feature: "Fixed monthly price (no credit tracking)", us: "Yes", them: "No" },
    ],
    note: "Improve My Chess is a genuinely similar product with a similar philosophy — using AI to explain mistakes in plain language rather than raw engine output. The biggest practical difference is pricing structure: ChessScout.net has one flat monthly price with generous free-tier limits, while Improve My Chess uses a shared credit pool where every analysis and scout draws down the same balance. If you'd rather pay a flat rate and not think about credits, that's where ChessScout.net differs most.",
  },
  {
    path: "/vs/free-chess-analysis", competitor: "Free Chess.com/Lichess Analysis", title: "ChessScout.net vs Free Chess.com Analysis — Honest Comparison",
    description: "How ChessScout.net compares to free game review on Chess.com and Lichess.",
    intro: "Chess.com's Game Review and Lichess's built-in analysis are both genuinely good, and free. So why pay for anything? Here's the honest answer.",
    rows: [
      { feature: "Reviews a single game", us: "Yes", them: "Yes" },
      { feature: "Finds patterns across ALL your games", us: "Yes", them: "No" },
      { feature: "Opponent scouting before you play", us: "Yes", them: "No" },
      { feature: "Puzzles built from your own blunders", us: "Yes", them: "No" },
      { feature: "Scan a board photo mid-game", us: "Yes", them: "No" },
      { feature: "Cost", us: "Free tier, $5/mo for full access", them: "Free (Lichess) / free with daily limit (Chess.com)" },
    ],
    note: "If you only ever play one important game and want it reviewed, Chess.com or Lichess's free tools genuinely do that well — there's no need to pay for a single-game review. ChessScout.net exists for a different question: not 'what happened in this game' but 'what do I keep doing wrong across all my games.' That's the gap free single-game review doesn't fill.",
  },
  {
    path: "/vs/chessable", competitor: "Chessable", title: "ChessScout.net vs Chessable — Honest Comparison",
    description: "Chessable is a chess course library with spaced-repetition drills. ChessScout.net reviews your own games and builds practice from them. How they compare.",
    intro: "Chessable is a large library of chess courses written by strong players, drilled with spaced repetition (MoveTrainer). ChessScout.net starts from the other end: your own games. They do different jobs, so here's an honest comparison.",
    rows: [
      { feature: "Courses written by titled players", us: "No", them: "Yes, a big library" },
      { feature: "Spaced-repetition drills", us: "No (Opening Trainer: play the line)", them: "Yes (MoveTrainer)" },
      { feature: "Reviews your own Chess.com and Lichess games", us: "Yes, free", them: "No" },
      { feature: "Puzzles from your own mistakes", us: "Yes (Today's 3)", them: "No" },
      { feature: "Step-by-step learning path", us: "Yes, 10 levels, free", them: "Through the courses you choose" },
      { feature: "Play games and tournaments", us: "Yes", them: "No" },
      { feature: "Price", us: "Free plan; Pro $5/mo", them: "Free courses, paid courses, optional Pro plan" },
    ],
    note: "If you want to learn a full opening repertoire or a classic book from a grandmaster, Chessable is excellent and ChessScout.net doesn't try to replace it. If you want to know what's going wrong in your own games and practise exactly that, that's what ChessScout.net is for. Plenty of players use both.",
  },
  {
    path: "/vs/lichess-insights", competitor: "Lichess Insights", title: "ChessScout.net vs Lichess Insights — Honest Comparison",
    description: "Lichess Insights charts your Lichess games for free. ChessScout.net works with Chess.com games too and turns your mistakes into daily practice. How they compare.",
    intro: "Lichess Insights is a free, powerful tool for charting your own Lichess games: accuracy by opening, by game phase, by piece and more. ChessScout.net covers similar ground differently. An honest look at both.",
    rows: [
      { feature: "Price", us: "Free plan; Pro $5/mo", them: "Free" },
      { feature: "Lichess games", us: "Yes", them: "Yes" },
      { feature: "Chess.com games", us: "Yes", them: "No" },
      { feature: "Flexible custom charts of your stats", us: "No (Skill Map and weekly report card)", them: "Yes, very flexible" },
      { feature: "Daily puzzles from your own mistakes", us: "Yes (Today's 3)", them: "No (Learn from your mistakes, one game at a time)" },
      { feature: "Plain-English coach on every move", us: "Pro", them: "No" },
      { feature: "Opponent scouting", us: "Yes", them: "No" },
    ],
    note: "If you only play on Lichess and enjoy digging into charts, Lichess Insights is superb and free: use it. ChessScout.net suits you if you also play on Chess.com, or want the findings turned into something to do each day: puzzles from your games, a weekly report card and a learning path.",
  },
];

export const pageByKey = (key: string) => SEO_PAGES.find((p) => p.key === key) ?? null;
export const TRANSLATABLE = SEO_PAGES.filter((p) => p.translate);

/** Address of a page in a language ("/es/chess-for-kids", "/es"). */
export function localizedPath(page: Pick<SeoPage, "path">, lang: string): string {
  if (lang === "en") return page.path;
  return `/${langPrefix(lang)}${page.path === "/" ? "" : page.path}`;
}

type Translatable = Pick<SeoPage, "title" | "description" | "h1" | "intro" | "sections" | "faq" | "cta">;
const textOf = (p: SeoPage): Translatable => ({ title: p.title, description: p.description, h1: p.h1, intro: p.intro, sections: p.sections, faq: p.faq, cta: p.cta });
export const hashOf = (p: SeoPage) => createHash("sha1").update(JSON.stringify(textOf(p))).digest("hex").slice(0, 16);

export async function ensureSeoTranslationsTable() {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS seo_translations (
    page_key VARCHAR NOT NULL,
    lang VARCHAR NOT NULL,
    source_hash VARCHAR NOT NULL,
    content JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (page_key, lang)
  )`);
}

const rowsOf = <T>(r: unknown): T[] => (Array.isArray(r) ? (r as T[]) : ((r as { rows?: T[] })?.rows ?? []));

/** Languages each page is available in (English always; others once translated from the current English). */
export async function availableLangs(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const p of SEO_PAGES) out[p.key] = ["en"];
  try {
    const r = rowsOf<{ page_key: string; lang: string; source_hash: string }>(await db.execute(sql`SELECT page_key, lang, source_hash FROM seo_translations`));
    for (const row of r) {
      const p = pageByKey(row.page_key);
      if (p?.translate && row.source_hash === hashOf(p) && SITE_LANGS.includes(row.lang as never)) out[p.key].push(row.lang);
    }
  } catch (err) { logger.warn({ err }, "[seo-pages] langs lookup failed"); }
  for (const k of Object.keys(out)) out[k].sort((a, b) => SITE_LANGS.indexOf(a as never) - SITE_LANGS.indexOf(b as never));
  return out;
}

export interface ResolvedSeoPage extends Translatable {
  key: string; lang: string; path: string; image?: string; table?: { head: string[]; rows: string[][] }; video?: SeoVideo;
  alternates: { lang: string; path: string }[];
  related: { label: string; href: string }[];
  fallback: boolean;
}

/** A page in a language, with "@key" links turned into that language's addresses. */
export async function getSeoPage(key: string, lang: string): Promise<ResolvedSeoPage | null> {
  const page = pageByKey(key);
  if (!page) return null;
  const langs = (await availableLangs())[key] ?? ["en"];
  let text: Translatable = textOf(page);
  let useLang = "en";
  if (lang !== "en" && page.translate && langs.includes(lang)) {
    try {
      const r = rowsOf<{ content: Translatable }>(await db.execute(sql`SELECT content FROM seo_translations WHERE page_key = ${key} AND lang = ${lang}`));
      if (r[0]?.content) { text = r[0].content; useLang = lang; }
    } catch { /* English */ }
  }
  const all = await availableLangs();
  const href = (h: string) => {
    if (!h.startsWith("@")) return h;
    const target = pageByKey(h.slice(1));
    if (!target) return "/";
    return localizedPath(target, (all[target.key] ?? ["en"]).includes(useLang) ? useLang : "en");
  };
  const fix = (l: SeoLink): SeoLink => ({ label: l.label, href: href(l.href) });
  const relatedTitles = await Promise.all(page.related.map(async (k) => {
    const t = pageByKey(k);
    if (!t) return null;
    let label = t.h1;
    if (useLang !== "en" && (all[k] ?? []).includes(useLang)) {
      try {
        const r = rowsOf<{ content: Translatable }>(await db.execute(sql`SELECT content FROM seo_translations WHERE page_key = ${k} AND lang = ${useLang}`));
        if (r[0]?.content?.h1) label = r[0].content.h1;
      } catch { /* keep English */ }
    }
    return { label, href: href(`@${k}`) };
  }));
  return {
    key, lang: useLang, path: localizedPath(page, useLang), image: page.image,
    title: text.title, description: text.description, h1: text.h1, intro: text.intro,
    sections: text.sections.map((s) => ({ ...s, links: s.links?.map(fix) })),
    table: page.table, video: page.video,
    faq: text.faq, cta: fix(text.cta),
    alternates: langs.map((l) => ({ lang: l, path: localizedPath(page, l) })),
    related: relatedTitles.filter(Boolean) as { label: string; href: string }[],
    fallback: lang !== useLang,
  };
}

// ── Translation job ───────────────────────────────────────────────────────
function sameShape(a: Translatable, b: Translatable): boolean {
  if (!b || typeof b.title !== "string" || typeof b.description !== "string" || typeof b.h1 !== "string" || typeof b.intro !== "string") return false;
  if (!Array.isArray(b.sections) || b.sections.length !== a.sections.length) return false;
  if (!Array.isArray(b.faq) || b.faq.length !== a.faq.length) return false;
  for (let i = 0; i < a.sections.length; i++) {
    const s = b.sections[i];
    if (typeof s?.h !== "string" || typeof s?.p !== "string") return false;
    if ((a.sections[i].links?.length ?? 0) !== (s.links?.length ?? 0)) return false;
  }
  return b.faq.every((f) => typeof f?.q === "string" && typeof f?.a === "string") && typeof b.cta?.label === "string";
}

async function translatePage(page: SeoPage, lang: string): Promise<Translatable | null> {
  const src = textOf(page);
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const prompt = `Translate this web page for ChessScout.net from English into ${LANG_NAMES[lang]}. It will be published as the ${LANG_NAMES[lang]} version of the page and read by chess players and parents searching in ${LANG_NAMES[lang]}.

Rules:
- Natural, fluent ${LANG_NAMES[lang]} a native speaker would write, using the chess terms players in that language actually use (for example the usual local names for checkmate, fork, pin, opening, tournament).
- Keep these exactly as they are: ChessScout.net, Chess.com, Lichess, Stockfish, Google Play, Android, Pro, numbers, prices ($5), and chess notation like 1.e4.
- "title" stays under 65 characters and "description" under 160 characters. Put the main search phrase a ${LANG_NAMES[lang]} speaker would type (for example "play chess online" or "chess for kids") naturally near the start of the title.
- Do not add or remove claims, features, numbers or sentences. Translate meaning, not word for word.
- Keep the JSON structure exactly the same: same keys, same number of sections, faq items and links. Translate only text values; never change any "href".

Return only the translated JSON.

${JSON.stringify(src)}`;
  try {
    let raw: string;
    if (await freeAiAvailable()) {
      raw = stripFence((await askFreeAi(prompt, { feature: AI_FEATURES.SEO_ARTICLE, maxTokens: 6000, json: true })).text);
    } else {
      const response = await openai.chat.completions.create({
        model: "gpt-5.6-luna",
        max_completion_tokens: 4000,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
      });
      void trackAiUsage({ userId: undefined, feature: AI_FEATURES.SEO_ARTICLE, model: "gpt-5.6-luna", usage: response.usage });
      raw = response.choices[0]?.message?.content ?? "{}";
    }
    const out = JSON.parse(raw) as Translatable;
    if (!sameShape(src, out)) return null;
    // Links: keep our hrefs whatever came back.
    out.sections = out.sections.map((s, i) => ({ h: s.h, p: s.p, ...(src.sections[i].links ? { links: src.sections[i].links!.map((l, j) => ({ label: s.links?.[j]?.label || l.label, href: l.href })) } : {}) }));
    out.cta = { label: out.cta.label, href: src.cta.href };
    return out;
  } catch (err) {
    logger.warn({ err, key: page.key, lang }, "[seo-pages] translation failed");
    return null;
  }
}

let translating = false;
/** Translates up to `limit` missing or out-of-date (page, language) pairs. */
export async function translateMissing(limit: number): Promise<number> {
  if (translating || !process.env.OPENAI_API_KEY) return 0;
  translating = true;
  let done = 0;
  const published: string[] = [];
  try {
    const have = new Map<string, string>();
    for (const r of rowsOf<{ page_key: string; lang: string; source_hash: string }>(await db.execute(sql`SELECT page_key, lang, source_hash FROM seo_translations`))) have.set(`${r.page_key}|${r.lang}`, r.source_hash);
    // Home page first in every language, then the rest.
    const todo: [SeoPage, string][] = [];
    for (const page of TRANSLATABLE) for (const lang of SITE_LANGS) {
      if (lang === "en") continue;
      if (have.get(`${page.key}|${lang}`) !== hashOf(page)) todo.push([page, lang]);
    }
    for (const [page, lang] of todo.slice(0, limit)) {
      const t = await translatePage(page, lang);
      if (t) {
        await db.execute(sql`INSERT INTO seo_translations (page_key, lang, source_hash, content, updated_at)
          VALUES (${page.key}, ${lang}, ${hashOf(page)}, ${JSON.stringify(t)}::jsonb, now())
          ON CONFLICT (page_key, lang) DO UPDATE SET source_hash = EXCLUDED.source_hash, content = EXCLUDED.content, updated_at = now()`);
        published.push(localizedPath(page, lang));
        done++;
      }
    }
  } catch (err) {
    logger.warn({ err }, "[seo-pages] translation pass failed");
  } finally {
    translating = false;
    if (published.length) pingIndexNow(published);
  }
  return done;
}

/** First pass two minutes after boot, then a few pages every 20 minutes. */
export function startSeoTranslator() {
  setTimeout(() => { void translateMissing(8); }, 120_000);
  setInterval(() => { void translateMissing(6); }, 20 * 60 * 1000);
}
