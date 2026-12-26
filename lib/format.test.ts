import { describe, expect, it } from "vitest";
import { amountHint, formatAmountInput, formatDate, formatMoney, formatPercent, formatQuantity, ordinalSuffix, parseAmount } from "./format";

describe("id-ID formatters", () => {
  it("formats money with dot thousands and no decimals", () => {
    expect(formatMoney(1234567)).toBe("Rp 1.234.567");
    expect(formatMoney(-1234567)).toBe("-Rp 1.234.567");
    expect(formatMoney(0)).toBe("Rp 0");
    expect(formatMoney(BigInt("9007199254740993"))).toBe("Rp 9.007.199.254.740.993");
  });

  it("rounds stray fractions instead of showing decimals", () => {
    expect(formatMoney(1234.6)).toBe("Rp 1.235");
  });

  it("formats quantities and percentages with a comma", () => {
    expect(formatQuantity(22.5)).toBe("22,5");
    expect(formatQuantity("22.500")).toBe("22,5");
    expect(formatPercent(0.125)).toBe("12,5%");
  });

  it("keeps dates in English without shifting the day", () => {
    expect(formatDate("2026-09-25")).toBe("Fri, Sep 25");
    expect(formatDate("2026-01-01")).toBe("Thu, Jan 1");
  });
});

describe("amountHint", () => {
  it("suggests a comma for a dot used as a decimal point", () => {
    expect(amountHint("30.08k")).toBe("Did you mean 30,08k?");
    expect(amountHint(" 1.5jt ")).toBe("Did you mean 1,5jt?");
  });

  it("stays quiet when a comma wouldn't help", () => {
    expect(amountHint("12.34")).toBeNull(); // 12,34 is a fraction of a rupiah
    expect(amountHint("abc")).toBeNull();
    expect(amountHint("50rb")).toBeNull();
  });
});

describe("parseAmount", () => {
  it.each([
    ["50rb", 50_000],
    ["50k", 50_000],
    ["1,5jt", 1_500_000],
    ["1.234.567", 1_234_567],
    ["50.000", 50_000],
    ["1.234", 1_234],
    ["1000", 1_000],
    ["0", 0],
    ["1,1jt", 1_100_000],
    ["2,75rb", 2_750],
    ["1.500rb", 1_500_000],
    ["1,25k", 1_250],
    ["Rp 1.234.567", 1_234_567],
    ["Rp50rb", 50_000],
    ["rp. 50.000", 50_000],
    [" 50 RB ", 50_000],
    ["1,5JT", 1_500_000],
    ["1,5m", 1_500_000],
    ["2M", 2_000_000],
    ["1.234,00", 1_234],
    ["Rp 1.234.567", 1_234_567],
    ["-50rb", -50_000],
    ["-Rp 1.234.567", -1_234_567],
  ])("reads %j as %d", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each([
    "",
    "abc",
    "rb",
    "1.5jt", // a dot only groups thousands
    "1,234,567", // English grouping
    "12.34",
    "1.23.456",
    "1,5", // half a rupiah
    "1.234,50",
    "1,2345k",
    "50rbu",
    "--5",
    "99999999999999999",
  ])("rejects %j", (input) => {
    expect(parseAmount(input)).toBeNull();
  });

  it("round-trips every formatted value", () => {
    for (const value of [0, 37_000, 3_789_316, -1_234_567]) {
      expect(parseAmount(formatMoney(value))).toBe(value);
    }
  });
});

describe("formatAmountInput", () => {
  it.each([
    ["1500000", "1.500.000"],
    ["1.5000", "15.000"],
    ["007", "7"],
    ["0", "0"],
    ["", ""],
    ["50rb", "50rb"],
    ["1,5jt", "1,5jt"],
    ["1.500rb", "1.500rb"],
  ])("%s becomes %s", (input, expected) => {
    expect(formatAmountInput(input)).toBe(expected);
  });
});

describe("ordinalSuffix", () => {
  it("handles the teens and the 21st to 31st", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 25, 31].map((n) => `${n}${ordinalSuffix(n)}`)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "25th", "31st",
    ]);
  });
});
