import { describe, expect, it } from 'vitest';
import { claudeInstallLink, mcpUrl } from './assistants';

const BASE = 'https://wtyzzpbiqfnuxhxmxrtk.supabase.co';

describe('assistants', () => {
  it('builds the MCP address', () => {
    expect(mcpUrl(BASE)).toBe(`${BASE}/functions/v1/mcp`);
    expect(mcpUrl(`${BASE}/`)).toBe(`${BASE}/functions/v1/mcp`);
  });

  it("builds Claude's install link with the address percent-encoded", () => {
    expect(claudeInstallLink(BASE)).toBe(
      'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=%D7%9E%D7%A9%D7%9E%D7%A8%D7%95%D7%AA' +
        '&connectorUrl=https%3A%2F%2Fwtyzzpbiqfnuxhxmxrtk.supabase.co%2Ffunctions%2Fv1%2Fmcp',
    );
  });
});
