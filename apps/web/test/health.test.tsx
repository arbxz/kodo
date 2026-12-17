import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { band, Score } from "../src/components/ui";
import { HealthSlot } from "../src/pages/Projects";
import { changes, metricLine } from "../src/pages/SiteHealth";

const run = (scores: [number | null, number | null, number | null, number | null], error: string | null = null) => ({
  id: 1, at: "2026-12-17T09:00:00Z", form_factor: "mobile" as const, metrics: {}, audits: [], error, duration_ms: 1,
  scores: { performance: scores[0], accessibility: scores[1], "best-practices": scores[2], seo: scores[3] },
});

describe("site health", () => {
  it.each([
    [100, "Good"],
    [90, "Good"],
    [89, "Needs work"],
    [50, "Needs work"],
    [49, "Poor"],
    [null, "Not scored"],
  ] as const)("score %s reads %s, in Lighthouse's bands", (score, word) => {
    expect(band(score).word).toBe(word);
    render(<Score category="seo" score={score} />);
    expect(screen.getByText(word)).toBeVisible();
  });

  it("says a drop in words, not only in red", () => {
    render(<Score category="performance" score={70} change={-22} dropped />);
    expect(screen.getByText("−22 since last run, dropped")).toBeVisible();
  });

  it("measures the change since the last scored run, and none after a failed run", () => {
    expect(changes({ latest: run([70, 100, 100, 91]), previous: run([92, 100, 100, 90]) })).toEqual({ performance: -22, accessibility: 0, "best-practices": 0, seo: 1 });
    expect(changes({ latest: run([null, null, null, null], "boom"), previous: run([92, 100, 100, 90]) })).toEqual({});
    expect(changes({ latest: run([70, 100, 100, 91]), previous: null })).toEqual({});
  });

  it("writes metrics in seconds or milliseconds", () => {
    expect(metricLine({ lcpMs: 2400, tbtMs: 310, cls: 0.05 })).toBe("LCP 2.4 s · TBT 310 ms · CLS 0.05");
    expect(metricLine({})).toBe("");
  });

  it("shows a card's scores, or says why there are none", () => {
    const { rerender } = render(<HealthSlot health={{ sites: 0, scored: 0, scores: null, checked_at: null, failed: 0, drops: 0 }} />);
    expect(screen.getByText("Site health: no sites yet")).toBeVisible();
    rerender(<HealthSlot health={{ sites: 1, scored: 0, scores: null, checked_at: null, failed: 1, drops: 0 }} />);
    expect(screen.getByText("Site health: last run failed")).toBeVisible();
    rerender(<HealthSlot health={{ sites: 2, scored: 2, scores: { performance: 61, accessibility: 98, "best-practices": 100, seo: 92 }, checked_at: "x", failed: 0, drops: 1 }} />);
    expect(screen.getByText("61")).toBeVisible();
    expect(screen.getByTitle("Accessibility")).toBeVisible();
    expect(screen.getByText("lowest of 2 sites · 1 drop")).toBeVisible();
  });
});
