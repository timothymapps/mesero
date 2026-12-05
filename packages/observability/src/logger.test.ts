import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "./logger";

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

describe("createLogger redaction", () => {
  it("censors phone at top level and nested 2-3 levels", () => {
    const { lines, destination } = capture();
    const logger = createLogger({ service: "test", destination });
    logger.info({
      phone: "787-555-0100",
      a: { phone: "787-555-0101" },
      a2: { b: { phone: "787-555-0102" } },
      x: { y: { z: { phone: "787-555-0103" } } },
    });
    expect(lines[0]).toMatchObject({
      phone: "[Redacted]",
      a: { phone: "[Redacted]" },
      a2: { b: { phone: "[Redacted]" } },
      x: { y: { z: { phone: "[Redacted]" } } },
    });
    expect(JSON.stringify(lines)).not.toContain("787-555");
  });

  it("censors email, token and authorization headers", () => {
    const { lines, destination } = capture();
    const logger = createLogger({ service: "test", destination });
    logger.info({
      email: "person@example.com",
      session: { token: "tok-123" },
      req: { headers: { authorization: "Bearer abc", cookie: "sid=1" } },
    });
    expect(lines[0]).toMatchObject({
      email: "[Redacted]",
      session: { token: "[Redacted]" },
      req: { headers: { authorization: "[Redacted]", cookie: "[Redacted]" } },
    });
    expect(JSON.stringify(lines)).not.toContain("tok-123");
  });

  it("censors a restaurant's address and pin (T1500)", () => {
    const { lines, destination } = capture();
    const logger = createLogger({ service: "test", destination });
    logger.info({
      restaurant: { addressLine: "Calle Luna 12", addressLine2: "Local 3", zipCode: "00901", latitude: 18.4655, longitude: -66.1057 },
    });
    expect(lines[0]).toMatchObject({
      restaurant: {
        addressLine: "[Redacted]",
        addressLine2: "[Redacted]",
        zipCode: "[Redacted]",
        latitude: "[Redacted]",
        longitude: "[Redacted]",
      },
    });
    expect(JSON.stringify(lines)).not.toMatch(/Calle Luna|00901|18\.4655|66\.1057/);
  });

  it("leaves normal fields untouched and sets base service and ISO time", () => {
    const { lines, destination } = capture();
    const logger = createLogger({ service: "web", destination });
    logger.info({ restaurant: "Casa", count: 3 });
    expect(lines[0]).toMatchObject({ restaurant: "Casa", count: 3, service: "web" });
    const line = lines[0] ?? {};
    expect(typeof line.time).toBe("string");
    expect(new Date(String(line.time)).toISOString()).toBe(line.time);
  });
});
