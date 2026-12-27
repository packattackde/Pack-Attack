'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/use-toast';
import { useTranslations } from 'next-intl';
import { 
  Coins, 
  Euro, 
  Sparkles, 
  Zap, 
  Crown, 
  Star, 
  Shield,
  Clock,
  CheckCircle2,
  ArrowRight,
  Flame,
  TrendingUp,
  Package,
  Swords,
  Rocket,
  AlertCircle,
  CreditCard,
  Loader2,
} from 'lucide-react';
import Link from 'next/link';
import { emitCoinBalanceUpdate } from '@/lib/coin-events';
import { RedeemCodeCard } from './RedeemCodeCard';

type CoinPackage = {
  amount: number;
  price: number;
  popular?: boolean;
  bestValue?: boolean;
  icon: typeof Coins;
  gradient: string;
  shadowColor: string;
  // Lowercased, this is the message key under coins.packages.*
  label: 'Starter' | 'Basic' | 'Popular' | 'Pro' | 'Premium' | 'Ultimate';
};

const coinPackages: CoinPackage[] = [
  { 
    amount: 25, 
    price: 5, 
    icon: Coins,
    gradient: 'from-slate-500 to-slate-600',
    shadowColor: 'shadow-slate-500/20',
    label: 'Starter',
  },
  { 
    amount: 50, 
    price: 10, 
    icon: Star,
    gradient: 'from-blue-500 to-blue-600',
    shadowColor: 'shadow-blue-500/20',
    label: 'Basic',
  },
  { 
    amount: 125, 
    price: 25, 
    popular: true,
    icon: Zap,
    gradient: 'from-purple-500 to-pink-500',
    shadowColor: 'shadow-purple-500/30',
    label: 'Popular',
  },
  { 
    amount: 250, 
    price: 50, 
    icon: Flame,
    gradient: 'from-orange-500 to-red-500',
    shadowColor: 'shadow-orange-500/20',
    label: 'Pro',
  },
  { 
    amount: 500, 
    price: 100, 
    bestValue: true,
    icon: Crown,
    gradient: 'from-amber-400 to-yellow-500',
    shadowColor: 'shadow-amber-500/30',
    label: 'Premium',
  },
  { 
    amount: 1250, 
    price: 250, 
    icon: Rocket,
    gradient: 'from-[#8b5cf6] to-[#8b5cf6]',
    shadowColor: 'shadow-[#ff2ea6]/20',
    label: 'Ultimate',
  },
];

