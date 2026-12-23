import { randomBytes } from "node:crypto"

/** 32 random letters after the prefix: a message key may not hold anything that looks like a phone number. */
export const letterId = (prefix: string): string =>
  `${prefix}_${randomBytes(16)
    .toString("hex")
    .replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)] as string)}`
