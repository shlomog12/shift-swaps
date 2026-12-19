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
