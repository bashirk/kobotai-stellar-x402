import { createServer } from 'node:http';
import {
  defaultDemoResource,
  ensureDataFiles,
  extractSearchParams,
  getResourceById,
  listResources,
  readJsonBody,
  resolveEnv,
  searchResources,
  sendJson,
  upsertResource,
} from '../../../packages/seller-sdk/src/index.js';

export function createBazaarServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/healthz') {
        return sendJson(res, 200, { ok: true, service: 'bazaar' });
      }

      if (req.method === 'GET' && url.pathname === '/discovery/resources') {
        await ensureDataFiles(env);
        const id = url.searchParams.get('id');
        const limit = Number(url.searchParams.get('limit') || 20);
        const offset = Number(url.searchParams.get('offset') || 0);

        if (id) {
          const resource = await getResourceById(id, env);
          return sendJson(res, 200, {
            items: resource ? [resource] : [],
            pagination: { limit: 1, offset: 0 },
          });
        }

        const resources = await listResources(env);
        const items = resources.slice(offset, offset + limit).map((resource) => ({
          id: resource.id,
          type: resource.type,
          name: resource.name,
          description: resource.description,
          network: resource.network,
          asset: resource.asset,
          price: resource.price,
          url: resource.url,
          payTo: resource.payTo,
          metadata: resource.metadata,
        }));

        return sendJson(res, 200, {
          items,
          pagination: { limit, offset },
        });
      }

      if (req.method === 'GET' && url.pathname === '/discovery/search') {
        await ensureDataFiles(env);
        const query = url.searchParams.get('q') || '';
        const limit = Number(url.searchParams.get('limit') || 20);
        const offset = Number(url.searchParams.get('offset') || 0);

        const items = query ? await searchResources({ query, limit, offset }, env) : [];
        return sendJson(res, 200, {
          items,
          partialResults: false,
        });
      }

      if (req.method === 'POST' && url.pathname === '/internal/catalog') {
        const body = await readJsonBody(req);
        const result = await upsertResource(body.resource || body, env);

        if (!result.valid) {
          return sendJson(res, 400, result);
        }

        return sendJson(res, 201, { ok: true, resource: result.resource });
      }

      return sendJson(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      return sendJson(res, 500, { error: 'INTERNAL_ERROR', message: error.message });
    }
  });

  return server;
}

export async function startBazaarServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  await ensureDataFiles(env);
  await upsertResource(defaultDemoResource(env), env);

  const server = createBazaarServer(env);
  await new Promise((resolve) => server.listen(env.bazaarPort, '127.0.0.1', resolve));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startBazaarServer()
    .then(() => {
      const env = resolveEnv();
      console.log(`Bazaar listening on ${env.bazaarBaseUrl}`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
