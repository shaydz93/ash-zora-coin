const { coinFactoryABI, coinFactoryAddress } = require('@zoralabs/protocol-deployments');
const {
  decodeFunctionResult, decodeFunctionData, encodeFunctionData, isAddressEqual, keccak256,
  parseEventLogs, toFunctionSelector, zeroAddress,
} = require('viem');
const chainId = 8453;
const factory = coinFactoryAddress[chainId];
const abi = coinFactoryABI.filter(item => item.name === 'deploy' &&
  item.inputs.length === 10 && item.inputs[9].name === 'coinSalt');
function check(ok) {
  if (!ok) throw new Error('Safety check failed');
}
function amount(value) {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value));
  return BigInt(value);
}
function limits(env) {
  return {
    count: amount(env.MAX_CALLS ?? '1'),
    each: amount(env.MAX_CALL_WEI ?? '0'),
    total: amount(env.MAX_TOTAL_WEI ?? '0'),
    gas: amount(env.MAX_GAS ?? '5000000'),
    fee: amount(env.MAX_FEE_WEI ?? '100000000000000'),
  };
}
function plan(calls, intent, cap) {
  check(Array.isArray(calls) && calls.length && calls.length <= cap.count);
  let total = 0n;
  const requests = calls.map(({ to, data, value, chainId: network = chainId }) => {
    check(network === chainId && isAddressEqual(to, factory));
    check(typeof data === 'string' && /^0x[0-9a-f]+$/i.test(data) && data.length <= 65538);
    check(data.slice(0, 10) === toFunctionSelector(abi[0]));
    const { args } = decodeFunctionData({ abi, data });
    check(encodeFunctionData({ abi, functionName: 'deploy', args }) === data);
    const [recipient, owners, uri, name, symbol, pool, referral, hook, extra] = args;
    check(isAddressEqual(recipient, intent.creator) && owners.length === 1 &&
      isAddressEqual(owners[0], intent.creator) && uri === intent.metadata.uri &&
      name === intent.name && symbol === intent.symbol && isAddressEqual(referral, intent.platformReferrer));
    check(hook === zeroAddress && extra === '0x' && pool !== '0x');
    const wei = amount(value);
    total += wei;
    check(wei <= cap.each && total <= cap.total);
    return { to: factory, data, value: wei, account: intent.creator, poolHash: keccak256(pool) };
  });
  return { requests, total };
}
async function execute({ calls, intent, cap, client, confirm, openSender, report, poolHash }) {
  const { requests, total } = plan(calls, intent, cap);
  // Direct EOA content creation has no buy and exactly one deployment.
  check(intent.chainId === chainId && requests.length === 1 && total === 0n);
  const verifyChain = async () => check(await client.getChainId() === chainId);
  await verifyChain();
  const prepared = [];
  let fees = 0n;
  for (const { poolHash: actual, ...request } of requests) {
    report(`Pool hash ${actual}`);
    check(actual === poolHash);
    const simulation = await client.call(request);
    const [coin] = decodeFunctionResult({ abi, functionName: 'deploy', data: simulation.data });
    check(coin !== zeroAddress);
    const estimate = await client.estimateGas(request);
    const gas = estimate * 12n / 10n;
    const { maxFeePerGas, maxPriorityFeePerGas } = await client.estimateFeesPerGas();
    check(estimate >= 21000n && gas <= cap.gas && maxFeePerGas > 0n &&
      maxPriorityFeePerGas >= 0n && maxPriorityFeePerGas <= maxFeePerGas);
    fees += gas * maxFeePerGas;
    check(fees <= cap.fee);
    prepared.push({ coin, ...request, gas, maxFeePerGas, maxPriorityFeePerGas });
  }
  check(await client.getBalance({ address: intent.creator }) >= total + fees);
  const phrase = `BASE ${chainId} ${factory} ${total} wei ${prepared.length} calls ${keccak256(prepared[0].data)}`;
  check(await confirm(phrase, fees) === phrase);
  await verifyChain();
  const send = openSender();
  await submit(prepared, client, send, report);
}
async function submit(requests, client, send, report) {
  let completed = 0;
  try {
    for (const request of requests) {
      const { coin, ...tx } = request;
      const hash = await send(tx);
      check(/^0x[0-9a-f]{64}$/i.test(hash));
      report(`Submitted ${hash}`);
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120000, retryCount: 0 });
      check(receipt.transactionHash === hash && receipt.status === 'success');
      const events = parseEventLogs({ abi: coinFactoryABI, eventName: 'CoinCreatedV4',
        logs: receipt.logs.filter(log => isAddressEqual(log.address, factory)) });
      check(events.length === 1 && isAddressEqual(events[0].args.coin, coin) && isAddressEqual(events[0].args.payoutRecipient, request.account));
      report(`Confirmed ${hash} coin ${events[0].args.coin}`);
      completed++;
    }
  } catch {
    report(`Confirmed ${completed}; failed or uncertain call ${completed + 1}; unsent ${requests.length - completed - 1}`);
    throw new Error('Stop and reconcile');
  }
}
module.exports = { abi, chainId, factory, limits, execute, submit };
