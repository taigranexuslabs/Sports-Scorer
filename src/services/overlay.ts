import 'react-native-url-polyfill/auto';
import { InningsScore, Match, formatOvers } from '../../score-engine';

export type OverlaySnapshot = {
  overlaySessionId?: string;
  branding: OverlayBranding;
  tournament: string;
  venue: string;
  matchDate: string;
  teamA: string;
  teamB: string;
  battingTeam: 'A' | 'B';
  battingName: string;
  innings: 1 | 2;
  inningsOneScore: number | null;
  target: number | null;
  oversLimit: number;
  runs: number;
  wickets: number;
  overs: string;
  currentRunRate: string;
  striker: { name: string; runs: number; balls: number };
  partner: { name: string; runs: number; balls: number };
  bowler: string;
  status: Match['status'];
  updatedAt: number;
};

export type OverlayTheme = 'blue' | 'green' | 'gold' | 'violet';
export type OverlayLayout = 'broadcast' | 'compact' | 'premium' | 'split' | 'ticker' | 'neon';
export type OverlayAssetKey = 'match-logo' | 'team-a' | 'team-b' | 'sponsor-1' | 'sponsor-2' | 'sponsor-3';

export type OverlaySponsor = {
  name: string;
  assetKey: OverlayAssetKey | null;
};

export type OverlayBranding = {
  theme: OverlayTheme;
  layout: OverlayLayout;
  tournament: string;
  venue: string;
  matchDate: string;
  teamAName: string;
  teamBName: string;
  matchLogo?: 'match-logo' | null;
  teamALogo: OverlayAssetKey | null;
  teamBLogo: OverlayAssetKey | null;
  assetVersions?: Partial<Record<OverlayAssetKey, number>>;
  sponsors: OverlaySponsor[];
};

type BackendResponse = {
  sessionId?: string;
  readToken?: string;
  writeToken?: string;
  expiresAt?: string;
  error?: string;
};

const configuredBackendUrl = process.env.EXPO_PUBLIC_BACKEND_URL || '';
const backendBaseUrl = (configuredBackendUrl || 'http://localhost:4310').replace(/\/+$/, '');
const overlayBaseUrl = configuredBackendUrl && process.env.EXPO_PUBLIC_OVERLAY_BASE_URL
  ? process.env.EXPO_PUBLIC_OVERLAY_BASE_URL
  : `${backendBaseUrl}/overlay`;
let latestOverlayRevision = 0;

export function nextOverlayRevision(): number {
  latestOverlayRevision = Math.max(Date.now(), latestOverlayRevision + 1);
  return latestOverlayRevision;
}

export function getOverlaySetupError(): string | null {
  try {
    const backendUrl = new URL(backendBaseUrl);
    if (backendUrl.protocol !== 'http:' && backendUrl.protocol !== 'https:') {
      return 'EXPO_PUBLIC_BACKEND_URL must use HTTP or HTTPS.';
    }

    const overlayUrl = new URL(overlayBaseUrl);
    if (overlayUrl.protocol !== 'http:' && overlayUrl.protocol !== 'https:') {
      return 'EXPO_PUBLIC_OVERLAY_BASE_URL must use HTTP or HTTPS.';
    }
  } catch {
    return 'Set a valid absolute URL for the local backend and overlay page.';
  }
  return null;
}

export function createDefaultOverlayBranding(
  match: Pick<Match, 'teamA' | 'teamB' | 'tournament' | 'venue' | 'matchDate'>,
): OverlayBranding {
  return {
    theme: 'blue',
    layout: 'broadcast',
    tournament: match.tournament,
    venue: match.venue ?? '',
    matchDate: match.matchDate ?? '',
    teamAName: match.teamA,
    teamBName: match.teamB,
    matchLogo: null,
    teamALogo: null,
    teamBLogo: null,
    assetVersions: {},
    sponsors: [
      { name: '', assetKey: null },
      { name: '', assetKey: null },
      { name: '', assetKey: null },
    ],
  };
}

