import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Receipt } from 'lucide-react';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { BillingClient } from './BillingClient';

export default async function AdminBillingPage() {
  const session = await getCurrentSession();
  if (!session?.user?.email) {
    redirect('/login');
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
  });

  if (!user || user.role !== 'ADMIN') {
    redirect('/dashboard');
  }

  return (
    <div className="min-h-screen font-display">
      <div className="fixed inset-0 bg-grid opacity-30" />
      <div className="fixed inset-0 radial-gradient" />

      <div className="relative container py-12">
        <Link
          href="/admin"
          className="inline-flex items-center gap-2 text-[#8888aa] hover:text-white transition-colors mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Admin
        </Link>

        <div className="mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 mb-4 rounded-full bg-[#100d22] border border-[rgba(255,255,255,0.12)] text-sm">
            <Receipt className="w-4 h-4 text-[#ff2ea6]" />
            <span className="text-[#f0f0f5]">Admin · Finanzen</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-bold mb-3">
            <span className="text-white">Rechnungen & </span>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-400">
              Rückerstattungen
            </span>
          </h1>
          <p className="text-[#8888aa] text-lg max-w-2xl">
            Coin-Käufe, Versand in Euro, Gutschriften, E-Mail-Status und Erstattungen über Stripe/PayPal.
          </p>
        </div>

        <BillingClient />
      </div>
    </div>
  );
}