import { createClient } from 'npm:@supabase/supabase-js@2';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const matchId = new URL(request.url).pathname.split('/').at(-2);
  const authHeader = request.headers.get('Authorization');
  if (!matchId || !authHeader) return json({ error: 'Unauthorized' }, 401);

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Unauthorized' }, 401);

  let body: { events?: Array<Record<string, unknown>> };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  if (!Array.isArray(body.events) || body.events.length === 0) {
    return json({ error: 'events is required' }, 400);
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const eventRows = body.events.map((event, index) => ({
    id: String(event.id),
    match_id: matchId,
    seq: index + 1,
    type: String(event.type),
    payload: event.payload,
    created_by: userData.user.id,
  }));

  const { error } = await admin.from('ball_events').upsert(eventRows, {
    onConflict: 'id',
    ignoreDuplicates: true,
  });
  if (error) return json({ error: error.message }, 500);

  const { data: match } = await admin
    .from('matches')
    .select('state,state_version')
    .eq('id', matchId)
    .single();

  return json({
    stateVersion: (match?.state_version ?? 0) + eventRows.length,
    state: match?.state ?? {},
  });
});
