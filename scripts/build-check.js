const modules = [
  '../packages/seller-sdk/src/index.js',
  '../packages/agent-sdk/src/index.js',
  '../apps/bazaar/src/server.js',
  '../apps/facilitator/src/server.js',
  '../apps/kobotai-seller/src/server.js',
  '../apps/demo-agent/src/server.js',
  '../apps/mcp-server/src/server.js',
];

for (const modulePath of modules) {
  await import(new URL(modulePath, import.meta.url));
}

console.log('Build check passed: all entrypoints imported successfully.');
