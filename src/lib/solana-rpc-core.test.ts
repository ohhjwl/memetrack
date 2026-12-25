import assert from "node:assert/strict";
import { test } from "node:test";
import { alreadyProcessed, isFinalRpcError, parseRelayCall, RELAY_MAX_BODY, rpcErrorText, signatureOf } from "./solana-rpc-core.ts";
import { explainSwapError } from "./swap-core.ts";

test("the relay takes one known call and nothing else", () => {
  assert.deepEqual(parseRelayCall('{"jsonrpc":"2.0","id":1,"method":"getBalance","params":["abc"]}'), { method: "getBalance", params: ["abc"] });
  assert.deepEqual(parseRelayCall('{"method":"getEpochInfo"}'), { method: "getEpochInfo", params: [] });
  assert.equal(parseRelayCall('{"method":"getProgramAccounts","params":["abc"]}'), null);
  assert.equal(parseRelayCall('[{"method":"getBalance","params":[]}]'), null, "no batches");
  assert.equal(parseRelayCall('{"method":"getBalance","params":{"a":1}}'), null);
  assert.equal(parseRelayCall("null"), null);
  assert.equal(parseRelayCall("not json"), null);
  assert.equal(parseRelayCall(JSON.stringify({ method: "getBalance", params: ["x".repeat(RELAY_MAX_BODY)] })), null);
});

test("only errors about the request itself stop the search for another server", () => {
  assert.equal(isFinalRpcError({ code: -32002, message: "Transaction simulation failed" }), true);
  assert.equal(isFinalRpcError({ code: -32602 }), true);
  assert.equal(isFinalRpcError({ code: 403, message: "Access forbidden" }), false);
  assert.equal(isFinalRpcError({ code: 410, message: "disabled" }), false);
  assert.equal(isFinalRpcError({ code: -32005, message: "Node is behind" }), false);
  assert.equal(isFinalRpcError(undefined), false);
});

test("a transaction Solana already has is recognised", () => {
  assert.equal(alreadyProcessed({ code: -32002, data: { err: "AlreadyProcessed" } }), true);
  assert.equal(alreadyProcessed({ message: "Transaction simulation failed: This transaction has already been processed" }), true);
  assert.equal(alreadyProcessed({ code: -32002, message: "Transaction simulation failed" }), false);
});

test("swap errors stay readable when a server only sends the code", () => {
  const slip = rpcErrorText({ code: -32002, message: "Transaction simulation failed", data: { err: { InstructionError: [3, { Custom: 6001 }] }, logs: ["Program x failed"] } });
  assert.equal(explainSwapError("send", new Error(slip)).fix, "slippage");
  const old = rpcErrorText({ code: -32002, message: "Transaction simulation failed", data: { err: "BlockhashNotFound" } });
  assert.equal(explainSwapError("send", new Error(old)).fix, "priority");
  const poor = rpcErrorText({ message: "Transaction simulation failed", data: { err: { InstructionError: [2, { Custom: 1 }] }, logs: ["Transfer: insufficient lamports 5, need 9"] } });
  assert.equal(explainSwapError("send", new Error(poor)).fix, "sol");
});

test("signatureOf reads the first signature in base58", () => {
  const tx = new Uint8Array(200);
  tx[0] = 1;
  assert.equal(signatureOf(tx), null, "not signed yet");
  tx[64] = 58;
  assert.equal(signatureOf(tx), `${"1".repeat(63)}21`);
  assert.equal(signatureOf(new Uint8Array(10)), null);
});
