import { describe, expect, it } from "vitest";
import { getRequestId } from "./request-id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("getRequestId", () => {
  it("keeps a valid incoming id from a record", () => {
    expect(getRequestId({ "x-request-id": "abc12345.def-_6" })).toBe("abc12345.def-_6");
  });

  it("keeps a valid incoming id from a Headers instance", () => {
    expect(getRequestId(new Headers({ "x-request-id": "req_0000001" }))).toBe("req_0000001");
  });

  it("replaces an oversized id", () => {
    const id = getRequestId({ "x-request-id": "a".repeat(129) });
    expect(id).toMatch(UUID);
  });

  it("replaces an id with invalid characters or too short", () => {
    expect(getRequestId({ "x-request-id": "bad id!!" })).toMatch(UUID);
    expect(getRequestId({ "x-request-id": "short" })).toMatch(UUID);
  });

  it("generates an id when the header is absent", () => {
    expect(getRequestId({})).toMatch(UUID);
    expect(getRequestId(new Headers())).toMatch(UUID);
  });
});
