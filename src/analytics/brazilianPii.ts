/**
 * What it is: redaction patterns for Brazilian personal data: CNPJ, CPF and phone numbers.
 * Why it exists: the SDK's own redaction covers email and US-style numbers, but lets these three through.
 * Used by: analyticsWiring.ts (AIConfig.customRedactionPatterns).
 */

/** The SDK applies these in order to message text and to tool input and output. */
export const BRAZILIAN_PII_PATTERNS: { pattern: string; replacement: string }[] = [
  // CNPJ first: it is the longest. 12.345.678/0001-95 or 12345678000195.
  { pattern: String.raw`\b\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}\b`, replacement: '[cnpj]' },
  // CPF: 123.456.789-09, 12345678909, or with spaces, slashes or commas between the groups. No comma or dot before
  // the last two digits: that is how a money amount ends (123.456.789,09).
  { pattern: String.raw`\b\d{3}(?:\s+|[.,/])?\d{3}(?:\s+|[.,/])?\d{3}(?:\s+|[/-])?\d{2}\b`, replacement: '[cpf]' },
  // Phone with area code: (11) 91234-5678, +55 11 91234-5678, 11 3456-7890, 11.91234.5678.
  { pattern: String.raw`(?:\+55[\s.-]?)?(?:\(\d{2}\)|\b\d{2})[\s.-]?(?:9[\s.-]?)?\d{4}[\s.-]?\d{4}\b`, replacement: '[phone]' },
  // Without area code: a mobile (91234-5678, 9 1234 5678, 912345678) or a landline (3456-7890). Eight digits need a
  // separator, so an amount in cents stays; a hyphen or letter on either side means it is part of an id.
  { pattern: String.raw`(?<![\w-])(?:9[\s.-]?\d{4}[\s.-]?\d{4}|\d{4}[\s.-]\d{4})(?![\w-])`, replacement: '[phone]' },
];
