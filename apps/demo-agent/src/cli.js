import { resolveEnv } from '../../../packages/seller-sdk/src/index.js';
import { runAutonomousFlow } from '../../../packages/agent-sdk/src/index.js';

function parseArgs(argv) {
  const entries = argv.slice(2);
  const values = {};

  for (const entry of entries) {
    const [key, value] = entry.split('=');
    if (key.startsWith('--')) {
      values[key.slice(2)] = value || 'true';
    }
  }

  return values;
}

async function main() {
  const env = resolveEnv();
  const args = parseArgs(process.argv);
  const query = args.query || 'Find an API that provides tomato prices in Lagos.';
  const product = args.product || 'tomatoes';
  const location = args.location || 'lagos';

  const result = await runAutonomousFlow({
    query,
    parameters: { product, location },
    bazaarBaseUrl: env.bazaarBaseUrl,
    facilitatorBaseUrl: env.facilitatorBaseUrl,
    envOverrides: env,
  });

  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
