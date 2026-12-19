import { describe, expect, it } from 'vitest';
import { destination } from './oauthConsent';

describe('destination', () => {
  it('names known assistants by their address', () => {
    expect(destination('https://claude.ai/api/mcp/auth_callback')).toEqual({ kind: 'known', name: 'Claude', host: 'claude.ai' });
    expect(destination('https://chatgpt.com/connector_platform_oauth_redirect')).toEqual({
      kind: 'known',
      name: 'ChatGPT',
      host: 'chatgpt.com',
    });
  });

  it('does not trust a look-alike address or plain http', () => {
    expect(destination('https://claude.ai.evil.example/cb')).toEqual({ kind: 'unknown', host: 'claude.ai.evil.example' });
    expect(destination('https://notclaude.ai/cb').kind).toBe('unknown');
    expect(destination('http://claude.ai/cb').kind).toBe('unknown');
  });

  it('tells a program on this computer apart', () => {
    expect(destination('http://localhost:33418/callback')).toEqual({ kind: 'local', host: 'localhost:33418' });
    expect(destination('http://127.0.0.1:5000/cb').kind).toBe('local');
  });

  it('keeps an address it cannot read as unknown', () => {
    expect(destination('not a url')).toEqual({ kind: 'unknown', host: 'not a url' });
  });
});
