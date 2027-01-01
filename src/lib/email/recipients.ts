/** Accept a plain email address or an Outlook-style display name and address. */
export function parseRecipient(value: string): { name?: string; address: string } | undefined {
  const trimmed = value.trim();
  const named = /^([^<>\r\n]+)\s*<([^<>\s]+)>$/.exec(trimmed);
  const address = named?.[2] ?? trimmed;
  if (!/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(address)) return undefined;
  return { name: named?.[1].trim() || undefined, address };
}
