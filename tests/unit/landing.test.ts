import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Landing } from "@/components/landing/Landing";

describe("Klyro homepage", () => {
  const html = renderToStaticMarkup(createElement(Landing));

  it("links to the workspace and gives every in-page link a destination", () => {
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('href="/committee"');
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("starts with a clearly simulated, disabled approval and no wallet controls", () => {
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Simulate Chair approval<\/button>/);
    expect(html).toContain("All prices, votes and receipts are simulated.");
    expect(html).not.toContain("wallet-adapter");
  });

  it("renders the committee roles and FAQ before client hydration", () => {
    for (const role of ["Scout", "Analyst", "Risk", "Treasurer", "Chair", "Signer"]) {
      expect(html).toContain(`<small>${role}</small>`);
    }
    expect(html).toContain("Can an AI agent execute a trade on its own?");
  });
});
