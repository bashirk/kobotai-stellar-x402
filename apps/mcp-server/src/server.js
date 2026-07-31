import { searchBazaar, getResource, payAndCall } from '../../../packages/agent-sdk/src/index.js';
import { resolveEnv } from '../../../packages/seller-sdk/src/index.js';

function createTools(env) {
  return {
    search_bazaar: {
      description: 'Query Bazaar /discovery/search and return matching paid resources.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Natural language query describing required data/service.' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      handler: async (args) => {
        if (!args || typeof args.query !== 'string' || !args.query.trim()) {
          return {
            isError: true,
            content: [{ type: 'text', text: 'query is required' }],
            structuredContent: { reason: 'INVALID_QUERY' },
          };
        }

        const result = await searchBazaar(args.query, { bazaarBaseUrl: env.bazaarBaseUrl, limit: 10 });
        return {
          content: [{ type: 'text', text: `Found ${result.items.length} resources for "${args.query}".` }],
          structuredContent: result,
        };
      },
    },
    pay_and_call: {
      description: 'Resolve resource -> call API -> receive 402 -> sign payment -> verify -> settle -> retry -> return final payload.',
      inputSchema: {
        type: 'object',
        properties: {
          resourceId: { type: 'string' },
          parameters: { type: 'object' },
        },
        required: ['resourceId', 'parameters'],
        additionalProperties: false,
      },
      handler: async (args) => {
        if (!args || typeof args.resourceId !== 'string' || typeof args.parameters !== 'object' || args.parameters === null) {
          return {
            isError: true,
            content: [{ type: 'text', text: 'resourceId and parameters are required' }],
            structuredContent: { reason: 'INVALID_ARGUMENTS' },
          };
        }

        const resource = await getResource(args.resourceId, { bazaarBaseUrl: env.bazaarBaseUrl });
        if (!resource) {
          return {
            isError: true,
            content: [{ type: 'text', text: `Resource ${args.resourceId} not found.` }],
            structuredContent: { reason: 'RESOURCE_NOT_FOUND' },
          };
        }

        const result = await payAndCall({
          resource,
          parameters: args.parameters,
          facilitatorBaseUrl: env.facilitatorBaseUrl,
          envOverrides: env,
        });

        return {
          content: [{ type: 'text', text: `Payment settled and resource ${args.resourceId} executed successfully.` }],
          structuredContent: {
            resource,
            payment: result.payment,
            steps: result.steps,
            verification: result.verification,
            settlement: result.settlement,
            transactionVerification: result.transactionVerification,
            result: result.result,
          },
        };
      },
    },
  };
}

export function createMcpRuntime(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const tools = createTools(env);

  async function handleRequest(message) {
    if (message.method === 'initialize') {
      return {
        protocolVersion: '2024-11-05',
        serverInfo: {
          name: 'stellar-x402-bazaar-mcp',
          version: '0.1.0',
        },
        capabilities: {
          tools: { listChanged: false },
        },
      };
    }

    if (message.method === 'tools/list') {
      return {
        tools: Object.entries(tools).map(([name, tool]) => ({
          name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      };
    }

    if (message.method === 'tools/call') {
      const { name, arguments: args } = message.params || {};
      const tool = tools[name];
      if (!tool) {
        throw createJsonRpcError(-32601, `Unknown tool: ${name}`);
      }
      return tool.handler(args);
    }

    if (message.method === 'notifications/initialized') {
      return null;
    }

    throw createJsonRpcError(-32601, `Method not found: ${message.method}`);
  }

  return { env, tools, handleRequest };
}

function createJsonRpcError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function encodeMessage(message) {
  const body = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
}

function writeMessage(message) {
  process.stdout.write(encodeMessage(message));
}

export async function startMcpServer(envOverrides = {}) {
  const runtime = createMcpRuntime(envOverrides);
  let buffer = Buffer.alloc(0);

  process.stdin.on('data', async (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    await drainBuffer(runtime);
  });

  async function drainBuffer(innerRuntime) {
    while (true) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;

      const headerText = buffer.slice(0, headerEnd).toString('utf8');
      const match = headerText.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        buffer = Buffer.alloc(0);
        writeMessage({ jsonrpc: '2.0', error: { code: -32700, message: 'Missing Content-Length header' }, id: null });
        return;
      }

      const contentLength = Number(match[1]);
      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + contentLength;
      if (buffer.length < bodyEnd) return;

      const bodyText = buffer.slice(bodyStart, bodyEnd).toString('utf8');
      buffer = buffer.slice(bodyEnd);

      let message;
      try {
        message = JSON.parse(bodyText);
      } catch {
        writeMessage({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null });
        continue;
      }

      const isNotification = message.id === undefined || message.id === null;
      try {
        const result = await innerRuntime.handleRequest(message);
        if (!isNotification && result !== null) {
          writeMessage({ jsonrpc: '2.0', id: message.id, result });
        }
      } catch (error) {
        if (!isNotification) {
          writeMessage({
            jsonrpc: '2.0',
            id: message.id,
            error: {
              code: error.code || -32603,
              message: error.message || 'Internal error',
            },
          });
        }
      }
    }
  }

  process.stdin.resume();
  return runtime;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startMcpServer().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
