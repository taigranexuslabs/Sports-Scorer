import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHash } from 'node:crypto';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const { token } = await request.json();
  if (!token || typeof token !== 'string') {
    return json({ error: 'Overlay token is required' }, 400);
  }

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { data, error } = await admin
    .from('overlay_tokens')
    .select('match_id,expires_at,revoked_at')
    .eq('token_hash', tokenHash)
    .is('revoked_at', null)
    .maybeSingle();

  if (error || !data) return json({ error: 'Invalid overlay token' }, 401);
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) {
    return json({ error: 'Overlay token expired' }, 401);
  }

  return json({
    matchId: data.match_id,
    realtimeChannel: `match:${data.match_id}`,
  });
});
