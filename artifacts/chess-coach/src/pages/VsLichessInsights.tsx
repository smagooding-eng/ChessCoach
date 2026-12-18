import { VsPage } from '@/components/VsPage';

export default function VsLichessInsightsPage() {
  return (
    <VsPage
      competitorName="Lichess Insights"
      title="ChessScout.net vs Lichess Insights — Honest Comparison"
      metaDescription="Lichess Insights charts your Lichess games for free. ChessScout.net works with Chess.com games too and turns your mistakes into daily practice. How they compare."
      canonicalPath="/vs/lichess-insights"
      intro="Lichess Insights is a free, powerful tool for charting your own Lichess games: accuracy by opening, by game phase, by piece and more. ChessScout.net covers similar ground differently. An honest look at both."
      rows={[
        { feature: 'Price', us: 'Free plan; Pro $5/mo', them: 'Free' },
        { feature: 'Lichess games', us: true, them: true },
        { feature: 'Chess.com games', us: true, them: false },
        { feature: 'Flexible custom charts of your stats', us: 'No (Skill Map and weekly report card)', them: 'Yes, very flexible' },
        { feature: 'Daily puzzles from your own mistakes', us: "Yes (Today's 3)", them: 'No (Learn from your mistakes, one game at a time)' },
        { feature: 'Plain-English coach on every move', us: 'Pro', them: false },
        { feature: 'Opponent scouting', us: true, them: false },
      ]}
      honestNote="If you only play on Lichess and enjoy digging into charts, Lichess Insights is superb and free: use it. ChessScout.net suits you if you also play on Chess.com, or want the findings turned into something to do each day: puzzles from your games, a weekly report card and a learning path."
    />
  );
}
