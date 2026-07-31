import { spawn } from 'node:child_process';

const processes = [
  ['bazaar', 'apps/bazaar/src/server.js'],
  ['facilitator', 'apps/facilitator/src/server.js'],
  ['kobotai-seller', 'apps/kobotai-seller/src/server.js'],
  ['demo-agent', 'apps/demo-agent/src/server.js'],
];

for (const [label, script] of processes) {
  const child = spawn(process.execPath, [script], {
    stdio: 'inherit',
    env: process.env,
  });

  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`${label} exited with code ${code}`);
      process.exitCode = code;
    }
  });
}

console.log('Started bazaar, facilitator, kobotai-seller, and demo-agent.');
console.log('Open http://127.0.0.1:4005 to view the reviewer UI.');
