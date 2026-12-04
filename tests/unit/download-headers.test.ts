import assert from "node:assert/strict";
import test from "node:test";

import { appendDownloadParam } from "../../src/lib/download-url.ts";
import { buildContentDisposition } from "../../src/lib/services/storage.ts";

test("buildContentDisposition produces valid ISO-8859-1 header with UTF-8 filename* for Unicode en-dash and accents", () => {
  const fileName = "Contrato 117087 – 251.15.133 – ULISSES Ávila.pdf";
  const headerValue = buildContentDisposition(fileName);

  // Must not throw TypeError: Cannot convert argument to a ByteString
  const headers = new Headers({ "content-disposition": headerValue });
  assert.equal(headers.get("content-disposition"), headerValue);

  for (const char of headerValue) {
    assert.ok(
      char.charCodeAt(0) <= 0xff,
      `Character ${JSON.stringify(char)} exceeds ISO-8859-1 range`,
    );
  }

  assert.match(headerValue, /^attachment;/);
  assert.match(headerValue, /filename="[^"]+"/);
  assert.match(headerValue, /filename\*=UTF-8''/);
  assert.ok(headerValue.includes(encodeURIComponent(fileName)));
});

test("appendDownloadParam safely appends download=1 without creating duplicate question marks", () => {
  const withExistingQuery = appendDownloadParam(
    "/api/envelopes/123/download?kind=signed",
  );
  assert.equal(
    withExistingQuery,
    "/api/envelopes/123/download?kind=signed&download=1",
  );
  assert.equal(
    withExistingQuery.split("?").length - 1,
    1,
    "Must never produce two '?' in the same URL",
  );

  const parsed = new URL(withExistingQuery, "http://localhost");
  assert.equal(parsed.searchParams.get("kind"), "signed");
  assert.equal(parsed.searchParams.get("download"), "1");

  assert.equal(
    appendDownloadParam("/api/envelopes/123/document"),
    "/api/envelopes/123/document?download=1",
  );
  assert.equal(
    appendDownloadParam("/api/envelopes/123/download?kind=evidence&download=1"),
    "/api/envelopes/123/download?kind=evidence&download=1",
  );
});
