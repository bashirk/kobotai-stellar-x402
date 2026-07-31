import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Keypair } from '@stellar/stellar-sdk';
import {
  ensureUsdcTrustline,
  fundWithFriendbot,
  getAccountBalances,
  resolveEnv,
} from '../packages/seller-sdk/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function generateIfMissing(secret) {
  if (secret) {
    return Keypair.fromSecret(secret);
  }

  return Keypair.random();
}

async function ensureFunded(label, publicKey) {
  try {
    await fundWithFriendbot(publicKey);
    console.log(`[friendbot] funded ${label}: ${publicKey}`);
  } catch (error) {
    const message = String(error.message || error);
    if (message.includes('account already exists') || message.includes('createAccountAlreadyExist')) {
      console.log(`[friendbot] already funded ${label}: ${publicKey}`);
      return;
    }

    throw error;
  }
}

async function main() {
  const env = resolveEnv();

  const seller = generateIfMissing(env.sellerWalletSecret);
  const buyer = generateIfMissing(env.buyerWalletSecret);
  const facilitatorSettlement = generateIfMissing(env.facilitatorSettlementSecret);
  const facilitatorFeeBump = generateIfMissing(env.facilitatorFeeBumpSecret || env.facilitatorSettlementSecret);

  const envFile = [
    `SELLER_WALLET_SECRET=${seller.secret()}`,
    `SELLER_WALLET_ID=${seller.publicKey()}`,
    `BUYER_WALLET_SECRET=${buyer.secret()}`,
    `BUYER_WALLET_ID=${buyer.publicKey()}`,
    `FACILITATOR_SETTLEMENT_SECRET=${facilitatorSettlement.secret()}`,
    `FACILITATOR_SETTLEMENT_ID=${facilitatorSettlement.publicKey()}`,
    `FACILITATOR_FEE_BUMP_SECRET=${facilitatorFeeBump.secret()}`,
    `FACILITATOR_FEE_BUMP_ID=${facilitatorFeeBump.publicKey()}`,
  ].join('\n');

  const outputPath = path.join(repoRoot, '.tmp', 'generated-testnet-wallets.env');
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, `${envFile}\n`, 'utf8');

  await ensureFunded('seller', seller.publicKey());
  await ensureFunded('buyer', buyer.publicKey());
  await ensureFunded('facilitator settlement', facilitatorSettlement.publicKey());
  await ensureFunded('facilitator fee bump', facilitatorFeeBump.publicKey());

  await ensureUsdcTrustline(seller.secret(), env);
  await ensureUsdcTrustline(buyer.secret(), env);

  const [sellerBalances, buyerBalances] = await Promise.all([
    getAccountBalances(seller.publicKey(), env),
    getAccountBalances(buyer.publicKey(), env),
  ]);

  console.log('\nGenerated wallet env written to:');
  console.log(outputPath);
  console.log('\nCopy these values into your local .env before running the demo:');
  console.log(envFile);

  console.log('\nCurrent seller balances:');
  console.log(JSON.stringify(sellerBalances, null, 2));
  console.log('\nCurrent buyer balances:');
  console.log(JSON.stringify(buyerBalances, null, 2));

  console.log('\nManual step still required:');
  console.log(`- Request Stellar Testnet USDC for the buyer wallet from https://faucet.circle.com using ${buyer.publicKey()}`);
  console.log('- Optional: request USDC for the seller wallet too if you want to test return transfers independently.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
