import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "./logger";
import { timeServiceCall } from "./time-service-call";

function capture() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      for (const line of chunk.toString().split("\n")) {
        if (line.trim()) lines.push(JSON.parse(line));
      }
      cb();
    },
  });
  return { lines, destination };
}

describe("timeServiceCall", () => {
  it("logs one info line on success and returns the result", async () => {
    const { lines, destination } = capture();
    const logger = createLogger({ service: "test", destination });
    const result = await timeServiceCall(logger, { target: "stripe", op: "charge" }, async () => "ok-result");
    expect(result).toBe("ok-result");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 30, target: "stripe", op: "charge", ok: true });
    expect(typeof lines[0]?.ms).toBe("number");
  });

  it("logs one warn line on failure with error name only and rethrows", async () => {
    const { lines, destination } = capture();
    const logger = createLogger({ service: "test", destination });
    class BoomError extends Error {
      override name = "BoomError";
    }
    await expect(
      timeServiceCall(logger, { target: "db", op: "find" }, async () => {
        throw new BoomError("secret-message-value");
      }),
    ).rejects.toBeInstanceOf(BoomError);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 40, target: "db", op: "find", ok: false, error: "BoomError" });
  });

  it("never logs argument or result values", async () => {
    const { lines, destination } = capture();
    const logger = createLogger({ service: "test", destination });
    await timeServiceCall(logger, { target: "api", op: "lookup" }, async () => ({ marker: "RESULT-VALUE-XYZ" }));
    await timeServiceCall(logger, { target: "api", op: "lookup" }, async () => {
      throw new Error("ARG-VALUE-QWERTY");
    }).catch(() => undefined);
    const output = JSON.stringify(lines);
    expect(output).not.toContain("RESULT-VALUE-XYZ");
    expect(output).not.toContain("ARG-VALUE-QWERTY");
  });
});
