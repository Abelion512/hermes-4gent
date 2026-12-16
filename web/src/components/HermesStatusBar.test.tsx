// @vitest-environment jsdom
// Tests for the chat status line: the host numbers, the session's model and token total,
// and the "unavailable" placeholder when a poll has nothing to show.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { I18nProvider } from "@/i18n";
import { HermesStatusBar } from "./HermesStatusBar";
import { formatMegabytes, formatTokenCount } from "@/lib/api-host-metrics";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getHostMetrics = vi.fn();
const getSessionDetail = vi.fn();

vi.mock("@/lib/api-host-metrics", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-host-metrics")>("@/lib/api-host-metrics");
  return { ...actual, getHostMetrics: () => getHostMetrics() };
});

vi.mock("@/lib/api", () => ({
  api: { getSessionDetail: (id: string) => getSessionDetail(id) },
}));

let container: HTMLDivElement;
let root: Root;

async function render(sessionId?: string) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nProvider>
        <HermesStatusBar sessionId={sessionId} />
      </I18nProvider>,
    );
  });
  // Let the first poll's promise settle.
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  getHostMetrics.mockReset();
  getSessionDetail.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("HermesStatusBar", () => {
  it("renders RAM, temperature and load from the host metrics", async () => {
    getHostMetrics.mockResolvedValue({
      memory: { total_mb: 8192, used_mb: 5120, available_mb: 3072, percent: 62.5, swap_used_mb: 0 },
      load: { one: 0.42, five: 0.5, fifteen: 0.6, cores: 8 },
      cpu_temp_c: 52.4,
      sampled_at: "2026-12-15T12:00:00+00:00",
    });
    getSessionDetail.mockResolvedValue({
      id: "s1",
      model: "upstage/solar-mini-4-5:free",
      input_tokens: 10_200,
      output_tokens: 2_100,
    });

    await render("s1");

    const text = container.textContent ?? "";
    expect(text).toContain("5.0 GB/8.0 GB");
    expect(text).toContain("52°C");
    expect(text).toContain("0.42");
    expect(text).toContain("upstage/solar-mini-4-5:free");
    expect(text).toContain("12.3k");
  });

  it("shows the placeholder while the first poll is outstanding", async () => {
    getHostMetrics.mockReturnValue(new Promise(() => {}));

    await render(undefined);

    const text = container.textContent ?? "";
    expect(text).toContain("RAM");
    expect(text).toContain("—");
    expect(getSessionDetail).not.toHaveBeenCalled();
  });

  it("keeps the last good host numbers when a later poll fails", async () => {
    getHostMetrics.mockResolvedValueOnce({
      memory: { total_mb: 2048, used_mb: 1024, available_mb: 1024, percent: 50, swap_used_mb: 0 },
      load: { one: 1.5, five: 1.5, fifteen: 1.5, cores: 2 },
      cpu_temp_c: null,
      sampled_at: "2026-12-15T12:00:00+00:00",
    });
    await render(undefined);
    expect(container.textContent).toContain("1.0 GB/2.0 GB");

    getHostMetrics.mockRejectedValue(new Error("boom"));
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("1.0 GB/2.0 GB");
  });
});

describe("status line formatting", () => {
  it("formats megabytes with one decimal once past a gigabyte", () => {
    expect(formatMegabytes(312)).toBe("312 MB");
    expect(formatMegabytes(1536)).toBe("1.5 GB");
    expect(formatMegabytes(null)).toBeNull();
  });

  it("formats token counts compactly", () => {
    expect(formatTokenCount(999)).toBe("999");
    expect(formatTokenCount(12_345)).toBe("12.3k");
    expect(formatTokenCount(2_500_000)).toBe("2.5M");
    expect(formatTokenCount(undefined)).toBeNull();
  });
});
