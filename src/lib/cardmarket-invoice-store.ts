import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import path from 'path';

const MAX_BYTES = 8 * 1024 * 1024;

export type StoredInvoice = {
  fileName: string;
  originalName: string;
  contentType: string;
};

function invoiceDir(): string {
  return process.env.CARDMARKET_INVOICE_DIR?.trim() || path.join(process.cwd(), 'data', 'cardmarket-invoices');
}

function safeOriginalName(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return base || 'cardmarket-invoice';
}

function detectInvoice(buffer: Buffer): { ext: string; contentType: string } | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { ext: '.pdf', contentType: 'application/pdf' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: '.png', contentType: 'image/png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', contentType: 'image/jpeg' };
  }
  return null;
}

export async function saveCardmarketInvoice(
  orderId: string,
  originalName: string,
  buffer: Buffer
): Promise<StoredInvoice> {
  if (buffer.length === 0 || buffer.length > MAX_BYTES) {
    throw new Error('Invoice must be a PDF, PNG, or JPG up to 8 MB.');
  }
  const kind = detectInvoice(buffer);
  if (!kind) {
    throw new Error('Invoice must be a PDF, PNG, or JPG.');
  }
  const dir = invoiceDir();
  await mkdir(dir, { recursive: true });
  const fileName = `${orderId}-${Date.now()}${kind.ext}`;
  await writeFile(path.join(dir, fileName), buffer);
  return {
    fileName,
    originalName: safeOriginalName(originalName),
    contentType: kind.contentType,
  };
}

export async function readCardmarketInvoice(fileName: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!/^[a-zA-Z0-9._-]+$/.test(fileName)) return null;
  try {
    const buffer = await readFile(path.join(invoiceDir(), fileName));
    const kind = detectInvoice(buffer);
    if (!kind) return null;
    return { buffer, contentType: kind.contentType };
  } catch {
    return null;
  }
}

export async function deleteCardmarketInvoice(fileName: string | null | undefined): Promise<void> {
  if (!fileName || !/^[a-zA-Z0-9._-]+$/.test(fileName)) return;
  await unlink(path.join(invoiceDir(), fileName)).catch(() => undefined);
}
