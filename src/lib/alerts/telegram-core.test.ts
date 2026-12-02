import { test } from "node:test";
import assert from "node:assert/strict";
import { isGoneChatError, parseBotCommand } from "./telegram-core.ts";

test("start with a code links", () => {
  assert.deepEqual(parseBotCommand("/start ABCdef123456"), { kind: "link", code: "abcdef123456" });
  assert.deepEqual(parseBotCommand("/start@MemeTrackBot abcdef123456"), { kind: "link", code: "abcdef123456" });
});

test("start without a code resumes", () => {
  assert.deepEqual(parseBotCommand("/start"), { kind: "resume" });
  assert.deepEqual(parseBotCommand("/start x"), { kind: "resume" });
});

test("stop, resume, status, help", () => {
  assert.deepEqual(parseBotCommand("/stop"), { kind: "stop" });
  assert.deepEqual(parseBotCommand("/pause"), { kind: "stop" });
  assert.deepEqual(parseBotCommand("/resume"), { kind: "resume" });
  assert.deepEqual(parseBotCommand(" /STATUS "), { kind: "status" });
  assert.deepEqual(parseBotCommand("/help@MemeTrackBot"), { kind: "help" });
});

test("ordinary text and unknown commands are ignored", () => {
  assert.equal(parseBotCommand("hello"), null);
  assert.equal(parseBotCommand("/buy wif"), null);
  assert.equal(parseBotCommand(""), null);
  assert.equal(parseBotCommand(undefined), null);
});

test("gone chats are recognised", () => {
  assert.equal(isGoneChatError("Forbidden: bot was blocked by the user"), true);
  assert.equal(isGoneChatError("Bad Request: chat not found"), true);
  assert.equal(isGoneChatError("Too Many Requests: retry after 3"), false);
});
