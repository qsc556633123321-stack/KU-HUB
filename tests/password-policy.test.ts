import { expect, test } from "vitest";
import { passwordIssue } from "../src/identity/password-policy";

test("KU ID counts Unicode code points and allows spaces in phrases", () => {
  expect(passwordIssue("a".repeat(6) + "🚲")).toBe("還差 1 個字元");
  expect(passwordIssue("清晨帶著兩隻小貓去河邊散步 看日出")).toBe("");
  expect(passwordIssue("river wind kite")).toBe("");
  expect(passwordIssue("river wind kite" + "x".repeat(113))).toBe("");
  expect(passwordIssue("river wind kite" + "x".repeat(114))).not.toBe("");
});

test("Members can choose eight characters without composition requirements", () => {
  expect(passwordIssue("seabird")).toBe("還差 1 個字元");
  expect(passwordIssue("seabirds")).toBe("");
  expect(passwordIssue("今天搭車去看夕陽")).toBe("");
  expect(passwordIssue("星光一路陪我走🚲")).toBe("");
});

test("KU ID rejects simple repeated, sequential and predictable passwords", () => {
  for (const value of [
    " ".repeat(8),
    "12345678",
    "87654321",
    "Password",
    "qwertyui",
    "1qaz2wsx",
    "admin123",
    "abcd1234",
    "123456789012345",
    "測試".repeat(8),
    "ＰＡＳＳＷＯＲＤ1234567",
    "KUHUB1234567890",
  ]) {
    expect(passwordIssue(value)).toContain("容易猜到");
  }
});
