// Only plain North American numbers are reformatted. Extensions and other
// annotations remain visible exactly as entered.
export function formatPhone(value: string | null | undefined): string {
  if (!value) return value ?? "";
  if (/[a-zA-Z#;]/.test(value)) return value;
  const digits = value.replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (national.length !== 10) return value;
  return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
}
