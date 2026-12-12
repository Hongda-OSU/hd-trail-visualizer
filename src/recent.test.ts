import { describe, expect, it } from "vitest";
import { pushRecent, readRecent } from "./hooks/useRecent";

describe("pushRecent", () => {
  it("puts the opened trip first", () => {
    expect(pushRecent(["a", "b"], "c")).toEqual(["c", "a", "b"]);
  });

  it("moves a trip opened again to the front without repeating it", () => {
    expect(pushRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
  });

  it("keeps three", () => {
    expect(pushRecent(["a", "b", "c"], "d")).toEqual(["d", "a", "b"]);
  });
});

describe("readRecent", () => {
  it("reads a stored list", () => {
    expect(readRecent('["a","b"]')).toEqual(["a", "b"]);
  });

  it("starts empty when nothing is stored", () => {
    expect(readRecent(null)).toEqual([]);
  });

  it("ignores a value that is not a list of ids", () => {
    expect(readRecent("{")).toEqual([]);
    expect(readRecent('{"a":1}')).toEqual([]);
    expect(readRecent('["a",2,"b"]')).toEqual(["a", "b"]);
  });

  it("keeps at most three", () => {
    expect(readRecent('["a","b","c","d"]')).toEqual(["a", "b", "c"]);
  });
});
