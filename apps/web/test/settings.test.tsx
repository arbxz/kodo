import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OtherApps } from "../src/pages/Settings";

describe("other apps", () => {
  it("links to gnom and fujin, in a new window so the desktop app hands them to the browser", () => {
    render(<OtherApps />);
    for (const name of ["gnom", "fujin"]) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", `https://github.com/arbxz/${name}`);
      expect(link).toHaveAttribute("target", "_blank");
    }
  });
});
