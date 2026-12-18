// ChessScout's own colourful icon set (menus, Home tiles, the trail): small flat illustrations
// with two or three colours each, instead of the same grey line icons everywhere.
// AppIcon picks one by name; navIcon(href) maps a page to its icon.
import React from 'react';
import { ScoutIcon } from '@/components/ScoutIcons';
import { ICONS, FROM_SCOUT, ColourIcon } from '@/components/colourIcons';

export type AppIconName = keyof typeof ICONS;

// Old names → the new metal-and-ivory set (components/ScoutIcons)
const TO_SCOUT: Record<string, string> = {
  play: 'play-online', games: 'recent-games', analysis: 'progress', traps: 'chess-traps', bots: 'practice-bots', live: 'play-online',
  watch: 'watch-live', streams: 'live-streams', studio: 'streamer-studio', kids: 'chess-for-kids', import: 'import-games', lookup: 'game-lookup',
  opponents: 'opponent-scout', scan: 'scan-position', board: 'analysis-board', leaderboard: 'progress', badge: 'badges', rush: 'scout-sprint',
  coords: 'spot-the-square', guess: 'scout-a-legend',
};

type P = { size?: number; className?: string; style?: React.CSSProperties };
export function AppIcon({ name, ...p }: P & { name: string }) {
  // The colourful set first; the metal one only for names it alone has (e.g. Google Play).
  if (ICONS[name] || FROM_SCOUT[name]) return <ColourIcon name={name} {...p} />;
  return <ScoutIcon name={TO_SCOUT[name] ?? name} {...p} />;
}

const BY_HREF: Record<string, string> = {
  '/': 'home', '/play': 'play', '/games': 'games', '/analysis': 'analysis', '/openings': 'openings', '/tactics': 'tactics',
  '/endgames': 'endgames', '/puzzles': 'quick-puzzles', '/puzzles/hub': 'puzzles', '/traps': 'traps', '/courses': 'courses', '/practice': 'bots', '/learn': 'articles',
  '/live': 'live', '/watch': 'watch', '/friends': 'friends', '/tournaments': 'tournaments', '/streams': 'streams', '/studio': 'studio',
  '/kids': 'kids', '/import': 'import', '/lookup': 'lookup', '/opponents': 'opponent-scout', '/scan': 'scan', '/analysis-board': 'board',
  '/subscription': 'subscription', '/settings': 'settings', '/admin': 'admin', '/admin/studio': 'content-studio', '/trail': 'trail',
  '/leaderboard': 'leaderboard', '/progress': 'progress', '/path': 'trail', '/sprint': 'rush', '/legends': 'guess', '/bot-challenge': 'bot-of-month', '/report-card': 'report-card', '/field-notes': 'field-notes', '/daily': 'daily-scout', '/badges': 'badges', '/puzzle-rush': 'rush', '/coordinates': 'coords', '/guess-the-move': 'guess', '/classes': 'class',
};
BY_HREF['/badges'] = 'badge';

/** The colourful icon for a page, or null when it has none. */
export function navIconName(href: string): string | null {
  return BY_HREF[href] ?? null;
}
