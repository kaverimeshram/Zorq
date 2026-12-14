const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ALPHABET_MAP = new Map<string, number>(
  ALPHABET.split("").map((ch, idx) => [ch, idx])
);

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j]! << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }

  let output = "";
  for (const byte of bytes) {
    if (byte === 0) output += ALPHABET[0]!;
    else break;
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    output += ALPHABET[digits[i]!]!;
  }
  return output;
}

export function decodeBase58(input: string): Uint8Array {
  const trimmed = input.trim();
  if (trimmed.length === 0) return new Uint8Array(0);

  const bytes = [0];
  for (const ch of trimmed) {
    const val = ALPHABET_MAP.get(ch);
    if (val === undefined) {
      throw new Error(`Invalid Base58 character: "${ch}"`);
    }
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j]! * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  for (const ch of trimmed) {
    if (ch === ALPHABET[0]) bytes.push(0);
    else break;
  }

  return new Uint8Array(bytes.reverse());
}
