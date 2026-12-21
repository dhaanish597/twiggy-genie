import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface TwiggyMcpClientHandle {
  client: Client;
  callToolJson: <T = Record<string, unknown>>(
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<{ ok: boolean; data: T; rawText: string; isError: boolean }>;
  listToolNames: () => Promise<string[]>;
  close: () => Promise<void>;
}

/**
 * Connects to the real remote/loopback Streamable HTTP `/mcp` server using Bearer authentication.
 * Used identically by the Genie AI Agent, automated MCP integration tests, and external evaluators.
 */
export async function connectTwiggyMcpClient(params: {
  mcpUrl: string;
  bearerToken: string;
  clientName?: string;
}): Promise<TwiggyMcpClientHandle> {
  const client = new Client({
    name: params.clientName ?? "twiggy-genie-agent",
    version: "1.0.0",
  });

  const transport = new StreamableHTTPClientTransport(new URL(params.mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${params.bearerToken}`,
      },
    },
  });

  await client.connect(transport);

  return {
    client,
    async listToolNames() {
      const res = await client.listTools();
      return res.tools.map((t) => t.name);
    },
    async callToolJson<T = Record<string, unknown>>(
      name: string,
      args: Record<string, unknown> = {},
    ) {
      const res = await client.callTool({ name, arguments: args });
      const content = Array.isArray(res.content) ? res.content : [];
      const firstText = content.find(
        (c): c is { type: "text"; text: string } =>
          typeof c === "object" && c !== null && "type" in c && c.type === "text" && "text" in c,
      );
      const rawText = firstText?.text ?? "{}";
      let data: T;
      try {
        data = JSON.parse(rawText) as T;
      } catch {
        data = { text: rawText } as T;
      }
      const isError = Boolean(res.isError);
      return { ok: !isError, data, rawText, isError };
    },
    async close() {
      await client.close();
    },
  };
}
