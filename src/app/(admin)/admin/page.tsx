import { redirect } from 'next/navigation';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { Package, Swords, Users, Mail, ShieldCheck, Coins, TrendingUp, ShoppingCart, Tag, Store, Wallet, MessageSquare, MessageCircle, BarChart3, Receipt } from 'lucide-react';

export default async function AdminDashboard() {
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

  const [boxCount, battleCount, userCount, emailCount, verifiedCount, totalCoins, orderCount, pendingOrders, shopCount, openFeedbackCount] = await Promise.all([
    prisma.box.count(),
    prisma.battle.count(),
    prisma.user.count({ where: { isBot: false } }),
    prisma.emailLog.count(),
    prisma.user.count({ where: { emailVerified: true, isBot: false } }),
    prisma.user.aggregate({ where: { isBot: false }, _sum: { coins: true } }),
    prisma.order.count(),
    prisma.order.count({ where: { status: 'PENDING' } }),
    prisma.shop.count(),
    prisma.feedback.count({ where: { status: 'OPEN' } }),
  ]);

  return (
    <div className="min-h-screen font-display">
      {/* Background Effects */}
      <div className="fixed inset-0 bg-grid opacity-30" />
      <div className="fixed inset-0 radial-gradient" />

      <div className="relative container py-12">
        {/* Header */}
        <div className="mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 mb-4 rounded-full bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md text-sm">
            <ShieldCheck className="w-4 h-4 text-purple-400" />
            <span className="text-[#f0f0f5]">Admin Panel</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-bold mb-3">
            <span className="text-white">Admin </span>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-400">Dashboard</span>
          </h1>
          <p className="text-[#8888aa] text-lg">Manage your PullForge platform</p>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4 mb-10">
          <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 text-center">
            <Package className="w-6 h-6 text-[#ff2ea6] mx-auto mb-2" />
            <div className="text-2xl font-bold text-white">{boxCount}</div>
            <div className="text-xs text-[#8888aa]">Boxes</div>
          </div>
          <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 text-center">
            <Swords className="w-6 h-6 text-purple-400 mx-auto mb-2" />
            <div className="text-2xl font-bold text-white">{battleCount}</div>
            <div className="text-xs text-[#8888aa]">Battles</div>
          </div>
          <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 text-center">
            <Users className="w-6 h-6 text-cyan-400 mx-auto mb-2" />
            <div className="text-2xl font-bold text-white">{userCount}</div>
            <div className="text-xs text-[#8888aa]">Users</div>
          </div>
          <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 text-center">
            <Store className="w-6 h-6 text-orange-400 mx-auto mb-2" />
            <div className="text-2xl font-bold text-white">{shopCount}</div>
            <div className="text-xs text-[#8888aa]">Shops</div>
          </div>
          <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 text-center">
            <TrendingUp className="w-6 h-6 text-[#E879F9] mx-auto mb-2" />
            <div className="text-2xl font-bold text-white">{verifiedCount}</div>
            <div className="text-xs text-[#8888aa]">Verified</div>
          </div>
          <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 text-center">
            <Mail className="w-6 h-6 text-pink-400 mx-auto mb-2" />
            <div className="text-2xl font-bold text-white">{emailCount}</div>
            <div className="text-xs text-[#8888aa]">Emails Sent</div>
          </div>
          <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 text-center">
            <Coins className="w-6 h-6 text-amber-400 mx-auto mb-2" />
            <div className="text-2xl font-bold text-white">{Number(totalCoins._sum.coins || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div className="text-xs text-[#8888aa]">Total Coins</div>
          </div>
        </div>

        {/* Management Cards */}
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          <Link href="/admin/billing" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-emerald-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-emerald-500/20 to-[#ff2ea6]/20">
              <Receipt className="w-6 h-6 text-emerald-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-emerald-400 transition-colors">Rechnungen & Rückerstattungen</h3>
            <p className="text-[#8888aa] text-sm">Versendete Rechnungen, Widerrufe und Shop-Erstattungen.</p>
          </Link>

          <Link href="/admin/orders" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-[#ff2ea6]/50 transition-all group relative">
            {pendingOrders > 0 && (
              <div className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 rounded-full flex items-center justify-center text-xs font-bold text-white">
                {pendingOrders}
              </div>
            )}
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-[#ff2ea6]/20 to-[#8b5cf6]/20">
              <ShoppingCart className="w-6 h-6 text-[#E879F9]" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-[#E879F9] transition-colors">Order Management</h3>
            <p className="text-[#8888aa] text-sm">View and process customer orders.</p>
          </Link>

          <Link href="/admin/shops" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-orange-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-orange-500/20 to-amber-500/20">
              <Store className="w-6 h-6 text-orange-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-orange-400 transition-colors">Shop Management</h3>
            <p className="text-[#8888aa] text-sm">Oversee card supplier shops, stock, and orders.</p>
          </Link>

          <Link href="/admin/boxes" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-[rgba(255,46,166,0.3)] transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-[rgba(255,46,166,0.1)] to-cyan-500/20">
              <Package className="w-6 h-6 text-[#ff2ea6]" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-[#ff2ea6] transition-colors">Box Management</h3>
            <p className="text-[#8888aa] text-sm">Create and manage boxes for users to open.</p>
          </Link>

          <Link href="/admin/users" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-cyan-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-cyan-500/20 to-[#8b5cf6]/20">
              <Users className="w-6 h-6 text-cyan-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-cyan-400 transition-colors">User Management</h3>
            <p className="text-[#8888aa] text-sm">View, edit, and manage user accounts.</p>
          </Link>

          <Link href="/admin/emails" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-pink-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-pink-500/20 to-rose-500/20">
              <Mail className="w-6 h-6 text-pink-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-pink-400 transition-colors">Email Management</h3>
            <p className="text-[#8888aa] text-sm">Send emails and view email history.</p>
          </Link>

          <Link href="/battles" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-purple-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-purple-500/20 to-violet-500/20">
              <Swords className="w-6 h-6 text-purple-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-purple-400 transition-colors">Battle Management</h3>
            <p className="text-[#8888aa] text-sm">View and manage ongoing battles.</p>
          </Link>

          <Link href="/admin/upsale-items" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-amber-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-amber-500/20 to-orange-500/20">
              <Tag className="w-6 h-6 text-amber-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-amber-400 transition-colors">Upsale Items</h3>
            <p className="text-[#8888aa] text-sm">Manage add-on products shown in cart.</p>
          </Link>

          <Link href="/admin/payouts" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-[#ff2ea6]/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-[#8b5cf6]/20 to-[#8b5cf6]/20">
              <Wallet className="w-6 h-6 text-[#E879F9]" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-[#E879F9] transition-colors">Shop Payouts</h3>
            <p className="text-[#8888aa] text-sm">Process payout requests from shop owners. 5 coins = 1 EUR.</p>
          </Link>

          <Link href="/admin/influencers" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-amber-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-amber-500/20 to-orange-500/20">
              <Coins className="w-6 h-6 text-amber-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-amber-400 transition-colors">Influencer codes</h3>
            <p className="text-[#8888aa] text-sm">Codes, payout rate, redemptions, and Umsatz.</p>
          </Link>

          <Link href="/admin/kpi" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-cyan-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-cyan-500/20 to-[#ff2ea6]/20">
              <BarChart3 className="w-6 h-6 text-cyan-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-cyan-400 transition-colors">KPI Command Center</h3>
            <p className="text-[#8888aa] text-sm">Erlöse, Packs, Battles, Reklamationen und HP-Traffic.</p>
          </Link>

          <Link href="/admin/feedback" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-[#ff2ea6]/50 transition-all group relative">
            {openFeedbackCount > 0 && (
              <div className="absolute -top-2 -right-2 w-6 h-6 bg-[#ff2ea6] rounded-full flex items-center justify-center text-xs font-bold text-white">
                {openFeedbackCount}
              </div>
            )}
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-[#7c3aed]/20 to-cyan-500/20">
              <MessageSquare className="w-6 h-6 text-[#E879F9]" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-[#E879F9] transition-colors">Feedback</h3>
            <p className="text-[#8888aa] text-sm">View and manage user feedback and reports.</p>
          </Link>

          <Link href="/admin/chat" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-indigo-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20">
              <MessageCircle className="w-6 h-6 text-indigo-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-indigo-400 transition-colors">Chat Moderation</h3>
            <p className="text-[#8888aa] text-sm">View chat history, manage bans and timeouts.</p>
          </Link>

          <Link href="/admin/info-texts" className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 hover:ring-2 hover:ring-cyan-500/50 transition-all group">
            <div className="inline-flex items-center justify-center w-12 h-12 mb-4 rounded-xl bg-gradient-to-br from-cyan-500/20 to-teal-500/20">
              <ShieldCheck className="w-6 h-6 text-cyan-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-cyan-400 transition-colors">Info Texts</h3>
            <p className="text-[#8888aa] text-sm">Edit help tooltips shown across the app.</p>
          </Link>
        </div>
      </div>
    </div>
  );
}
