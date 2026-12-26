const test = require('node:test');
const assert = require('node:assert/strict');
const { encodeFunctionData, encodeFunctionResult, encodeEventTopics, encodeAbiParameters,
  zeroAddress, zeroHash, keccak256 } = require('viem');
const { coinFactoryABI } = require('@zoralabs/protocol-deployments');
const { abi, factory, limits, execute, submit } = require('./guard');
const { main } = require('./deploy');
const creator = `0x${'11'.repeat(20)}`;
const coin = `0x${'22'.repeat(20)}`;
const pool = '0xabcd';
const intent = { creator, chainId: 8453, metadata: { uri: 'fixture' }, name: 'ASH', symbol: 'ASH', platformReferrer: zeroAddress };
const args = [creator, [creator], 'fixture', 'ASH', 'ASH', pool, zeroAddress, zeroAddress, '0x', zeroHash];
const data = encodeFunctionData({ abi, functionName: 'deploy', args });
const event = coinFactoryABI.find(item => item.name === 'CoinCreatedV4');
const log = {
  address: factory,
  topics: encodeEventTopics({ abi: [event], eventName: event.name,
    args: { caller: creator, payoutRecipient: creator, platformReferrer: zeroAddress } }),
  data: encodeAbiParameters(event.inputs.filter(i => !i.indexed),
    [zeroAddress, 'fixture', 'ASH', 'ASH', coin, [zeroAddress, zeroAddress, 0, 1, zeroAddress], zeroHash, 'test']),
};
function fixture() {
  const state = { opened: 0, sent: 0, messages: [] };
  return {
    state, intent, calls: [{ to: factory, data, value: '0' }], cap: limits({}), poolHash: keccak256(pool),
    client: {
      getChainId: async () => 8453,
      call: async () => ({ data: encodeFunctionResult({ abi, functionName: 'deploy', result: [coin, '0x'] }) }),
      estimateGas: async () => 100000n,
      estimateFeesPerGas: async () => ({ maxFeePerGas: 10n, maxPriorityFeePerGas: 1n }),
      getBalance: async () => 10000000n,
      waitForTransactionReceipt: async () => ({ status: 'success', transactionHash: zeroHash, logs: [log] }),
    },
    confirm: async phrase => phrase,
    openSender() {
      state.opened++;
      return async () => { state.sent++; return zeroHash; };
    },
    report: message => state.messages.push(message),
  };
}
test('offline defaults and unknown argument rejection', async t => {
  t.mock.method(console, 'log', () => {});
  await main([]);
  await main(['--dry-run']);
  await assert.rejects(main(['--bro adcast']));
  await assert.rejects(main(['--broadcast', '--dry-run']));
});
for (const [name, change] of Object.entries({
  cancelled: f => { f.confirm = async () => ''; },
  wrongChain: f => { f.client.getChainId = async () => 1; },
  changedChain: f => { f.confirm = async p => { f.client.getChainId = async () => 1; return p; }; },
  target: f => { f.calls[0].to = creator; },
  selector: f => { f.calls[0].data = '0xdeadbeef'; },
  trailing: f => { f.calls[0].data += '00'; },
  pool: f => { f.poolHash = undefined; },
  count: f => { f.calls.push(f.calls[0]); },
  each: f => { f.calls[0].value = '1'; f.cap.total = 2n; },
  total: f => { f.calls[0].value = '1'; f.cap.each = 2n; },
  negative: f => { f.calls[0].value = '-1'; },
  revert: f => { f.client.call = async () => { throw Error(); }; },
  gas: f => { f.client.estimateGas = async () => 9000000n; },
  fee: f => { f.cap.fee = 0n; },
})) {
  test(`no signer or send: ${name}`, async () => {
    const f = fixture();
    change(f);
    await assert.rejects(execute(f));
    assert.equal(f.state.opened, 0);
    assert.equal(f.state.sent, 0);
  });
}
test('exact approval and verified creation', async () => {
  const f = fixture();
  f.confirm = async phrase => {
    assert.equal(phrase, `BASE 8453 ${factory} 0 wei 1 calls ${keccak256(data)}`);
    return phrase;
  };
  await execute(f);
  assert.equal(f.state.sent, 1);
  assert.match(f.state.messages.at(-1), /^Confirmed /);
});
test('failed receipt stops sequence without retry', async () => {
  const f = fixture();
  f.client.waitForTransactionReceipt = async () => ({ status: 'reverted', transactionHash: zeroHash });
  await assert.rejects(submit([{}, {}], f.client, f.openSender(), f.report));
  assert.equal(f.state.sent, 1);
  assert.match(f.state.messages.at(-1), /uncertain call 1; unsent 1/);
});
