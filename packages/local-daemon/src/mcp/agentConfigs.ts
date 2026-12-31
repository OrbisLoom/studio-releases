import type { AgentSetupSnippet } from '@orbisloom/studio-protocol';

export function buildAgentSetupSnippets(opts: {
  mcpHttpUrl: string;
  mcpStdioBin: string;
}): AgentSetupSnippet[] {
  const httpConfig = {
    mcpServers: {
      'orbisloom-studio': {
        url: opts.mcpHttpUrl,
      },
    },
  };

  const stdioConfig = {
    mcpServers: {
      'orbisloom-studio': {
        command: 'node',
        args: [opts.mcpStdioBin],
      },
    },
  };

  return [
    {
      tool: 'claude-code',
      displayName: 'Claude Code',
      transport: 'http',
      configPathHint: '~/.claude.json or project .mcp.json',
      commandSnippet: `claude mcp add --transport http orbisloom-studio ${opts.mcpHttpUrl}`,
      jsonSnippet: JSON.stringify(httpConfig, null, 2),
    },
    {
      tool: 'codex',
      displayName: 'Codex CLI',
      transport: 'http',
      configPathHint: '~/.codex/config.toml',
      commandSnippet: `codex mcp add orbisloom-studio --url ${opts.mcpHttpUrl}`,
      jsonSnippet: `[mcp_servers.orbisloom-studio]\nurl = "${opts.mcpHttpUrl}"`,
    },
    {
      tool: 'antigravity',
      displayName: 'Antigravity (agy)',
      transport: 'stdio',
      configPathHint: '~/.gemini/antigravity/mcp_config.json',
      commandSnippet: `node "${opts.mcpStdioBin}"`,
      jsonSnippet: JSON.stringify(stdioConfig, null, 2),
    },
  ];
}
