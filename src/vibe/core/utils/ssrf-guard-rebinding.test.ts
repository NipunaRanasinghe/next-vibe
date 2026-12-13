/**
 * DNS rebinding: a name that resolves public at check time and internal at
 * connect time must never reach the internal address. Plain-http hops connect
 * to the validated address; the production branch is forced here.
 */

import { describe, expect, it, mock } from "bun:test";

import { Environment } from "../../env/env-util";

let answers: string[][] = [];
mock.module("node:dns/promises", () => ({
  lookup: (): Promise<{ address: string; family: number }[]> =>
    Promise.resolve(
      (answers.shift() ?? []).map((address) => ({ address, family: 4 })),
    ),
}));
mock.module("../env", () => ({
  coreEnv: { NODE_ENV: Environment.PRODUCTION, IS_PREVIEW_MODE: false },
}));

const loadGuard = (): Promise<typeof import("./ssrf-guard")> =>
  import("./ssrf-guard");

function recordingFetch(
  calls: { url: string; host: string | null }[],
): typeof globalThis.fetch {
  return Object.assign(
    (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      calls.push({
        url: String(input),
        host: new Headers(init?.headers).get("host"),
      });
      return Promise.resolve(new Response("ok"));
    },
    { preconnect: globalThis.fetch.preconnect },
  );
}

describe("fetchPublicUrl DNS rebinding", () => {
  it("connects plain http to the validated address with the original Host", async () => {
    // First answer is what the guard validates; a rebinding resolver would
    // hand the connect step an internal address next.
    const { fetchPublicUrl } = await loadGuard();
    answers = [["93.184.216.34"], ["169.254.169.254"]];
    const calls: { url: string; host: string | null }[] = [];
    const response = await fetchPublicUrl(
      "http://rebind.example:8080/a?b=1",
      recordingFetch(calls),
    );
    expect(response).not.toBeNull();
    expect(calls).toEqual([
      { url: "http://93.184.216.34:8080/a?b=1", host: "rebind.example:8080" },
    ]);
  });

  it("refuses a host whose validated answer is internal", async () => {
    const { fetchPublicUrl } = await loadGuard();
    answers = [["10.0.0.5"]];
    const calls: { url: string; host: string | null }[] = [];
    expect(
      await fetchPublicUrl("http://rebind.example/", recordingFetch(calls)),
    ).toBeNull();
    expect(calls).toEqual([]);
  });

  it("pins HTTPS to the validated IP while retaining Host and TLS verification", async () => {
    const { fetchPublicUrl } = await loadGuard();
    answers = [["93.184.216.34"], ["169.254.169.254"]];
    const observed: Array<{ url: string; init?: BunFetchRequestInit }> = [];
    const fetchImpl = Object.assign(
      (input: string | URL | Request, init?: BunFetchRequestInit) => {
        observed.push({ url: String(input), init });
        return Promise.resolve(new Response("public"));
      },
      { preconnect: globalThis.fetch.preconnect },
    );
    expect(
      await fetchPublicUrl(
        "https://service.example/path",
        fetchImpl,
        {},
        undefined,
        {
          strict: true,
        },
      ),
    ).not.toBeNull();
    expect(observed[0]?.url).toBe("https://93.184.216.34/path");
    expect(observed[0]?.init?.tls).toEqual({
      serverName: "service.example",
      rejectUnauthorized: true,
    });
    expect(observed[0]?.init?.proxy).toBe(false);
    expect(new Headers(observed[0]?.init?.headers).get("host")).toBe(
      "service.example",
    );
    expect(answers).toHaveLength(1);
  });

  it("blocks mixed DNS answers and a redirect to a private address", async () => {
    const { fetchPublicUrl } = await loadGuard();
    const requests: string[] = [];
    const fetchImpl = Object.assign(
      (input: string | URL | Request) => {
        requests.push(String(input));
        return Promise.resolve(
          new Response(null, {
            status: 302,
            headers: { location: "http://192.168.10.2/" },
          }),
        );
      },
      { preconnect: globalThis.fetch.preconnect },
    );
    answers = [["93.184.216.34", "10.0.0.2"]];
    const options = { strict: true };
    expect(
      await fetchPublicUrl(
        "https://service.example/",
        fetchImpl,
        {},
        undefined,
        options,
      ),
    ).toBeNull();
    expect(requests).toEqual([]);
    answers = [["93.184.216.34"]];
    expect(
      await fetchPublicUrl(
        "https://service.example/",
        fetchImpl,
        {},
        undefined,
        options,
      ),
    ).toBeNull();
    expect(requests).toEqual(["https://93.184.216.34/"]);
  });

  it("keeps https hostnames for certificate validation", async () => {
    const { pinHttpRequest } = await loadGuard();
    expect(
      pinHttpRequest("https://rebind.example/x", "93.184.216.34", {}).url,
    ).toBe("https://rebind.example/x");
    expect(
      pinHttpRequest("http://rebind.example/x", "2606:4700::1111", {}).url,
    ).toBe("http://[2606:4700::1111]/x");
  });
});
