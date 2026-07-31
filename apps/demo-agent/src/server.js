import { createServer } from 'node:http';
import { readJsonBody, resolveEnv, sendJson } from '../../../packages/seller-sdk/src/index.js';
import { runAutonomousFlow } from '../../../packages/agent-sdk/src/index.js';

const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>KobotAI Stellar Bazaar Demo</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 0; background: #0b1020; color: #eef2ff; }
      .wrap { max-width: 980px; margin: 0 auto; padding: 32px 20px 64px; }
      h1 { margin-bottom: 8px; }
      h2 { margin-top: 0; }
      .muted { color: #b6c2ff; }
      .card { background: #141b34; border: 1px solid #2e3a69; border-radius: 16px; padding: 20px; margin-top: 20px; }
      input { width: 100%; padding: 12px 14px; border-radius: 10px; border: 1px solid #44518a; background: #0d1530; color: #eef2ff; }
      button { margin-top: 16px; padding: 12px 18px; border: 0; border-radius: 10px; background: #7c3aed; color: white; font-weight: 700; cursor: pointer; }
      .pill { display: inline-block; background: #1f2a4d; border: 1px solid #435083; padding: 6px 10px; border-radius: 999px; margin-right: 8px; }
      ol { padding-left: 20px; }
      a { color: #9bb6ff; word-break: break-all; }
      pre { background: #091022; padding: 14px; border-radius: 12px; overflow: auto; }
      .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .fact { background: #101733; border: 1px solid #29355f; border-radius: 12px; padding: 14px; }
      .label { color: #9fb0ff; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; }
      .value { font-size: 15px; margin-top: 6px; word-break: break-word; }
      @media (max-width: 720px) { .grid { grid-template-columns: 1fr; } }
    </style>
  </head>
  <body>
    <div class="wrap">
      <h1>KobotAI Stellar Bazaar Reviewer Demo</h1>
      <p class="muted">Search, discover, pay, verify, settle on Stellar testnet, and execute the protected resource.</p>

      <div class="card">
        <label for="query">Search query</label>
        <input id="query" value="Find an API that provides tomato prices in Lagos." />
        <div style="margin-top: 16px">
          <span class="pill">KobotAI Market Prices API</span>
          <span class="pill">0.01 USDC</span>
          <span class="pill">Stellar Testnet</span>
        </div>
        <button id="run">Run Autonomous Agent</button>
      </div>

      <div class="card">
        <h2>Transaction Verification View</h2>
        <div class="grid" id="facts">
          <div class="fact"><div class="label">Payment amount</div><div class="value" id="paymentAmount">Awaiting execution...</div></div>
          <div class="fact"><div class="label">Asset</div><div class="value" id="asset">Awaiting execution...</div></div>
          <div class="fact"><div class="label">Network</div><div class="value" id="network">Awaiting execution...</div></div>
          <div class="fact"><div class="label">Facilitator verification</div><div class="value" id="verificationStatus">Awaiting execution...</div></div>
          <div class="fact"><div class="label">Settlement status</div><div class="value" id="settlementStatus">Awaiting execution...</div></div>
          <div class="fact"><div class="label">Real transaction hash</div><div class="value" id="transactionHash">Awaiting execution...</div></div>
          <div class="fact"><div class="label">Explorer</div><div class="value" id="explorer">Awaiting execution...</div></div>
          <div class="fact"><div class="label">Testnet verification</div><div class="value" id="testnetVerification">Awaiting execution...</div></div>
        </div>
        <h3>Execution steps</h3>
        <ol id="steps"></ol>
        <h3>Paid resource response</h3>
        <pre id="payload">Awaiting execution...</pre>
      </div>
    </div>

    <script>
      const runButton = document.getElementById('run');
      const stepsElement = document.getElementById('steps');
      const payloadElement = document.getElementById('payload');
      const paymentAmountElement = document.getElementById('paymentAmount');
      const assetElement = document.getElementById('asset');
      const networkElement = document.getElementById('network');
      const verificationStatusElement = document.getElementById('verificationStatus');
      const settlementStatusElement = document.getElementById('settlementStatus');
      const transactionHashElement = document.getElementById('transactionHash');
      const explorerElement = document.getElementById('explorer');
      const testnetVerificationElement = document.getElementById('testnetVerification');

      function resetFacts() {
        paymentAmountElement.textContent = 'Running...';
        assetElement.textContent = 'Running...';
        networkElement.textContent = 'Running...';
        verificationStatusElement.textContent = 'Running...';
        settlementStatusElement.textContent = 'Running...';
        transactionHashElement.textContent = 'Running...';
        explorerElement.textContent = 'Running...';
        testnetVerificationElement.textContent = 'Running...';
      }

      runButton.addEventListener('click', async () => {
        runButton.disabled = true;
        stepsElement.innerHTML = '';
        payloadElement.textContent = 'Running...';
        resetFacts();

        try {
          const query = document.getElementById('query').value;
          const response = await fetch('/run', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ query, parameters: { product: 'tomatoes', location: 'lagos' } }),
          });
          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.message || 'Run failed');
          }

          for (const step of data.steps) {
            const li = document.createElement('li');
            li.textContent = step;
            stepsElement.appendChild(li);
          }

          paymentAmountElement.textContent = data.payment.amount;
          assetElement.textContent = data.payment.asset;
          networkElement.textContent = data.payment.network;
          verificationStatusElement.textContent = data.verificationStatus;
          settlementStatusElement.textContent = data.settlementStatus;
          transactionHashElement.textContent = data.transactionHash || 'not returned by seller';
          explorerElement.innerHTML = data.explorerUrl ? '<a href="' + data.explorerUrl + '" target="_blank" rel="noreferrer">View on Stellar Expert</a>' : 'seller-managed verification';
          testnetVerificationElement.textContent = data.transactionVerification ? (data.transactionVerification.exists ? 'confirmed on Stellar testnet' : 'not found') : 'seller-managed verification';
          payloadElement.textContent = JSON.stringify(data.result, null, 2);
        } catch (error) {
          payloadElement.textContent = error.message;
          verificationStatusElement.textContent = 'failed';
          settlementStatusElement.textContent = 'failed';
          testnetVerificationElement.textContent = 'failed';
        } finally {
          runButton.disabled = false;
        }
      });
    </script>
  </body>
</html>`;

export function createDemoAgentServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/healthz') {
        return sendJson(res, 200, { ok: true, service: 'demo-agent' });
      }

      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/run') {
        const body = await readJsonBody(req);
        const result = await runAutonomousFlow({
          query: body.query || 'Find an API that provides tomato prices in Lagos.',
          parameters: body.parameters || { product: 'tomatoes', location: 'lagos' },
          bazaarBaseUrl: env.bazaarBaseUrl,
          facilitatorBaseUrl: env.facilitatorBaseUrl,
          envOverrides: env,
        });

        return sendJson(res, 200, result);
      }

      return sendJson(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      return sendJson(res, 500, { error: 'INTERNAL_ERROR', message: error.message });
    }
  });
}

export async function startDemoAgentServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const server = createDemoAgentServer(env);
  await new Promise((resolve) => server.listen(env.demoAgentPort, '127.0.0.1', resolve));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startDemoAgentServer()
    .then(() => {
      const env = resolveEnv();
      console.log(`Demo agent UI listening on ${env.demoAgentBaseUrl}`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
