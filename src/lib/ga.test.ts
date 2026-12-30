import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import {
  assertPageViewPayloadSafe,
  buildGtagInitScript,
  buildPageViewPayload,
  getGaMeasurementId,
  parseMeasurementId,
  type PageViewPayload,
} from "@/lib/ga";
import { SITE } from "@/lib/site";

afterEach(() => {
  delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
});

describe("parseMeasurementId", () => {
  test("returns undefined when unset or empty", () => {
    assert.equal(parseMeasurementId(undefined), undefined);
    assert.equal(parseMeasurementId(""), undefined);
    assert.equal(parseMeasurementId("   "), undefined);
  });

  test("rejects hostile or invalid measurement ids", () => {
    const hostile = [
      "G-X');alert(1);//",
      "G-ABC\n",
      "UA-123456",
      "G-",
      "G-AB CD",
    ];
    for (const value of hostile) {
      assert.equal(
        parseMeasurementId(value),
        undefined,
        `expected reject for ${JSON.stringify(value)}`,
      );
    }
  });

  test("accepts a well-formed G- id", () => {
    assert.equal(parseMeasurementId("G-TEST123456"), "G-TEST123456");
  });
});

describe("getGaMeasurementId no-op", () => {
  test("returns undefined when env unset or empty", () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    assert.equal(getGaMeasurementId(), undefined);

    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "";
    assert.equal(getGaMeasurementId(), undefined);

    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST123456";
    assert.equal(getGaMeasurementId(), "G-TEST123456");
  });
});

describe("buildGtagInitScript", () => {
  test("emits Consent Mode v2 default denied before config, with ad signals off", () => {
    const id = parseMeasurementId("G-TEST123456");
    assert.ok(id);
    const script = buildGtagInitScript(id);

    const consentIdx = script.indexOf("gtag('consent','default'");
    const configIdx = script.indexOf(`gtag('config','${id}'`);
    assert.ok(consentIdx >= 0, "missing consent default");
    assert.ok(configIdx >= 0, "missing config");
    assert.ok(
      consentIdx < configIdx,
      "consent default must appear before config",
    );

    assert.match(script, /"ad_storage":"denied"/);
    assert.match(script, /"ad_user_data":"denied"/);
    assert.match(script, /"ad_personalization":"denied"/);
    assert.match(script, /"analytics_storage":"denied"/);
    assert.match(script, /"send_page_view":false/);
    assert.match(script, /"allow_google_signals":false/);
    assert.match(script, /"allow_ad_personalization_signals":false/);
  });
});

describe("buildPageViewPayload", () => {
  test("page_title matches SITE.name and page_location is always set", () => {
    const payload = buildPageViewPayload({
      origin: "https://creekstream.live",
      pathname: "/privacy",
    });
    assert.equal(payload.page_title, SITE.name);
    assert.ok(payload.page_location);
    assert.equal(payload.page_location, "https://creekstream.live/privacy");
    assert.doesNotThrow(() => assertPageViewPayloadSafe(payload));
  });

  test("sanitizes dirty path and referrer inputs into a safe payload", () => {
    const payload = buildPageViewPayload({
      origin: "https://creekstream.live",
      pathname: "/reset-password/a1b2c3d4e5f6g7h8i9j0k1l2?utm=1#top",
      documentReferrer: "https://news.example/a?utm=1#frag",
    });
    assert.equal(payload.page_path, "/reset-password/_");
    assert.equal(
      payload.page_location,
      "https://creekstream.live/reset-password/_",
    );
    assert.equal(payload.page_referrer, "https://news.example");
    assert.doesNotThrow(() => assertPageViewPayloadSafe(payload));
  });

  test("redacts invite JWT and magic-link opaque tokens; keeps readable kebab slugs", () => {
    const invite = buildPageViewPayload({
      origin: "https://creekstream.live",
      pathname:
        "/invite/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepart",
    });
    assert.equal(invite.page_path, "/invite/_");
    assert.doesNotThrow(() => assertPageViewPayloadSafe(invite));

    const magic = buildPageViewPayload({
      origin: "https://creekstream.live",
      pathname: "/magic-link/AbCdEfGhIjKlMnOpQrStUvWx",
    });
    assert.equal(magic.page_path, "/magic-link/_");
    assert.doesNotThrow(() => assertPageViewPayloadSafe(magic));

    const slug = buildPageViewPayload({
      origin: "https://creekstream.live",
      pathname: "/live-creek-stream-replay",
    });
    assert.equal(slug.page_path, "/live-creek-stream-replay");
    assert.doesNotThrow(() => assertPageViewPayloadSafe(slug));
  });

  test("assertPageViewPayloadSafe fails when page_location is removed from builder output", () => {
    const payload = buildPageViewPayload({
      origin: "https://creekstream.live",
      pathname: "/terms",
    });
    const incomplete = { ...payload } as PageViewPayload;
    delete (incomplete as { page_location?: string }).page_location;
    assert.throws(
      () => assertPageViewPayloadSafe(incomplete),
      /page_location/,
    );
  });

  test("assertPageViewPayloadSafe fails if builder output is corrupted with leaks", () => {
    const base = buildPageViewPayload({
      origin: "https://creekstream.live",
      pathname: "/privacy",
    });

    assert.throws(
      () =>
        assertPageViewPayloadSafe({
          ...base,
          page_location: `${base.page_location}?utm=1`,
        }),
      /\?/,
    );
    assert.throws(
      () =>
        assertPageViewPayloadSafe({
          ...base,
          page_location: `${base.page_location}#section`,
        }),
      /#/,
    );
    assert.throws(
      () =>
        assertPageViewPayloadSafe({
          ...base,
          page_path: "/u/user@x.com" as PageViewPayload["page_path"],
          page_location: "https://creekstream.live/u/user@x.com",
        }),
      /email/i,
    );
    assert.throws(
      () =>
        assertPageViewPayloadSafe({
          ...base,
          page_path:
            "/reset-password/a1b2c3d4e5f6g7h8i9j0k1l2" as PageViewPayload["page_path"],
          page_location:
            "https://creekstream.live/reset-password/a1b2c3d4e5f6g7h8i9j0k1l2",
        }),
      /token/i,
    );
    assert.throws(
      () =>
        assertPageViewPayloadSafe({
          ...base,
          page_referrer:
            "https://evil.test/a?secret=1" as PageViewPayload["page_referrer"],
        }),
      /\?/,
    );
  });
});
