// Used only for new member passwords. Existing credentials must remain usable.
export const minPassword = 8;
export const maxPassword = 128;

export function passwordIssue(value: string): string {
  if (value.length > maxPassword) return "密碼最多 128 個字元。";
  const remaining = minPassword - Array.from(value).length;
  if (remaining > 0) return `還差 ${remaining} 個字元`;
  const normalized = value.normalize("NFKC").toLowerCase().replace(/\s/gu, "");
  if (
    normalized.length < 4 ||
    /^(.{1,8})\1+$/u.test(normalized) ||
    "1234567890".repeat(14).includes(normalized) ||
    "0987654321".repeat(14).includes(normalized) ||
    "qwertyuiopasdfghjklzxcvbnm".includes(normalized) ||
    "abcdefghijklmnopqrstuvwxyz".repeat(6).includes(normalized) ||
    /^(?:password|p@ssw0rd|passw0rd|qwerty|letmein|iloveyou|kuhub|admin|welcome|abc|abcd|1q2w3e4r|1qaz2wsx)[\d!@#$._-]*$/.test(normalized)
  )
    return "這組密碼容易猜到，請換一組。";
  return "";
}
