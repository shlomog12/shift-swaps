// MCP server for the roster, read-only: lets a signed-in user ask an assistant (Claude, ChatGPT, Gemini…)
// about shifts. POST /functions/v1/mcp speaks MCP (Streamable HTTP, stateless).
//
// Sign-in is OAuth 2.1 through Supabase Auth's OAuth server: an assistant without a token gets 401 with a
// pointer to /functions/v1/mcp/.well-known/oauth-protected-resource, which names Supabase Auth as the
// authorization server; the user approves the assistant on the app's consent screen (src/components/
// OAuthConsent.tsx). Every query then runs with the user's own token, so the database rules decide what
// they can read, exactly as in the app. Deployed with verify_jwt off: this function checks the token itself,
// and answers the discovery request, which carries none.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { handleBody } from './protocol.ts';
import type { Data, ShiftRow } from './tools.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const RESOURCE = `${SUPABASE_URL}/functions/v1/mcp`;
const METADATA_URL = `${RESOURCE}/.well-known/oauth-protected-resource`;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id, accept',
  'access-control-expose-headers': 'www-authenticate, mcp-session-id',
};

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', ...headers } });

function unauthorized(error?: string) {
  const challenge = [`Bearer resource_metadata="${METADATA_URL}"`, ...(error ? [`error="invalid_token"`] : [])].join(', ');
  return jsonResponse({ error: error ?? 'unauthorized' }, 401, { 'www-authenticate': challenge });
}

/** The roster as the user may read it, through their own token. */
function userData(db: SupabaseClient, userId: string): Data {
  let approved: boolean | null = null;
  const profile = async () => {
    const { data, error } = await db.from('profiles').select('display_name, is_admin, status').eq('id', userId).maybeSingle();
    if (error) throw new Error(error.message);
    approved = data?.status === 'approved';
    return data;
  };
  const requireApproved = async () => {
    if (approved === null) await profile();
    if (!approved) throw new Error('החשבון עדיין לא אושר על ידי מנהל, ולכן אין גישה ללוח.');
  };
  return {
    async me() {
      const p = await profile();
      return { name: p?.display_name ?? null, isAdmin: Boolean(p?.is_admin) };
    },
    async names() {
      await requireApproved();
      // GET: requests from an assistant's token may only read (migration 20261225000000_oauth_read_only).
      const { data, error } = await db.rpc('roster_names', undefined, { get: true });
      if (error) throw new Error(error.message);
      return ((data ?? []) as { name: string }[]).map((r) => r.name);
    },
    async shifts(from, to) {
      await requireApproved();
      const { data, error } = await db
        .from('shifts')
        .select('night, slot, assignee, swap_requested, swap_note, swap_price')
        .gte('night', from)
        .lte('night', to)
        .order('night')
        .order('slot');
      if (error) throw new Error(error.message);
      return (data ?? []) as ShiftRow[];
    },
    async builtUntil() {
      await requireApproved();
      const { data, error } = await db
        .from('shifts')
        .select('night')
        .not('assignee', 'is', null)
        .order('night', { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      return (data?.[0]?.night as string | undefined) ?? '';
    },
  };
}

Deno.serve(async (request: Request) => {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  // Protected resource metadata (RFC 9728): where to sign in.
  if (url.pathname.endsWith('/.well-known/oauth-protected-resource')) {
    return jsonResponse({
      resource: RESOURCE,
      authorization_servers: [`${SUPABASE_URL}/auth/v1`],
      bearer_methods_supported: ['header'],
      resource_name: 'משמרות',
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Use POST (MCP Streamable HTTP).' }, 405, { allow: 'POST, OPTIONS' });
  }

  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return unauthorized();
  const db = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: user, error } = await db.auth.getUser(token);
  if (error || !user.user) return unauthorized('invalid_token');

  const answer = await handleBody(await request.text(), userData(db, user.user.id));
  if (answer === null) return new Response(null, { status: 202, headers: CORS });
  return jsonResponse(answer);
});
