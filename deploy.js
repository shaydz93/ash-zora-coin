#!/usr/bin/env node
const { execFileSync } = require('node:child_process');
const { createInterface } = require('node:readline/promises');
const { join } = require('node:path');
const { homedir } = require('node:os');
const { mnemonicToAccount } = require('viem/accounts');
const { createPublicClient, createWalletClient, http, isAddressEqual } = require('viem');
const { base } = require('viem/chains');
const { chainId, factory, execute, limits } = require('./guard');
const RPC_URL = process.env.RPC_URL || 'https://mainnet.base.org';
const ZORA_CREATE_API = 'https://api-sdk.zora.engineering/create/content';
const METADATA_URI = 'https://shaydz93.github.io/ash-zora-coin/coin-metadata.json';
const CREATOR = '0x0e73e40617b2e79Ba5Cd59a5a4c5a9235EaF590b';

const intent = {
  creator: CREATOR,
  name: 'ASH',
  symbol: 'ASH',
  metadata: { type: 'RAW_URI', uri: METADATA_URI },
  currency: 'ZORA',
  chainId: base.id,
  startingMarketCap: 'LOW',
  platformReferrer: '0x0000000000000000000000000000000000000000',
  payoutRecipientOverride: CREATOR,
};

function openSender() {
  const file = join(homedir(), '.openclaw', 'bin', 'vault-age-cred');
  const mnemonic = execFileSync(file, ['get-key', 'ash-wallet-plain', 'mnemonic'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000,
  }).trim();
  const account = mnemonicToAccount(mnemonic);
  if (!isAddressEqual(account.address, CREATOR)) throw new Error('Signer mismatch');
  const wallet = createWalletClient({ chain: base, transport: http(RPC_URL, { retryCount: 0 }), account });
  return request => wallet.sendTransaction({ ...request, account });
}
async function confirm(phrase, fees) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await prompt.question(`Maximum execution fee ${fees} wei, plus Base data fees. Type exactly:\n${phrase}\n> `);
  } finally {
    prompt.close();
  }
}
async function main(args) {
  if (args.length === 0 || (args.length === 1 && args[0] === '--dry-run')) {
    console.log(`Offline preview: ASH on Base ${chainId}, factory ${factory}, creator ${CREATOR}, one zero-value call. No simulation or send.`);
    return;
  }
  if (args.length !== 1 || args[0] !== '--broadcast' || !process.stdin.isTTY || !process.stdout.isTTY ||
      base.id !== chainId || new URL(RPC_URL).protocol !== 'https:') throw new Error('Invalid invocation');
  const cap = limits(process.env);
  const client = createPublicClient({ chain: base, transport: http(RPC_URL, { retryCount: 0 }) });
  if (await client.getChainId() !== chainId) throw new Error('Wrong chain');
  const response = await fetch(ZORA_CREATE_API, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(intent), redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Preparation failed');
  const { calls } = await response.json();
  await execute({ calls, intent, cap, client, confirm, openSender, report: console.log,
    poolHash: process.env.APPROVED_POOL_HASH });
}
if (require.main === module) {
  main(process.argv.slice(2)).catch(() => {
    console.error('Stopped. Check policy, chain and transaction history before any retry.');
    process.exitCode = 1;
  });
}
module.exports = { main };