function PurchaseCoinsContent() {
  const t = useTranslations('coins');
  const { addToast } = useToast();
  const searchParams = useSearchParams();
  const [userCoins, setUserCoins] = useState<number | null>(null);
  const [selectedPackage, setSelectedPackage] = useState<CoinPackage>(coinPackages[2]);
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [stripeConfigured, setStripeConfigured] = useState<boolean | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Fetch user coins and check Stripe config
  useEffect(() => {
    setMounted(true);
    
    // Fetch user coins
    fetch('/api/user/coins')
      .then((res) => res.json())
      .then((data) => {
        if (data.coins !== undefined) {
          setUserCoins(data.coins);
        }
      })
      .catch(console.error);

    // Check if Stripe is configured
    fetch('/api/payments/stripe/config')
      .then((res) => {
        setStripeConfigured(res.ok);
      })
      .catch(() => setStripeConfigured(false));
  }, []);

  // Handle successful payment redirect
  useEffect(() => {
    const success = searchParams.get('success');
    const sessionId = searchParams.get('session_id');
    const cancelled = searchParams.get('cancelled');

    if (cancelled === 'true') {
      addToast({
        title: t('paymentCancelled'),
        description: t('paymentCancelledDesc'),
      });
      // Clean URL
      window.history.replaceState({}, '', '/purchase-coins');
      return;
    }

    if (success === 'true' && sessionId && !verifying) {
      setVerifying(true);
      
      // Verify the payment
      fetch('/api/payments/stripe/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.success) {
            addToast({
              title: t('paymentSuccess'),
              description: t('paymentSuccessDesc', { amount: data.coinsAdded?.toLocaleString() }),
            });
            setUserCoins(data.newBalance);
            emitCoinBalanceUpdate({ balance: data.newBalance });
          }
        })
        .catch((error) => {
          console.error('Error verifying payment:', error);
        })
        .finally(() => {
          setVerifying(false);
          // Clean URL
          window.history.replaceState({}, '', '/purchase-coins');
        });
    }
  }, [searchParams, addToast, verifying]);

  const handlePurchase = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payments/stripe/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ price: selectedPackage.price }),
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({
          title: 'Error',
          description: data.error || t('failedToCheckout'),
          variant: 'destructive',
        });
        return;
      }

      // Redirect to Stripe Checkout
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (error) {
      console.error('Error creating checkout:', error);
      addToast({
        title: 'Error',
        description: t('failedToStart'),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Header */}
      <div 
        className="text-center mb-16"
        style={{ 
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(20px)',
          transition: 'opacity 0.6s ease, transform 0.6s ease'
        }}
      >
        <div className="inline-flex items-center gap-2 px-5 py-2.5 mb-8 rounded-full bg-[#100d22] shadow-md border border-amber-500/20">
          <Sparkles className="w-5 h-5 text-amber-400" />
          <span className="text-amber-400 font-semibold">{t('badge')}</span>
        </div>
        <h1 className="text-3xl sm:text-5xl md:text-7xl font-bold mb-6 tracking-tight">
          <span className="text-white">{t('title')} </span>
        </h1>
        <p className="text-[#8888aa] text-xl leading-relaxed" style={{ maxWidth: '42rem', margin: '0 auto' }}>
          {t('subtitle')}
        </p>
      </div>

      {/* Current Balance Card */}
      {userCoins !== null && (
        <div 
          style={{ 
            maxWidth: '32rem',
            margin: '0 auto 4rem auto',
            opacity: mounted ? 1 : 0,
            transform: mounted ? 'translateY(0)' : 'translateY(20px)',
            transition: 'opacity 0.6s ease 150ms, transform 0.6s ease 150ms'
          }}
        >
          <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-3xl p-6 flex items-center justify-between border border-white/10">
            <div className="flex items-center gap-4">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/20 to-orange-500/20 border border-amber-500/20">
                <Coins className="w-7 h-7 text-amber-400" />
              </div>
              <div>
                <p className="text-sm text-[#8888aa] font-medium">{t('currentBalance')}</p>
                <p className="text-3xl font-bold text-white">{userCoins.toLocaleString()}</p>
              </div>
            </div>
            <Link 
              href="/dashboard" 
              className="hidden sm:flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[#f0f0f5] hover:text-white transition-all text-sm font-medium"
            >
              {t('dashboard')} <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      )}

      {userCoins !== null && <RedeemCodeCard onBalance={setUserCoins} />}

      {/* Section Title */}
      <h2 className="text-center text-[#8888aa] text-sm font-semibold uppercase tracking-wider mb-8">
        {t('choosePackage')}
      </h2>

      {/* Packages Grid */}
      <div 
        className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        style={{ 
          maxWidth: '1024px',
          margin: '0 auto',
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(20px)',
          transition: 'opacity 0.6s ease 300ms, transform 0.6s ease 300ms'
        }}
      >
        {coinPackages.map((pkg, index) => {
          const Icon = pkg.icon;
          const isSelected = selectedPackage.amount === pkg.amount;
          
          return (
            <button
              key={pkg.amount}
              onClick={() => setSelectedPackage(pkg)}
              className={`group relative text-left transition-all duration-300 ${
                isSelected 
                  ? 'scale-[1.02]' 
                  : 'hover:scale-[1.01]'
              }`}
              style={{ animationDelay: `${index * 80}ms` }}
            >
              <div className={`relative rounded-2xl overflow-hidden transition-all duration-300 ${
                isSelected 
                  ? `ring-2 ring-offset-2 ring-offset-[#06061a] ${pkg.gradient.includes('amber') ? 'ring-amber-500' : pkg.gradient.includes('purple') ? 'ring-purple-500' : pkg.gradient.includes('blue') ? 'ring-blue-500' : pkg.gradient.includes('orange') ? 'ring-orange-500' : pkg.gradient.includes('emerald') ? 'ring-[#ff2ea6]' : 'ring-slate-500'}` 
                  : ''
              }`}>
                
                {/* Badges */}
                {pkg.popular && (
                  <div className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-full bg-gradient-to-r from-purple-500 to-pink-500 text-white text-xs font-bold shadow-lg">
                    {t('popular')}
                  </div>
                )}
                {pkg.bestValue && (
                  <div className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-xs font-bold shadow-lg">
                    {t('bestValue')}
                  </div>
                )}

                {/* Card Background */}
                <div className={`absolute inset-0 bg-gradient-to-br ${pkg.gradient} opacity-[0.08] group-hover:opacity-[0.12] transition-opacity`} />
                <div className="absolute inset-0 bg-[#0c0a1c]/90" />

                {/* Card Content */}
                <div className="relative p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className={`p-2.5 rounded-xl bg-gradient-to-br ${pkg.gradient} shadow-lg ${pkg.shadowColor}`}>
                      <Icon className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <p className="text-white font-bold text-sm">{t(`packages.${pkg.label.toLowerCase() as Lowercase<CoinPackage['label']>}`)}</p>
                      <p className="text-[#8888aa] text-xs">{t('package')}</p>
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-bold text-white">{pkg.amount.toLocaleString()}</span>
                      <span className="text-[#8888aa] text-sm">coins</span>
                    </div>
                  </div>

                  <div className="h-px bg-gradient-to-r from-transparent via-white/10 to-transparent mb-4" />

                  <div className="flex items-center justify-between">
                    <div className="flex items-baseline gap-0.5">
                      <Euro className="w-4 h-4 text-white" />
                      <span className="text-xl font-bold text-white">{pkg.price}</span>
                    </div>
                    
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                      isSelected 
                        ? `bg-gradient-to-br ${pkg.gradient} border-transparent` 
                        : 'border-[rgba(255,255,255,0.06)] group-hover:border-[rgba(255,255,255,0.1)]'
                    }`}>
                      {isSelected && <CheckCircle2 className="w-3 h-3 text-white" />}
                    </div>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Clear separator */}
      <div className="w-full" style={{ clear: 'both', display: 'block', height: '80px' }} />

      {/* Divider */}
      <div className="max-w-xl mx-auto" style={{ display: 'block', marginBottom: '64px' }}>
        <div className="h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
      </div>

      {/* Purchase Summary */}
      <div 
        style={{ 
          width: '100%',
          display: 'flex',
          justifyContent: 'center',
          marginBottom: '96px',
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(20px)',
          transition: 'opacity 0.6s ease 450ms, transform 0.6s ease 450ms'
        }}
      >
        <div style={{ width: '100%', maxWidth: '28rem' }}>
        <div className={`relative rounded-3xl bg-[#0c0a1c]/80 backdrop-blur-xl border border-white/10 p-8 shadow-2xl`}>
          {/* Glow Effect */}
          <div className={`absolute -inset-0.5 bg-gradient-to-r ${selectedPackage.gradient} rounded-3xl blur opacity-20 -z-10`} />
          
          <div className="text-center mb-6">
            <p className="text-[#8888aa] text-sm font-medium uppercase tracking-wider mb-3">{t('yourPurchase')}</p>
            <div className="flex items-center justify-center gap-3">
              <div className={`p-2.5 rounded-xl bg-gradient-to-br ${selectedPackage.gradient}`}>
                <Coins className="w-6 h-6 text-white" />
              </div>
              <div className="text-left">
                <span className="text-3xl font-bold text-white">{selectedPackage.amount.toLocaleString()}</span>
                <p className="text-[#8888aa] text-sm">coins</p>
              </div>
            </div>
          </div>

          <div className="h-px bg-gradient-to-r from-transparent via-white/20 to-transparent mb-6" />

          <div className="flex items-center justify-between mb-6">
            <span className="text-[#8888aa]">{t('total')}</span>
            <div className="flex items-baseline gap-0.5">
              <Euro className="w-5 h-5 text-white" />
              <span className="text-2xl font-bold text-white">{selectedPackage.price}</span>
            </div>
          </div>

          {/* Stripe Payment Button */}
          {stripeConfigured === false ? (
            <div className="flex items-center justify-center gap-2 py-4 px-6 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400">
              <AlertCircle className="w-5 h-5" />
              <span>{t('paymentsNotConfigured')}</span>
            </div>
          ) : (
            <button
              onClick={handlePurchase}
              disabled={loading || verifying || stripeConfigured === null}
              className={`group relative w-full py-4 px-6 rounded-xl font-bold transition-all duration-300 ${
                loading || verifying
                  ? 'opacity-70 cursor-not-allowed' 
                  : 'hover:scale-[1.02] hover:shadow-2xl'
              } bg-gradient-to-r ${selectedPackage.gradient} text-white shadow-xl`}
            >
              <div className="absolute inset-0 bg-white/20 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity" />
              <span className="relative flex items-center justify-center gap-2">
                {loading || verifying ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    {verifying ? t('verifying') : t('redirecting')}
                  </>
                ) : (
                  <>
                    <CreditCard className="w-5 h-5" />
                    {t('payWithCard')}
                  </>
                )}
              </span>
            </button>
          )}

          <div className="flex items-center justify-center gap-6 mt-6 text-[#8888aa] text-xs">
            <div className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5" />
              <span>{t('secure')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{t('instant')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('verified')}</span>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* Features Section */}
      <div 
        style={{ 
          maxWidth: '896px', 
          margin: '0 auto',
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(20px)',
          transition: 'opacity 0.6s ease 600ms, transform 0.6s ease 600ms'
        }}
      >
        <h2 className="text-center text-2xl md:text-3xl font-bold text-white mb-4">
          {t('whatCanYouDo')}
        </h2>
        <p className="text-center text-[#8888aa] mb-10 max-w-xl mx-auto">
          {t('coinsUsageDesc')}
        </p>
        
        <div className="grid gap-6 md:grid-cols-3">
          {[
            { 
              icon: Package, 
              title: t('features.openPacks'), 
              description: t('features.openPacksDesc'),
              gradient: 'from-blue-500 to-cyan-500'
            },
            { 
              icon: Swords, 
              title: t('features.joinBattles'), 
              description: t('features.joinBattlesDesc'),
              gradient: 'from-purple-500 to-pink-500'
            },
            { 
              icon: TrendingUp, 
              title: t('features.winRealCards'), 
              description: t('features.winRealCardsDesc'),
              gradient: 'from-[#8b5cf6] to-[#8b5cf6]'
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div 
                key={item.title}
                className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-2xl p-6 text-center hover:bg-[#100d22] transition-colors"
              >
                <div className={`inline-flex items-center justify-center w-14 h-14 rounded-xl bg-gradient-to-br ${item.gradient} mb-5 shadow-lg`}>
                  <Icon className="w-7 h-7 text-white" />
                </div>
                <h3 className="text-white font-bold text-lg mb-2">{item.title}</h3>
                <p className="text-[#8888aa] text-sm leading-relaxed">{item.description}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Stripe Note */}
      <div className="text-center mt-16">
        <div className="inline-flex items-center gap-2 text-[#8888aa] text-sm">
          <Shield className="w-4 h-4" />
          <span>{t('stripeSecure')}</span>
        </div>
      </div>
    </>
  );
}

// Loading fallback
function LoadingFallback() {
  return (
    <div className="text-center py-20">
      <Loader2 className="w-10 h-10 text-amber-400 animate-spin mx-auto mb-4" />
      <p className="text-[#8888aa]">Loading...</p>
    </div>
  );
}

export default function PurchaseCoinsPage() {
  return (
    <div className="min-h-screen font-display">
      {/* Background Effects */}
      <div className="fixed inset-0 bg-grid opacity-20 pointer-events-none" />
      <div className="fixed inset-0 radial-gradient pointer-events-none" />

      <div className="relative container py-16 md:py-24">
        <Suspense fallback={<LoadingFallback />}>
          <PurchaseCoinsContent />
        </Suspense>
      </div>
    </div>
  );
}
