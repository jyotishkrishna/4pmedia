import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureVisitorId,
  newVisitorId,
  readVisitorCookie,
} from "../src/services/adVisitor.service.js";

function mockRes() {
  const cookies = {};
  return {
    cookies,
    cookie(name, value, options) {
      cookies[name] = { value, options };
    },
  };
}

test("a first-time visitor receives a stable 4p_vid cookie", () => {
  const res = mockRes();
  const id = ensureVisitorId({ cookies: {} }, res);
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.equal(res.cookies["4p_vid"].value, id);
  assert.equal(res.cookies["4p_vid"].options.httpOnly, true);
});

test("an existing valid visitor cookie is reused and not reissued", () => {
  const existing = newVisitorId();
  const res = mockRes();
  const id = ensureVisitorId({ cookies: { "4p_vid": existing } }, res);
  assert.equal(id, existing);
  assert.deepEqual(res.cookies, {});
});

test("malformed visitor cookies are ignored and replaced", () => {
  const res = mockRes();
  const id = ensureVisitorId({ cookies: { "4p_vid": "not-a-valid-id" } }, res);
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.notEqual(id, "not-a-valid-id");
  assert.equal(res.cookies["4p_vid"].value, id);
});

test("readVisitorCookie only accepts hex ids of the expected length", () => {
  assert.equal(readVisitorCookie({ cookies: {} }), null);
  assert.equal(readVisitorCookie({}), null);
  assert.equal(readVisitorCookie({ cookies: { "4p_vid": "ABC" } }), null);
  const valid = "a".repeat(32);
  assert.equal(readVisitorCookie({ cookies: { "4p_vid": valid } }), valid);
});
