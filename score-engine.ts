export type ExtraKind = 'Wide' | 'No ball' | 'Bye' | 'Leg bye' | 'Overthrow' | 'Penalty';

export type Delivery = {
  id: string;
  batter: string;
  bowler: string;
  totalRuns: number;
  batterRuns: number;
  legal: boolean;
  label: string;
  dismissed?: string;
  replacement?: string;
  fielder?: string;
};

export type Match = {
  localId?: string;
  tournament: string;
  venue?: string;
  matchDate?: string;
  matchFormat?: 'T10' | 'T20' | 'ODI' | 'Custom';
  teamA: string;
  teamB: string;
  teamAPlayers?: string[];
  teamBPlayers?: string[];
  battingTeam: 'A' | 'B';
  tossWinner?: 'A' | 'B';
  tossDecision?: 'bat' | 'bowl';
  oversLimit: number;
  innings: 1 | 2;
  target?: number;
  openingBatter: string;
  openingPartner: string;
  openingBowler: string;
  bowler: string;
  events: Delivery[];
  inningsOneScore?: number;
  status: 'active' | 'innings-break' | 'complete';
};

export type PlayerStats = {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
};

export type InningsScore = {
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  batterStats: Record<string, PlayerStats>;
  bowlerRuns: number;
  bowlerBalls: number;
  striker: string;
  nonStriker: string;
};

export function getBattingTeam(match: Match): string {
  return match.battingTeam === 'A' ? match.teamA : match.teamB;
}

export function getFieldingTeam(match: Match): string {
  return match.battingTeam === 'A' ? match.teamB : match.teamA;
}

export function deriveInnings(match: Match): InningsScore {
  const score: InningsScore = {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    batterStats: {},
    bowlerRuns: 0,
    bowlerBalls: 0,
    striker: match.openingBatter,
    nonStriker: match.openingPartner,
  };

  for (const event of match.events) {
    const stats = score.batterStats[event.batter] ?? { runs: 0, balls: 0, fours: 0, sixes: 0 };
    stats.runs += event.batterRuns;
    if (event.legal) stats.balls += 1;
    if (event.batterRuns === 4) stats.fours += 1;
    if (event.batterRuns === 6) stats.sixes += 1;
    score.batterStats[event.batter] = stats;

    score.runs += event.totalRuns;
    score.extras += event.totalRuns - event.batterRuns;
    if (event.legal) {
      score.legalBalls += 1;
      if (event.bowler === match.bowler) score.bowlerBalls += 1;
    }
    if (event.bowler === match.bowler) {
      if (event.label === 'Wd' || event.label === 'Nb') {
        score.bowlerRuns += event.totalRuns;
      } else if (event.label !== 'B' && event.label !== 'Lb' && event.label !== 'P') {
        score.bowlerRuns += event.batterRuns;
      }
    }
    if (event.dismissed) score.wickets += 1;

    if (event.dismissed) {
      if (event.dismissed === score.striker) score.striker = event.replacement || 'New batter';
      else if (event.dismissed === score.nonStriker) score.nonStriker = event.replacement || 'New batter';
    } else if (event.totalRuns % 2 === 1) {
      [score.striker, score.nonStriker] = [score.nonStriker, score.striker];
    }

    if (event.legal && score.legalBalls % 6 === 0) {
      [score.striker, score.nonStriker] = [score.nonStriker, score.striker];
    }
  }

  return score;
}

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function formatDelivery(event: Delivery): string {
  if (event.dismissed) return 'W';
  if (event.label === 'Wd' || event.label === 'Nb') {
    return event.totalRuns > 1 ? `${event.label}+${event.totalRuns - 1}` : event.label;
  }
  if (event.label === 'B' || event.label === 'Lb' || event.label === 'P') {
    return event.totalRuns > 0 ? `${event.label}+${event.totalRuns}` : event.label;
  }
  return String(event.batterRuns);
}
