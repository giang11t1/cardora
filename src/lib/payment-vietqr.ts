function fields(bytes: Uint8Array): Map<string, Uint8Array> | null {
  const result = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  for (let offset = 0; offset < bytes.length;) {
    if (offset + 4 > bytes.length) return null;
    const header = decoder.decode(bytes.subarray(offset, offset + 4));
    if (!/^\d{4}$/.test(header)) return null;
    const id = header.slice(0, 2);
    const end = offset + 4 + Number(header.slice(2));
    if (end > bytes.length || result.has(id)) return null;
    result.set(id, bytes.subarray(offset + 4, end));
    offset = end;
  }
  return result;
}

export function vietQrAccountNumber(qrCode: string): string | null {
  const decoder = new TextDecoder();
  const root = fields(new TextEncoder().encode(qrCode));
  const merchant = root?.get("38");
  if (!merchant) return null;
  const info = fields(merchant);
  if (!info || decoder.decode(info.get("00")) !== "A000000727"
    || decoder.decode(info.get("02")) !== "QRIBFTTA") return null;
  const recipient = info.get("01");
  const account = recipient && fields(recipient)?.get("01");
  const number = account && decoder.decode(account);
  return number && /^[a-z0-9]{1,32}$/i.test(number) ? number : null;
}
