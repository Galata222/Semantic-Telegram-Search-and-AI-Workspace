import { describe, it, expect } from "vitest";
import { parseTranscriptLine } from "../src/services/transcript.js";

describe("parseTranscriptLine", () => {
  it("parses SummaryService lines", () => {
    expect(parseTranscriptLine("[Alice]: Launch is Friday")).toEqual({
      sender: "Alice",
      body: "Launch is Friday",
    });
  });

  it("parses RagService numbered context lines", () => {
    expect(parseTranscriptLine("[1] (Team · Alice): Launch is Friday")).toEqual({
      sender: "Alice",
      body: "Launch is Friday",
    });
  });

  it("keeps chat names that contain the separator", () => {
    expect(parseTranscriptLine("[2] (A · B · Bob): hello")).toEqual({
      sender: "Bob",
      body: "hello",
    });
  });
});
