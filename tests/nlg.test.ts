import { describe, expect, it } from "vitest";
import {
  joinList,
  money,
  pluralise,
  render,
  ungroundedSentences,
  type Act,
  type Discourse,
} from "@/lib/nlg";

const ACTS: Act[] = [
  "answer",
  "clarify",
  "recommend",
  "confirm",
  "refuse",
  "empathize",
  "smalltalk",
  "repair",
  "handoff",
];

describe("render determinism", () => {
  it("renders identically for the same seed", () => {
    const d: Discourse = {
      act: "answer",
      facts: [{ label: "Price", value: "$129.00" }],
      seed: "conv-1:4",
    };
    const first = render(d);
    const second = render(d);
    expect(second.text).toBe(first.text);
    expect(second.opener).toBe(first.opener);
  });

  it("renders identically for the same seed with the same recent openers", () => {
    const d: Discourse = { act: "recommend", seed: "conv-2:7" };
    const recent = [render({ act: "recommend", seed: "conv-2:6" }).opener];
    expect(render(d, recent).text).toBe(render(d, recent).text);
  });

  it("varies across different seeds", () => {
    const seen = new Set<string>();
    for (const seed of ["a:1", "b:2", "c:3", "d:4", "e:5", "f:6", "g:7", "h:8"]) {
      seen.add(render({ act: "answer", seed }).opener);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("opener selection", () => {
  it("avoids an opener listed in recent", () => {
    const target = render({ act: "answer", seed: "seed-x" }).opener;
    for (const seed of ["seed-x", "seed-y", "seed-z", "seed-w", "seed-v"]) {
      const { opener } = render({ act: "answer", seed }, [target]);
      expect(opener).not.toBe(target);
    }
  });

  it("repeats deterministically when every opener is exhausted", () => {
    const first = render({ act: "answer", seed: "fixed" });
    const exhausted = [first.opener];
    // Collect every opener this act can produce, so the pool is provably empty.
    for (const seed of ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10"]) {
      exhausted.push(render({ act: "answer", seed }).opener);
    }
    const a = render({ act: "answer", seed: "fixed" }, exhausted);
    const b = render({ act: "answer", seed: "fixed" }, exhausted);
    expect(a.opener).toBe(b.opener);
    expect(a.text).toBe(b.text);
  });

  it("returns the opener it used at the start of the text", () => {
    const { text, opener } = render({
      act: "confirm",
      facts: [{ label: "Order", value: "NW-1042" }],
      seed: "confirm:1",
    });
    expect(text.startsWith(opener)).toBe(true);
  });

  it("uses a supplied lead as the opener", () => {
    const { text, opener } = render({ act: "answer", lead: "Right then", seed: "lead:1" });
    expect(opener).toBe("Right then.");
    expect(text.startsWith("Right then.")).toBe(true);
  });
});

describe("digit grounding", () => {
  it("catches an invented price", () => {
    const sentences = ungroundedSentences("It costs $99.00.", ["Price: $129.00"]);
    expect(sentences).toEqual(["It costs $99.00."]);
  });

  it("passes a faithful sentence", () => {
    expect(ungroundedSentences("It costs $129.00.", ["Price: $129.00"])).toEqual([]);
  });

  it("passes sentences with no digits at all", () => {
    expect(ungroundedSentences("Shipping is free across the store.", ["Shipping: free"])).toEqual([]);
  });

  it("checks every sentence and returns only the offending ones", () => {
    const text = "Price: $129.00. Delivery is 3 days. Rating: 4.6 out of 5.";
    expect(ungroundedSentences(text, ["Price: $129.00", "Delivery: 3 days"])).toEqual([
      "Rating: 4.6 out of 5.",
    ]);
  });

  it("never emits a digit that was not supplied", () => {
    const d: Discourse = {
      act: "recommend",
      facts: [
        { label: "Price", value: "$129.00" },
        { label: "Stock", value: "12" },
      ],
      nextStep: "Add it to your cart",
      seed: "ground:1",
    };
    const { text } = render(d);
    expect(ungroundedSentences(text, ["$129.00", "12", "Add it to your cart"])).toEqual([]);
    expect(text).toContain("$129.00");
    expect(text).toContain("12");
  });

  it("drops a sentence whose numbers are not in the facts", () => {
    // A fact value that carries no digits cannot ground the digit the label-join introduces,
    // so the grounder must be strict about what it keeps.
    expect(ungroundedSentences("Price: $129.00 and stock: 12.", ["Price: $129.00"])).toEqual([
      "Price: $129.00 and stock: 12.",
    ]);
  });
});

describe("question marks", () => {
  it("asks at most one question per reply", () => {
    const { text } = render({
      act: "clarify",
      question: "Which colour did you have in mind? Was it the black one?",
      facts: [{ label: "Stock", value: "12" }],
      seed: "q:1",
    });
    expect((text.match(/\?/g) ?? []).length).toBe(1);
  });

  it("gives clarify a clear question when none is supplied", () => {
    const { text } = render({ act: "clarify", seed: "q:2" });
    expect(text).toContain("?");
    expect((text.match(/\?/g) ?? []).length).toBe(1);
  });

  it("adds no question mark to a plain answer", () => {
    const { text } = render({ act: "answer", facts: [{ label: "Price", value: "$129.00" }] });
    expect(text).not.toContain("?");
  });

  it("never uses an exclamation mark", () => {
    for (const act of ACTS) {
      const { text } = render({ act, facts: [{ label: "Price", value: "$129.00" }], seed: `p:${act}` });
      expect(text).not.toContain("!");
    }
  });
});

describe("joinList", () => {
  it("joins two items without a comma", () => {
    expect(joinList(["tea", "coffee"])).toBe("tea and coffee");
  });

  it("joins three items with an Oxford comma", () => {
    expect(joinList(["tea", "coffee", "cocoa"])).toBe("tea, coffee, and cocoa");
  });

  it("joins four items with an Oxford comma", () => {
    expect(joinList(["a", "b", "c", "d"])).toBe("a, b, c, and d");
  });

  it("honours an or conjunction", () => {
    expect(joinList(["tea", "coffee"], "or")).toBe("tea or coffee");
    expect(joinList(["tea", "coffee", "cocoa"], "or")).toBe("tea, coffee, or cocoa");
  });

  it("handles empty and single lists", () => {
    expect(joinList([])).toBe("");
    expect(joinList(["tea"])).toBe("tea");
  });
});

describe("pluralise", () => {
  it("uses the plural for zero", () => {
    expect(pluralise(0, "item")).toBe("0 items");
  });

  it("uses the singular for one", () => {
    expect(pluralise(1, "item")).toBe("1 item");
  });

  it("uses the plural for many", () => {
    expect(pluralise(5, "item")).toBe("5 items");
  });

  it("accepts an explicit plural", () => {
    expect(pluralise(2, "box", "boxes")).toBe("2 boxes");
    expect(pluralise(1, "box", "boxes")).toBe("1 box");
  });
});

describe("money", () => {
  it("formats cents as dollars with two decimals", () => {
    expect(money(12900)).toBe("$129.00");
  });

  it("keeps cents below a dollar", () => {
    expect(money(5)).toBe("$0.05");
  });

  it("groups thousands", () => {
    expect(money(129999)).toBe("$1,299.99");
  });

  it("handles zero", () => {
    expect(money(0)).toBe("$0.00");
  });
});

describe("acts", () => {
  it("renders every act as grammatical, non-empty text", () => {
    for (const act of ACTS) {
      const { text, opener } = render({
        act,
        facts: [{ label: "Price", value: "$129.00" }],
        seed: `act:${act}`,
      });
      expect(text.length).toBeGreaterThan(0);
      expect(text.startsWith(opener)).toBe(true);
      expect(/^[A-Z"'I]/.test(text)).toBe(true);
      expect(/[.!?]$/.test(text)).toBe(true);
      expect(text).toContain("$129.00");
    }
  });

  it("renders clarifications as a question", () => {
    const { text } = render({ act: "clarify", seed: "clarify:1" });
    expect(text.endsWith("?")).toBe(true);
  });

  it("keeps refusal honest without inventing a reason", () => {
    const { text } = render({ act: "refuse", seed: "refuse:1" });
    expect(text.length).toBeGreaterThan(0);
    expect(text.toLowerCase()).not.toContain("because");
    expect(text.toLowerCase()).not.toContain("model");
  });

  it("acknowledges in empathy without over-apologising or mentioning a model", () => {
    const { text } = render({ act: "empathize", seed: "empathy:1" });
    const apologies = (text.toLowerCase().match(/sorry/g) ?? []).length;
    expect(apologies).toBeLessThanOrEqual(1);
    expect(text.toLowerCase()).not.toContain("model");
  });

  it("acknowledges in repair without mentioning a model", () => {
    const { text } = render({ act: "repair", seed: "repair:1" });
    expect(text).toMatch(/right|mistake|sorry|fair point/i);
    expect(text.toLowerCase()).not.toContain("model");
  });

  it("includes a supplied question and next step", () => {
    const { text } = render({
      act: "answer",
      facts: [{ label: "Stock", value: "12" }],
      question: "Would you like me to hold one?",
      nextStep: "Add it to your cart when ready",
      seed: "combo:1",
    });
    expect(text).toContain("Would you like me to hold one?");
    expect(text).toContain("add it to your cart");
    expect(ungroundedSentences(text, ["12", "Would you like me to hold one?", "Add it to your cart when ready"])).toEqual([]);
  });
});
