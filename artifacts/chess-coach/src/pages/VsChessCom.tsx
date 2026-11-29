import { VsPage } from '@/components/VsPage';

export default function VsChessComPage() {
  return (
    <VsPage
      competitorName="Chess.com Game Review"
      title="ChessScout.net vs Chess.com Game Review — Honest Comparison"
      metaDescription="Chess.com's free plan includes one full Game Review a day. How ChessScout.net compares on reviews, patterns across games, and price."
      canonicalPath="/vs/chess-com-game-review"
      intro="Chess.com's Game Review is polished, friendly and well explained, and its free plan includes one full review a day. Here's how ChessScout.net compares, honestly."
      rows={[
        { feature: 'Full game reviews on the free plan', us: 'Every game you import or play', them: '1 per day' },
        { feature: 'Reviews Chess.com games', us: true, them: true },
        { feature: 'Reviews Lichess games', us: true, them: false },
        { feature: 'Mistakes you repeat across all your games', us: true, them: false },
        { feature: 'Daily puzzles from your own games', us: "Yes (Today's 3)", them: false },
        { feature: 'Plain-English coach on every move', us: 'Pro, $5/mo', them: 'Paid memberships' },
        { feature: 'Play millions of players', us: 'Via Lichess, plus ChessScout games', them: 'Yes, the biggest site' },
      ]}
      honestNote="Chess.com is the biggest chess site in the world, and its Game Review is excellent: if you play one important game a day, its free review covers you. ChessScout.net doesn't replace Chess.com; most of our members keep playing there. It reviews every game you play there automatically, with no daily limit, and shows the mistakes you keep repeating across all of them."
    />
  );
}