export function createOverlaySnapshot(
  match: Match,
  score: InningsScore,
  branding: OverlayBranding = createDefaultOverlayBranding(match),
): OverlaySnapshot {
  const striker = score.batterStats[score.striker];
  const partner = score.batterStats[score.nonStriker];

  return {
    branding,
    tournament: branding.tournament,
    venue: branding.venue,
    matchDate: branding.matchDate,
    teamA: branding.teamAName,
    teamB: branding.teamBName,
    battingTeam: match.battingTeam,
    battingName: match.battingTeam === 'A' ? branding.teamAName : branding.teamBName,
    innings: match.innings,
    inningsOneScore: match.inningsOneScore ?? null,
    target: match.target ?? null,
    oversLimit: match.oversLimit,
    runs: score.runs,
    wickets: score.wickets,
    overs: formatOvers(score.legalBalls),
    currentRunRate: score.legalBalls > 0
      ? ((score.runs / score.legalBalls) * 6).toFixed(2)
      : '0.00',
    striker: {
      name: score.striker,
      runs: striker?.runs ?? 0,
      balls: striker?.balls ?? 0,
    },
    partner: {
      name: score.nonStriker,
      runs: partner?.runs ?? 0,
      balls: partner?.balls ?? 0,
    },
    bowler: match.bowler,
    status: match.status,
    updatedAt: nextOverlayRevision(),
  };
}

async function requestBackend(
  path: string,
  init: RequestInit,
): Promise<BackendResponse> {
  let response: Response;
  try {
    response = await fetch(`${backendBaseUrl}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...init.headers,
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? ` ${error.message}` : '';
    throw new Error(`Could not connect to ${backendBaseUrl}. Start the server with "npm run backend".${detail}`);
  }

  let data: BackendResponse;
  try {
    data = await response.json() as BackendResponse;
  } catch {
    throw new Error(`The backend returned an invalid response (${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(data.error || `Backend request failed (${response.status}).`);
  }
  return data;
}

export async function createOverlaySession(
  snapshot: OverlaySnapshot,
): Promise<{ sessionId: string; token: string; writeToken: string; url: string; expiresAt: string }> {
  const setupError = getOverlaySetupError();
  if (setupError) throw new Error(setupError);

  const response = await requestBackend('/api/overlay-sessions', {
    method: 'POST',
    body: JSON.stringify({ state: snapshot }),
  });
  if (!response.sessionId || !response.readToken || !response.writeToken || !response.expiresAt) {
    throw new Error('Backend did not return the overlay session details.');
  }

  const url = new URL(overlayBaseUrl);
  url.searchParams.set('token', response.readToken);
  url.searchParams.set('backendUrl', backendBaseUrl);
  return {
    sessionId: response.sessionId,
    token: response.readToken,
    writeToken: response.writeToken,
    url: url.toString(),
    expiresAt: response.expiresAt,
  };
}

export async function publishOverlaySnapshot(
  sessionId: string,
  writeToken: string,
  snapshot: OverlaySnapshot,
): Promise<void> {
  await requestBackend(`/api/overlay-sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${writeToken}` },
    body: JSON.stringify({ state: snapshot, version: snapshot.updatedAt }),
  });
}

export async function uploadOverlayAsset(
  sessionId: string,
  writeToken: string,
  assetKey: OverlayAssetKey,
  base64: string,
): Promise<void> {
  await requestBackend(
    `/api/overlay-sessions/${encodeURIComponent(sessionId)}/assets/${encodeURIComponent(assetKey)}`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${writeToken}` },
      body: JSON.stringify({ base64 }),
    },
  );
}

export async function revokeOverlaySession(
  sessionId: string,
  writeToken: string,
): Promise<void> {
  await requestBackend(`/api/overlay-sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${writeToken}` },
  });
}
