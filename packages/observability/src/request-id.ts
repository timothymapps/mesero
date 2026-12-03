import { randomUUID } from "node:crypto";

export const REQUEST_ID_HEADER = "x-request-id";

const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

export type HeadersLike = Headers | Record<string, string | undefined>;

function readHeader(headers: HeadersLike, name: string): string | undefined {
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? undefined;
  }
  const record = headers as Record<string, string | undefined>;
  return record[name] ?? record[name.toLowerCase()];
}

/** Returns the incoming x-request-id when valid, otherwise a new UUID. */
export function getRequestId(headers: HeadersLike): string {
  const incoming = readHeader(headers, REQUEST_ID_HEADER);
  if (incoming !== undefined && VALID_REQUEST_ID.test(incoming)) {
    return incoming;
  }
  return randomUUID();
}
