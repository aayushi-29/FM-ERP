import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSentryEnvelope,
  isErrorAlertsEnabled,
  parseSentryDsn,
  reportError,
  stackToFrames,
} from "@/lib/monitoring/error-alerts";

const DSN = "https://abc123publickey@o4501.ingest.us.sentry.io/4506789";

describe("parseSentryDsn", () => {
  it("reads a normal Sentry DSN", () => {
    expect(parseSentryDsn(DSN)).toEqual({
      endpoint: "https://o4501.ingest.us.sentry.io/api/4506789/envelope/",
      publicKey: "abc123publickey",
      dsn: DSN,
    });
  });

  it("refuses missing, malformed and non-https values", () => {
    expect(parseSentryDsn(undefined)).toBeNull();
    expect(parseSentryDsn("")).toBeNull();
    expect(parseSentryDsn("not a url")).toBeNull();
    expect(parseSentryDsn("http://key@o1.ingest.sentry.io/123")).toBeNull();
    expect(parseSentryDsn("https://o1.ingest.sentry.io/123")).toBeNull();
  });
});

describe("buildSentryEnvelope", () => {
  it("sends the error with secrets scrubbed and no query string", () => {
    const err = new Error('save failed password: "hunter2hunter2" hash $2b$12$' + "a".repeat(53));
    const env = buildSentryEnvelope(err, { path: "/api/users?email=a@b.com", method: "POST" }, parseSentryDsn(DSN)!);
    const [header, item, body] = env.trim().split("\n");
    expect(JSON.parse(header!).dsn).toBe(DSN);
    expect(JSON.parse(item!).type).toBe("event");
    const event = JSON.parse(body!);
    expect(event.exception.values[0].value).not.toContain("hunter2");
    expect(event.exception.values[0].value).not.toContain("$2b$12$");
    expect(event.request.url).toBe("/api/users");
    expect(body).not.toContain("a@b.com");
  });

  it("turns a stack into oldest-first frames", () => {
    const frames = stackToFrames("Error: x\n    at inner (/app/lib/a.ts:10:5)\n    at outer (/app/node_modules/b.js:2:1)");
    expect(frames.map((f) => f.function)).toEqual(["outer", "inner"]);
    expect(frames[1]!.in_app).toBe(true);
    expect(frames[0]!.in_app).toBe(false);
  });
});

describe("reportError", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does nothing while SENTRY_DSN isn't set", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await reportError(new Error("x"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(isErrorAlertsEnabled()).toBe(false);
  });

  it("posts to Sentry when set, and never throws if Sentry is down", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    const fetchMock = vi.fn().mockRejectedValue(new Error("network down"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(reportError(new Error("boom"), { path: "/dashboard" })).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]![0]).toBe("https://o4501.ingest.us.sentry.io/api/4506789/envelope/");
  });
});
