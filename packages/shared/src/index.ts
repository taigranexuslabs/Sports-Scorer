export type MatchStatus = 'active' | 'innings-break' | 'complete';
export type ScreenId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23;

export type BallEventType =
  | 'run'
  | 'wide'
  | 'noball'
  | 'bye'
  | 'legbye'
  | 'wicket'
  | 'penalty'
  | 'overthrow'
  | 'undo'
  | 'retire';

export type BallEventPayload = {
  runs: number;
  batterId: string;
  bowlerId: string;
  dismissal?: string;
  replacementId?: string;
};

export type BallEvent = {
  id: string;
  type: BallEventType;
  payload: BallEventPayload;
};

export * from './schemas';
