import type { IbanValidationResult } from "../storage/types";

const IBAN_LENGTH_BY_COUNTRY: Record<string, number> = {
  AD: 24,
  AE: 23,
  AL: 28,
  AT: 20,
  AZ: 28,
  BA: 20,
  BE: 16,
  BG: 22,
  BH: 22,
  BR: 29,
  BY: 28,
  CH: 21,
  CR: 22,
  CY: 28,
  CZ: 24,
  DE: 22,
  DK: 18,
  DO: 28,
  EE: 20,
  EG: 29,
  ES: 24,
  FI: 18,
  FO: 18,
  FR: 27,
  GB: 22,
  GE: 22,
  GI: 23,
  GL: 18,
  GR: 27,
  GT: 28,
  HR: 21,
  HU: 28,
  IE: 22,
  IL: 23,
  IQ: 23,
  IS: 26,
  IT: 27,
  JO: 30,
  KW: 30,
  KZ: 20,
  LB: 28,
  LC: 32,
  LI: 21,
  LT: 20,
  LU: 20,
  LV: 21,
  LY: 25,
  MC: 27,
  MD: 24,
  ME: 22,
  MK: 19,
  MR: 27,
  MT: 31,
  MU: 30,
  NL: 18,
  NO: 15,
  PK: 24,
  PL: 28,
  PS: 29,
  PT: 25,
  QA: 29,
  RO: 24,
  RS: 22,
  SA: 24,
  SC: 31,
  SD: 18,
  SE: 24,
  SI: 19,
  SK: 24,
  SM: 27,
  ST: 25,
  SV: 28,
  TL: 23,
  TN: 24,
  TR: 26,
  UA: 29,
  VA: 22,
  VG: 24,
  XK: 20,
};

export function normalizeIban(raw: string): string {
  return raw.replace(/[\s-]+/g, "").toUpperCase();
}

export function formatIbanGrouped(normalized: string): string {
  if (!normalized) return "";
  return normalized.replace(/(.{4})/g, "$1 ").trim();
}

export function maskIban(rawOrNormalized: string): string {
  const clean = normalizeIban(rawOrNormalized);
  if (!clean) return "MISSING";
  if (clean.length <= 8) return `${clean.slice(0, 2)}****`;
  const prefix = clean.slice(0, 4);
  const suffix = clean.slice(-4);
  return `${prefix} **** **** ${suffix}`;
}

export function computeIbanMod97(normalized: string): number {
  const rearranged = `${normalized.slice(4)}${normalized.slice(0, 4)}`;
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const ch = rearranged.charCodeAt(i);
    if (ch >= 48 && ch <= 57) {
      remainder = (remainder * 10 + (ch - 48)) % 97;
    } else if (ch >= 65 && ch <= 90) {
      const value = ch - 55;
      remainder = (remainder * 100 + value) % 97;
    } else {
      return -1;
    }
  }
  return remainder;
}

export function validateIban(raw: string): IbanValidationResult {
  const normalized = normalizeIban(raw);
  if (!normalized) {
    return {
      raw,
      normalized: "",
      masked: "MISSING",
      isPresent: false,
      isFormatValid: false,
      isChecksumValid: false,
      countryCode: "",
      errorReason: "IBAN is missing for payable employee row.",
    };
  }

  const countryCode = normalized.slice(0, 2);
  const expectedLength = IBAN_LENGTH_BY_COUNTRY[countryCode];
  const basicShape = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(normalized);

  if (!basicShape) {
    return {
      raw,
      normalized,
      masked: maskIban(normalized),
      isPresent: true,
      isFormatValid: false,
      isChecksumValid: false,
      countryCode,
      errorReason: `Malformed IBAN structure for '${normalized}'.`,
    };
  }

  if (expectedLength && normalized.length !== expectedLength) {
    return {
      raw,
      normalized,
      masked: maskIban(normalized),
      isPresent: true,
      isFormatValid: false,
      isChecksumValid: false,
      countryCode,
      errorReason: `Invalid ${countryCode} IBAN length (${normalized.length} chars, expected ${expectedLength}).`,
    };
  }

  const mod97 = computeIbanMod97(normalized);
  const isChecksumValid = mod97 === 1;

  return {
    raw,
    normalized,
    masked: maskIban(normalized),
    isPresent: true,
    isFormatValid: true,
    isChecksumValid,
    countryCode,
    errorReason: isChecksumValid
      ? null
      : `ISO 13616 mod-97 check failed (remainder ${mod97}, expected 1).`,
  };
}
