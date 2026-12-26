import { describe, expect, it } from "vitest";
import { matchName, parsePaste } from "./match";

const options = [
  { id: "food", names: ["Food", "Daily / Food"] },
  { id: "bank", names: ["Bank fees"] },
  { id: "bakso", names: ["Bakso"] },
  { id: "transport", names: ["Transport"] },
];

describe("matchName", () => {
  it("matches exactly, ignoring case and spacing", () => {
    expect(matchName("  FOOD ", options)).toEqual({ id: "food", exact: true });
    expect(matchName("daily  /  food", options)).toEqual({ id: "food", exact: true });
  });

  it("guesses a close match only when there is one", () => {
    expect(matchName("Fod", options)).toEqual({ id: "food", exact: false });
    expect(matchName("Trasnport", options)).toEqual({ id: "transport", exact: false });
    expect(matchName("Fodo", options)).toEqual({ id: "food", exact: false });
    expect(matchName("Tran", options)).toEqual({ id: "transport", exact: false });
    expect(matchName("Ba", options)).toBeNull();
  });

  it("leaves unknown or empty text unmatched", () => {
    expect(matchName("Gopay2", options)).toBeNull();
    expect(matchName("", options)).toBeNull();
    expect(matchName("F", options)).toBeNull();
  });
});

describe("parsePaste", () => {
  const row = (over: object) => ({ type: "expense", item: "", amount: "", category: "", budget: "", fund: "", toFund: "", ...over });

  it("reads tab and semicolon columns, and a bare trailing amount", () => {
    expect(parsePaste("Kopi\t18rb\tFood\n\nNasi; 25.000 ; Food ; Meals ; Cash\nKopi susu 1,5jt")).toEqual([
      row({ item: "Kopi", amount: "18rb", category: "Food" }),
      row({ item: "Nasi", amount: "25.000", category: "Food", budget: "Meals", fund: "Cash" }),
      row({ item: "Kopi susu", amount: "1,5jt" }),
    ]);
  });

  it("takes the type from a sign before the item or the amount", () => {
    expect(parsePaste("+Gaji; 5jt\nKopi -18k\n~ Tabungan 1m\nNasi +25rb").map((r) => [r.type, r.item, r.amount])).toEqual([
      ["income", "Gaji", "5jt"],
      ["expense", "Kopi", "18k"],
      ["saving", "Tabungan", "1m"],
      ["income", "Nasi", "25rb"],
    ]);
  });

  it("reads the amount first when the last word isn't one", () => {
    expect(parsePaste("-15k mama lika\n-830k ram\n2 kopi 18k\n15k; Mama Lika; Food\n-30.08k pertalite").map((r) => [r.type, r.item, r.amount, r.category])).toEqual([
      ["expense", "mama lika", "15k", ""],
      ["expense", "ram", "830k", ""],
      ["expense", "2 kopi", "18k", ""],
      ["expense", "Mama Lika", "15k", "Food"],
      ["expense", "pertalite", "30.08k", ""],
    ]);
  });

  it("reads a transfer's columns as Funds: one is where it goes, two are from and to", () => {
    expect(parsePaste("=Top up; 100k; Gopay\n=Move; 1jt; Jago; Cash")).toEqual([
      row({ type: "transfer", item: "Top up", amount: "100k", toFund: "Gopay" }),
      row({ type: "transfer", item: "Move", amount: "1jt", fund: "Jago", toFund: "Cash" }),
    ]);
  });
});
