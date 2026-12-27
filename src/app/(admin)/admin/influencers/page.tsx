import { redirect } from 'next/navigation';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { loadInfluencerStats } from '@/lib/influencer-stats';
import { InfluencersClient } from './InfluencersClient';

export default async function AdminInfluencersPage() {
  const session = await getCurrentSession();
  if (!session?.user?.email) redirect('/login');

  const user = await prisma.user.findUnique({ where: { email: session.user.email } });
  if (!user || user.role !== 'ADMIN') redirect('/dashboard');

  const influencers = await loadInfluencerStats();
  return <InfluencersClient initial={influencers} />;
}
