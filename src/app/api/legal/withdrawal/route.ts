import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { sendWithdrawalRequestEmail } from '@/lib/email';
import { LEGAL_ENTITY } from '@/lib/legal-entity';

const bodySchema = z.object({
  name: z.string().min(2).max(200),
  email: z.string().email().max(320),
  orderDate: z.string().max(32).optional(),
  description: z.string().min(10).max(4000),
});

export async function POST(request: NextRequest) {
  const rateLimitResult = await rateLimit(request, 'auth');
  if (!rateLimitResult.success && rateLimitResult.response) {
    return rateLimitResult.response;
  }

  try {
    const json = await request.json();
    const parsed = bodySchema.parse(json);
    const result = await sendWithdrawalRequestEmail(parsed);
    if (!result.success) {
      return NextResponse.json(
        { error: 'Widerruf konnte nicht übermittelt werden. Bitte kontaktieren Sie uns per E-Mail.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: true, notice: LEGAL_ENTITY.companyName });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Ungültige Eingaben.' }, { status: 400 });
    }
    console.error('[withdrawal]', err);
    return NextResponse.json({ error: 'Interner Fehler.' }, { status: 500 });
  }
}