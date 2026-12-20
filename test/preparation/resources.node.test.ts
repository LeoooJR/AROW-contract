import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, mock, test } from "node:test";

import { each } from "../cases.ts";
import { downloadResource } from "../../src/preparation/import/resources.ts";
import type {
  FetchImplementation,
  RailwayResource,
} from "../../src/preparation/import/types.ts";

/** Prepare the includes used by the surrounding test cases. */
function includes(message: string): RegExp {
  return new RegExp(RegExp.escape(message));
}

describe("bounded resource downloads", /** Exercise bounded resource downloads across its supported and rejected inputs. */ (): void => {
  let directory: string;
  let destination: string;
  const data = Buffer.from("valid resource");

  /** Prepare the resource used by the surrounding test cases. */
  function resource(overrides: Partial<RailwayResource> = {}): RailwayResource {
    return {
      name: "resource.csv",
      url: "https://example.test/resource",
      sha256: createHash("sha256").update(data).digest("hex"),
      maxBytes: data.length,
      timeoutMs: 1000,
      ...overrides,
    } as RailwayResource;
  }

  beforeEach(
    /** Set up or exercise this case for the surrounding assertion. */ (): void => {
      directory = mkdtempSync(join(tmpdir(), "arow-download-"));
      destination = join(directory, "download");
    },
  );

  afterEach(
    /** Set up or exercise this case for the surrounding assertion. */ (): void => {
      mock.reset();
      rmSync(directory, { force: true, recursive: true });
    },
  );

  each([
    { maxBytes: 0 },
    { maxBytes: -1 },
    { maxBytes: 1.5 },
    { maxBytes: NaN },
    { maxBytes: Infinity },
    { maxBytes: Number.MAX_SAFE_INTEGER + 1 },
    { timeoutMs: 0 },
    { timeoutMs: -1 },
    { timeoutMs: 1.5 },
    { timeoutMs: NaN },
    { timeoutMs: Infinity },
    { timeoutMs: 2_147_483_648 },
  ])(
    "rejects invalid limits before fetch: %j",
    /** Require rejection of invalid limits before fetch. */ async function verifyRejectsInvalidLimitsBeforeFetch(
      limits:
        | { maxBytes: number; timeoutMs?: undefined }
        | { timeoutMs: number; maxBytes?: undefined },
    ): Promise<void> {
      const fetchImplementation = mock.fn<FetchImplementation>();
      await assert.rejects(
        downloadResource(resource(limits), destination, fetchImplementation),
        { message: includes("resource.csv") },
      );
      assert.equal(fetchImplementation.mock.callCount(), 0);
      assert.equal(existsSync(destination), false);
    },
  );

  each([0, 1])(
    "accepts valid data with %i bytes of headroom and clears its timer",
    /** Require support for valid data with. */ async (
      headroom: number,
    ): Promise<void> => {
      const startTimer = mock.method(globalThis, "setTimeout");
      const clearTimer = mock.method(globalThis, "clearTimeout");
      const fetchImplementation = mock.fn<FetchImplementation>(
        /** Supply a deterministic response for the caller under test. */ async (): Promise<
          import("undici-types").Response
        > => new Response(data),
      );
      await downloadResource(
        resource({ maxBytes: data.length + headroom }),
        destination,
        fetchImplementation,
      );
      assert.deepEqual(readFileSync(destination), data);
      const signal = fetchImplementation.mock.calls[0]?.arguments[1]?.signal;
      assert.ok(signal instanceof AbortSignal);
      assert.equal(signal?.aborted, false);
      assert.ok(
        clearTimer.mock.calls.some(
          /** Set up or exercise this case for the surrounding assertion. */ ({
            arguments: args,
          }: test.MockFunctionCall<
            (timeout: NodeJS.Timeout | string | number | undefined) => void,
            void,
            [timeout: string | number | NodeJS.Timeout | undefined]
          >): boolean => args.includes(startTimer.mock.calls[0].result),
        ),
      );
    },
  );

  each([undefined, "1", "999999"])(
    "rejects excessive streaming bytes with Content-Length %s",
    /** Require rejection of excessive streaming bytes with Content-Length. */ async function verifyRejectsExcessiveStreamingBytesWithContentLength(
      length: string | undefined,
    ): Promise<void> {
      let bytesOnDisk = -1;
      const cancel = mock.fn(
        /** Supply a deterministic response for the caller under test. */ (): undefined => {
          bytesOnDisk = readFileSync(destination).length;
        },
      );
      const body = new ReadableStream<Uint8Array>({
        /** Prepare the start used by the surrounding test cases. */
        start(
          controller: import("stream/web").ReadableStreamController<
            Uint8Array<ArrayBufferLike>
          >,
        ): void {
          controller.enqueue(Buffer.from("ok"));
          controller.enqueue(Buffer.alloc(100));
        },
        cancel,
      });
      const fetchImplementation: FetchImplementation =
        /** Supply a deterministic response for the caller under test. */ async (): Promise<
          import("undici-types").Response
        > =>
          new Response(body, {
            headers: length === undefined ? {} : { "content-length": length },
          });
      await assert.rejects(
        downloadResource(
          resource({ maxBytes: 2 }),
          destination,
          fetchImplementation,
        ),
        { message: includes("resource.csv: download exceeds 2 byte limit") },
      );
      assert.equal(cancel.mock.callCount(), 1);
      assert.ok(bytesOnDisk >= 0);
      assert.ok(bytesOnDisk <= 2);
      assert.equal(existsSync(destination), false);
    },
  );

  test("rejects a single oversized chunk before writing any bytes", /** Require rejection of a single oversized chunk before writing any bytes. */ async function verifyRejectsASingleOversizedChunkBeforeWriting(): Promise<void> {
    let bytesOnDisk = -1;
    const body = new ReadableStream<Uint8Array>({
      /** Prepare the start used by the surrounding test cases. */
      start(
        controller: import("stream/web").ReadableStreamController<
          Uint8Array<ArrayBufferLike>
        >,
      ): void {
        controller.enqueue(Buffer.alloc(100));
      },
      /** Prepare the cancel used by the surrounding test cases. */
      cancel(): void {
        bytesOnDisk = readFileSync(destination).length;
      },
    });
    await assert.rejects(
      downloadResource(
        resource({ maxBytes: 2 }),
        destination,
        /** Set up or exercise this case for the surrounding assertion. */ async (): Promise<
          import("undici-types").Response
        > => new Response(body),
      ),
      { message: includes("byte limit") },
    );
    assert.equal(bytesOnDisk, 0);
    assert.equal(existsSync(destination), false);
  });

  test("aborts fetch before headers and clears its timer", /** Exercise the case where aborts fetch before headers and clears its timer. */ async function verifyAbortsFetchBeforeHeadersAndClearsIts(): Promise<void> {
    const startTimer = mock.method(globalThis, "setTimeout");
    const clearTimer = mock.method(globalThis, "clearTimeout");
    let signal: AbortSignal | undefined;
    const fetchImplementation: FetchImplementation =
      /** Supply a deterministic response for the caller under test. */ (
        _input: string | URL,
        init: RequestInit | undefined,
      ): Promise<Response> =>
        new Promise(
          /** Set up or exercise this case for the surrounding assertion. */ (
            _resolve: (value: Response | PromiseLike<Response>) => void,
            reject: (reason?: any) => void,
          ): void => {
            signal = init?.signal ?? undefined;
            signal?.addEventListener(
              "abort",
              /** Set up or exercise this case for the surrounding assertion. */ (): void =>
                reject(signal?.reason),
              {
                once: true,
              },
            );
          },
        );
    await assert.rejects(
      downloadResource(
        resource({ timeoutMs: 20 }),
        destination,
        fetchImplementation,
      ),
      { message: includes("resource.csv: download timed out after 20 ms") },
    );
    assert.equal(signal?.aborted, true);
    assert.ok(
      clearTimer.mock.calls.some(
        /** Set up or exercise this case for the surrounding assertion. */ ({
          arguments: args,
        }: test.MockFunctionCall<
          (timeout: NodeJS.Timeout | string | number | undefined) => void,
          void,
          [timeout: string | number | NodeJS.Timeout | undefined]
        >): boolean => args.includes(startTimer.mock.calls[0].result),
      ),
    );
    assert.equal(existsSync(destination), false);
  });

  each([false, true])(
    "enforces the overall deadline on a body (keeps producing: %s)",
    /** Exercise the case where enforces the overall deadline on a body (keeps producing. */ async function verifyEnforcesTheOverallDeadlineOnABody(
      keepsProducing: boolean,
    ): Promise<void> {
      let interval: ReturnType<typeof setInterval> | undefined;
      let produced = 0;
      const cancel = mock.fn(
        /** Supply a deterministic response for the caller under test. */ (): void =>
          clearInterval(interval),
      );
      const body = new ReadableStream<Uint8Array>({
        /** Prepare the start used by the surrounding test cases. */
        start(
          controller: import("stream/web").ReadableStreamController<
            Uint8Array<ArrayBufferLike>
          >,
        ): void {
          controller.enqueue(Buffer.from("x"));
          if (keepsProducing)
            interval = setInterval(
              /** Set up or exercise this case for the surrounding assertion. */ (): void => {
                produced++;
                controller.enqueue(Buffer.from("x"));
              },
              5,
            );
        },
        cancel,
      });
      const startTimer = mock.method(globalThis, "setTimeout");
      const clearTimer = mock.method(globalThis, "clearTimeout");
      try {
        await assert.rejects(
          downloadResource(
            resource({ maxBytes: 1000, timeoutMs: 40 }),
            destination,
            /** Set up or exercise this case for the surrounding assertion. */ async (): Promise<
              import("undici-types").Response
            > => new Response(body),
          ),
          { message: includes("timed out after 40 ms") },
        );
        assert.equal(cancel.mock.callCount(), 1);
        if (keepsProducing) assert.ok(produced > 0);
        assert.ok(
          clearTimer.mock.calls.some(
            /** Set up or exercise this case for the surrounding assertion. */ ({
              arguments: args,
            }: test.MockFunctionCall<
              (timeout: NodeJS.Timeout | string | number | undefined) => void,
              void,
              [timeout: string | number | NodeJS.Timeout | undefined]
            >): boolean => args.includes(startTimer.mock.calls[0].result),
          ),
        );
        assert.equal(existsSync(destination), false);
      } finally {
        clearInterval(interval);
      }
    },
  );

  each(["checksum", "HTTP", "HTML", "missing body", "stream", "fetch"])(
    "cleans up a %s failure and clears its timer",
    /** Exercise the case where cleans up a. */ async function verifyCleansUpA(
      failure: string,
    ): Promise<void> {
      const startTimer = mock.method(globalThis, "setTimeout");
      const clearTimer = mock.method(globalThis, "clearTimeout");
      const cancel = mock.fn();
      let signal: AbortSignal | undefined;
      const fetchImplementation: FetchImplementation =
        /** Supply a deterministic response for the caller under test. */ async (
          _input: string | URL,
          init: RequestInit | undefined,
        ): Promise<import("undici-types").Response> => {
          signal = init?.signal ?? undefined;
          if (failure === "fetch") throw new Error("network failed");
          if (failure === "missing body") return new Response(null);
          if (failure === "stream")
            return new Response(
              new ReadableStream({
                /** Prepare the start used by the surrounding test cases. */
                start(
                  controller: import("stream/web").ReadableStreamController<
                    Uint8Array<ArrayBufferLike>
                  >,
                ): void {
                  controller.error(new Error("stream failed"));
                },
              }),
            );
          if (failure === "checksum") return new Response(data);
          const body = new ReadableStream({ cancel });
          return new Response(
            body,
            failure === "HTTP"
              ? { status: 503 }
              : { headers: { "content-type": "text/html" } },
          );
        };
      const message = {
        checksum: "checksum mismatch",
        HTTP: "HTTP 503",
        HTML: "returned HTML",
        "missing body": "empty response body",
        stream: "stream failed",
        fetch: "Could not download",
      }[failure]!;
      await assert.rejects(
        downloadResource(
          resource({ sha256: "0".repeat(64) }),
          destination,
          fetchImplementation,
        ),
        { message: includes(message) },
      );
      assert.equal(signal?.aborted, true);
      if (failure === "HTTP" || failure === "HTML")
        assert.equal(cancel.mock.callCount(), 1);
      assert.ok(
        clearTimer.mock.calls.some(
          /** Set up or exercise this case for the surrounding assertion. */ ({
            arguments: args,
          }: test.MockFunctionCall<
            (timeout: NodeJS.Timeout | string | number | undefined) => void,
            void,
            [timeout: string | number | NodeJS.Timeout | undefined]
          >): boolean => args.includes(startTimer.mock.calls[0].result),
        ),
      );
      assert.equal(existsSync(destination), false);
    },
  );

  test("preserves an existing destination and cancels the unused response", /** Verify that the implementation preserves an existing destination and cancels the unused response. */ async function verifyPreservesAnExistingDestinationAndCancelsThe(): Promise<void> {
    writeFileSync(destination, "existing output");
    const cancel = mock.fn();
    const body = new ReadableStream({ cancel });
    await assert.rejects(
      downloadResource(
        resource(),
        destination,
        /** Set up or exercise this case for the surrounding assertion. */ async (): Promise<
          import("undici-types").Response
        > => new Response(body),
      ),
      { message: includes("EEXIST") },
    );
    assert.equal(readFileSync(destination, "utf8"), "existing output");
    assert.equal(cancel.mock.callCount(), 1);
  });

  each(["headers", "body"])(
    "real Node fetch cancels a stalled %s response",
    /** Exercise the case where real Node fetch cancels a stalled. */ async function verifyRealNodeFetchCancelsAStalled(
      phase: string,
    ): Promise<void> {
      let markClosed!: () => void;
      const connectionClosed = new Promise<void>(
        /** Set up or exercise this case for the surrounding assertion. */ (
          resolve: (value: void | PromiseLike<void>) => void,
        ): void => {
          markClosed = resolve;
        },
      );
      let markStarted!: () => void;
      const requestStarted = new Promise<void>(
        /** Set up or exercise this case for the surrounding assertion. */ (
          resolve: (value: void | PromiseLike<void>) => void,
        ): void => {
          markStarted = resolve;
        },
      );
      const server = createServer(
        /** Set up or exercise this case for the surrounding assertion. */ (
          _request: import("http").IncomingMessage,
          response: import("http").ServerResponse<
            import("http").IncomingMessage
          > & { req: import("http").IncomingMessage },
        ): void => {
          response.on("close", markClosed);
          if (phase === "body") {
            response.writeHead(200);
            response.write("partial");
          }
          markStarted();
        },
      );
      await new Promise<void>(
        /** Set up or exercise this case for the surrounding assertion. */ (
          resolve: (value: void | PromiseLike<void>) => void,
          reject: (reason?: any) => void,
        ): void => {
          server.once("error", reject);
          server.listen(0, "127.0.0.1", resolve);
        },
      );
      try {
        const address = server.address() as AddressInfo;
        const download = downloadResource(
          resource({
            url: `http://127.0.0.1:${address.port}/`,
            timeoutMs: 250,
          }),
          destination,
        );
        const rejection = assert.rejects(download, {
          message: includes("timed out after 250 ms"),
        });
        await requestStarted;
        await rejection;
        await connectionClosed;
        assert.equal(existsSync(destination), false);
      } finally {
        server.closeAllConnections();
        await new Promise<void>(
          /** Set up or exercise this case for the surrounding assertion. */ (
            resolve: (value: void | PromiseLike<void>) => void,
            reject: (reason?: any) => void,
          ): import("http").Server<
            typeof import("http").IncomingMessage,
            typeof import("http").ServerResponse
          > =>
            server.close(
              /** Set up or exercise this case for the surrounding assertion. */ (
                error: Error | undefined,
              ): void => (error ? reject(error) : resolve()),
            ),
        );
      }
    },
  );
});
