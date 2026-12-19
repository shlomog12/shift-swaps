// The MCP protocol over Streamable HTTP, stateless: every POST carries one JSON-RPC message (or a batch) and
// gets a plain JSON answer, with no session and no server-sent events. Enough for tools; see
// https://modelcontextprotocol.io/specification for the protocol.

import { INSTRUCTIONS, TOOLS, runTool, type Data } from './tools.ts';

export const SERVER_INFO = { name: 'shift-swaps', title: 'משמרות', version: '0.1.0' };
/** Newest first: the client's version is used when it is one of these, else the newest. */
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

const fail = (id: JsonRpcRequest['id'], code: number, message: string): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: { code, message },
});

/** Answers one message; null for a notification (nothing to answer). */
export async function handleMessage(message: unknown, data: Data, now?: Date): Promise<JsonRpcResponse | null> {
  if (!message || typeof message !== 'object' || (message as JsonRpcRequest).jsonrpc !== '2.0') {
    return fail(null, INVALID_REQUEST, 'Invalid JSON-RPC message');
  }
  const { id, method, params = {} } = message as JsonRpcRequest;
  // A response from the client, or a notification: nothing to answer.
  if (typeof method !== 'string' || id === undefined) return null;
  const ok = (result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });

  switch (method) {
    case 'initialize': {
      const asked = String(params.protocolVersion ?? '');
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({
        tools: TOOLS.map((t) => ({
          ...t,
          annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const name = params.name;
      const args = params.arguments ?? {};
      if (typeof name !== 'string' || typeof args !== 'object' || Array.isArray(args)) {
        return fail(id, INVALID_PARAMS, 'tools/call needs a tool name and an arguments object');
      }
      if (!TOOLS.some((t) => t.name === name)) return fail(id, INVALID_PARAMS, `Unknown tool: ${name}`);
      try {
        const result = await runTool(name, args as Record<string, unknown>, data, now);
        return ok({ content: [{ type: 'text', text: result.text }], isError: Boolean(result.isError) });
      } catch (e) {
        // A failure reading the roster: reported to the assistant as a tool error, not a protocol error.
        return ok({ content: [{ type: 'text', text: `Could not read the roster: ${(e as Error).message}` }], isError: true });
      }
    }
    case 'resources/list':
      return ok({ resources: [] });
    case 'prompts/list':
      return ok({ prompts: [] });
    default:
      return fail(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

/** Answers a POST body: one message, or a batch. Null when there is nothing to answer (HTTP 202). */
export async function handleBody(body: string, data: Data, now?: Date): Promise<unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return fail(null, PARSE_ERROR, 'Parse error');
  }
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return fail(null, INVALID_REQUEST, 'Empty batch');
    const answers = (await Promise.all(parsed.map((m) => handleMessage(m, data, now)))).filter((a) => a !== null);
    return answers.length ? answers : null;
  }
  try {
    return await handleMessage(parsed, data, now);
  } catch (e) {
    return fail((parsed as JsonRpcRequest)?.id, INTERNAL_ERROR, (e as Error).message);
  }
}
