# ASH Base content coin
Node 24, npm 11. From this directory:
```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test --offline
node deploy.js
node deploy.js --dry-run
```
Both previews are offline intent summaries. Tests use fake clients and synthetic ABI fixtures. Neither requires a wallet. Keep both metadata JSON files and the portrait at their existing Pages paths.
## Live operation (irreversible; never in CI)
First reconcile any prior deployment. Independently verify the Base factory and ten-argument `deploy` ABI in pinned protocol-deployments 0.7.6, the creator, referral, metadata, and intended LOW ZORA pool parameters. Set `APPROVED_POOL_HASH` to the viem `keccak256` of those independently reviewed encoded pool bytes (0x hex). **Do not approve a hash merely because this tool displayed it.** Without a trusted hash, stop. Use a trusted HTTPS `RPC_URL` (defaults to Base mainnet). The existing vault-age-cred helper must be available to the operator.
Only after review, in an interactive terminal:
```sh
node deploy.js --broadcast
```
This requests live calldata. Only one zero-value direct factory deployment is supported; no smart wallets, hooks, buys or batches. The node must report 8453. The tool checks canonical arguments, simulates, estimates gas with 20% headroom and checks balance. Type the exact displayed chain, factory, value, count and calldata hash phrase to authorize. Only then is the local signer loaded and checked. Cancellation or mismatch stops submission.
Unsigned decimal environment ceilings: `MAX_CALLS=1`, `MAX_CALL_WEI=0`, `MAX_TOTAL_WEI=0` (aggregate attached value), `MAX_GAS=5000000`, `MAX_FEE_WEI=100000000000000` (aggregate execution gas times max fee). Raising ceilings cannot enable buys or batches. Base L1 data and other network surcharges are **not capped** by execution gas limits. Allow for those separately. Simulation cannot guarantee inclusion or success.
Record the submitted hash. Confirmation requires a successful matching receipt and factory CoinCreatedV4 event matching simulated coin and payout. A timeout, missing event, interruption or error can mean an already-submitted transaction. Never rerun until independently reconciling nonce, receipt and deployment history. No automatic resubmission or persistent recovery journal. A confirmed deployment cannot be undone here.
