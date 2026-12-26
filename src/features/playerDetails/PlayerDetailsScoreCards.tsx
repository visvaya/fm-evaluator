import { ScoreCard } from './uiPrimitives';

export function PlayerDetailsScoreCards({
  attrScore,
  statScore,
  totalScore
}: Readonly<{
  attrScore: null | number;
  statScore: null | number;
  totalScore: null | number;
}>) {
  return (
    <div data-testid="player-details-score-cards" className="grid gap-4">
      <ScoreCard
        label="TOTAL"
        value={totalScore}
        textClass="text-text-primary"
        barClass="bg-text-primary"
      />
      <ScoreCard label="STAT" value={statScore} textClass="text-positive" barClass="bg-positive" />
      <ScoreCard label="ATTR" value={attrScore} textClass="text-accent" barClass="bg-accent" />
    </div>
  );
}
