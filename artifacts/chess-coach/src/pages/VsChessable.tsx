import { VsPage } from '@/components/VsPage';

export default function VsChessablePage() {
  return (
    <VsPage
      competitorName="Chessable"
      title="ChessScout.net vs Chessable — Honest Comparison"
      metaDescription="Chessable is a chess course library with spaced-repetition drills. ChessScout.net reviews your own games and builds practice from them. How they compare."
      canonicalPath="/vs/chessable"
      intro="Chessable is a large library of chess courses written by strong players, drilled with spaced repetition (MoveTrainer). ChessScout.net starts from the other end: your own games. They do different jobs, so here's an honest comparison."
      rows={[
        { feature: 'Courses written by titled players', us: false, them: 'Yes, a big library' },
        { feature: 'Spaced-repetition drills', us: 'No (Opening Trainer: play the line)', them: 'Yes (MoveTrainer)' },
        { feature: 'Reviews your own Chess.com and Lichess games', us: 'Yes, free', them: false },
        { feature: 'Puzzles from your own mistakes', us: "Yes (Today's 3)", them: false },
        { feature: 'Step-by-step learning path', us: 'Yes, 10 levels, free', them: 'Through the courses you choose' },
        { feature: 'Play games and tournaments', us: true, them: false },
        { feature: 'Price', us: 'Free plan; Pro $5/mo', them: 'Free courses, paid courses, optional Pro plan' },
      ]}
      honestNote="If you want to learn a full opening repertoire or a classic book from a grandmaster, Chessable is excellent and ChessScout.net doesn't try to replace it. If you want to know what's going wrong in your own games and practise exactly that, that's what ChessScout.net is for. Plenty of players use both."
    />
  );
}
