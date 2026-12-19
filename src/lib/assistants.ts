// Connecting an assistant (Claude, ChatGPT, Gemini…) to the roster through the MCP server
// (supabase/functions/mcp): its address, and Claude's link that opens "Add custom connector" filled in.

export const CONNECTOR_NAME = 'משמרות';

/** The MCP server's address for a Supabase project. */
export function mcpUrl(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/mcp`;
}

/**
 * Opens claude.ai's "Add custom connector" dialog with the name and address filled in; the user still
 * confirms there (https://claude.com/docs/connectors/building/directory-vs-custom).
 */
export function claudeInstallLink(supabaseUrl: string): string {
  const params = new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: CONNECTOR_NAME,
    connectorUrl: mcpUrl(supabaseUrl),
  });
  return `https://claude.ai/customize/connectors?${params.toString().replace(/\+/g, '%20')}`;
}

/** Whether an approved assistant is Claude (by the name and address it registered with). */
export function isClaude(client: { name?: string | null; uri?: string | null }): boolean {
  return /\bclaude\b/i.test(client.name ?? '') || /(^|\/\/|\.)claude\.(ai|com)(\/|$)/i.test(client.uri ?? '');
}

/** ChatGPT and Gemini have no link that fills the connector in: these open where it is added. */
export const CHATGPT_SETTINGS = 'https://chatgpt.com/#settings/Connectors/Advanced';
export const GEMINI_APPS = 'https://gemini.google.com/apps';
