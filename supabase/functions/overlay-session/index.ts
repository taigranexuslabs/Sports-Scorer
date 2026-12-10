import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHash } from 'node:crypto';

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
  'content-type': 'application/json',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

type OverlayState = Record<string, unknown> & {
  battingName: string;
  status: 'active' | 'innings-break' | 'complete';
  teamA: string;
  teamB: string;
};

function isOverlayState(value: unknown): value is OverlayState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  return (
    typeof state.teamA === 'string' &&
    typeof state.teamB === 'string' &&
    typeof state.battingName === 'string' &&
    (state.status === 'active' || state.status === 'innings-break' || state.status === 'complete')
  );
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function createToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body: {
    action?: unknown;
    matchId?: unknown;
    token?: unknown;
    state?: unknown;
    version?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: 'Overlay service is not configured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const authenticate = async () => {
    const authorization = request.headers.get('Authorization');
    if (!authorization) return null;
    const scorer = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data, error } = await scorer.auth.getUser();
    return error ? null : data.user;
  };

  if (body.action === 'create') {
    const user = await authenticate();
    if (!user) return json({ error: 'Sign in is required to create an overlay link' }, 401);
    if (!isOverlayState(body.state)) return json({ error: 'Valid match state is required' }, 400);
    if (JSON.stringify(body.state).length > 16000) return json({ error: 'Match state is too large' }, 413);

    const token = createToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: match, error: matchError } = await admin
      .from('matches')
      .insert({
        scorer_id: user.id,
        // Keep private overlay snapshots out of the public-live match policy.
        status: 'scheduled',
        state: body.state,
        state_version: Date.now(),
        scorer_heartbeat: new Date().toISOString(),
      })
      .select('id')
      .single();

    if (matchError || !match) {
      return json({ error: `Could not create overlay match: ${matchError?.message ?? 'unknown error'}` }, 500);
    }

    const { error: tokenError } = await admin.from('overlay_tokens').insert({
      match_id: match.id,
      token_hash: hashToken(token),
      expires_at: expiresAt,
    });

    if (tokenError) {
      const { error: cleanupError } = await admin.from('matches').delete().eq('id', match.id);
      const cleanupMessage = cleanupError ? ` Cleanup also failed: ${cleanupError.message}` : '';
      return json({ error: `Could not create overlay access: ${tokenError.message}.${cleanupMessage}` }, 500);
    }

    return json({ token, matchId: match.id, expiresAt });
  }

  if (body.action === 'read') {
    if (typeof body.token !== 'string' || body.token.length < 32) {
      return json({ error: 'Overlay token is required' }, 400);
    }
    const { data: token, error: tokenError } = await admin
      .from('overlay_tokens')
      .select('match_id,expires_at,revoked_at')
      .eq('token_hash', hashToken(body.token))
      .is('revoked_at', null)
      .maybeSingle();

    if (tokenError || !token) return json({ error: 'Invalid overlay link' }, 401);
    if (token.expires_at && new Date(token.expires_at).getTime() < Date.now()) {
      return json({ error: 'Overlay link expired' }, 401);
    }

    const { data: match, error: matchError } = await admin
      .from('matches')
      .select('state')
      .eq('id', token.match_id)
      .maybeSingle();
    if (matchError || !match) return json({ error: 'Overlay match was not found' }, 404);
    return json({ state: match.state });
  }

  if (body.action === 'update' || body.action === 'revoke') {
    if (typeof body.matchId !== 'string') return json({ error: 'Match ID is required' }, 400);
    const user = await authenticate();
    if (!user) return json({ error: 'Sign in is required' }, 401);

    const { data: match, error: matchError } = await admin
      .from('matches')
      .select('id')
      .eq('id', body.matchId)
      .eq('scorer_id', user.id)
      .maybeSingle();
    if (matchError || !match) return json({ error: 'You do not own this overlay session' }, 404);

    if (body.action === 'revoke') {
      const { error } = await admin
        .from('overlay_tokens')
        .update({ revoked_at: new Date().toISOString() })
        .eq('match_id', body.matchId)
        .is('revoked_at', null);
      if (error) return json({ error: `Could not revoke overlay link: ${error.message}` }, 500);
      return json({ revoked: true });
    }

    if (!isOverlayState(body.state)) return json({ error: 'Valid match state is required' }, 400);
    if (JSON.stringify(body.state).length > 16000) return json({ error: 'Match state is too large' }, 413);
    if (typeof body.version !== 'number' || !Number.isSafeInteger(body.version) || body.version < 1) {
      return json({ error: 'A valid state version is required' }, 400);
    }

    const { error } = await admin
      .from('matches')
      .update({
        state: body.state,
        state_version: body.version,
        scorer_heartbeat: new Date().toISOString(),
      })
      .eq('id', body.matchId)
      .eq('scorer_id', user.id)
      .lt('state_version', body.version);
    if (error) return json({ error: `Could not publish score state: ${error.message}` }, 500);
    return json({ updated: true });
  }

  return json({ error: 'Unknown overlay action' }, 400);
});
