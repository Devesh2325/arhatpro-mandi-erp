import React, { useState } from 'react';
import { useLanguage, SUPPORTED_LANGUAGES } from '../context/LanguageContext';
import AuthModal from './AuthModal';
import { api } from '../api';
import { sanitizeText, isValidPhone } from '../utils/sanitize';
import { SITE_CONTACT, whatsappLink } from '../config/site';
import { useSite } from '../context/SiteContext';
import LatestPosts from '../components/LatestPosts';
import { PLAN_PRICES, TRIAL_DAYS, formatRupees } from '../constants/plans';
import {
  Sparkles,
  CheckCircle2,
  ArrowRight,
  Truck,
  Package,
  BookOpen,
  ShieldCheck,
  Phone,
  Mail,
  MapPin,
  MessageSquare,
  Zap,
  ChevronRight,
  Menu,
  X,
  Tag,
  Wallet,
  Sprout
} from 'lucide-react';

// Sample figures for the product preview card. Amounts are calculated, so they always add up.
const SAMPLE_AWAK_RATE = 550;
const SAMPLE_COMMISSION_PCT = 4;
const SAMPLE_SALES = [
  { buyerKey: 'landing.aggarwalFruitCoShop24', qty: 150, rate: 610 },
  { buyerKey: 'landing.sharmaKelaBhandar', qty: 120, rate: 600 },
  { buyerKey: 'landing.guptaColdStoreRetail', qty: 80, rate: 580 }
];
const SAMPLE_TOTAL_QTY = SAMPLE_SALES.reduce((sum, s) => sum + s.qty, 0);
const SAMPLE_GROSS = SAMPLE_SALES.reduce((sum, s) => sum + s.qty * s.rate, 0);
const SAMPLE_AWAK_COST = SAMPLE_TOTAL_QTY * SAMPLE_AWAK_RATE;
const SAMPLE_COMMISSION = Math.round(SAMPLE_GROSS * SAMPLE_COMMISSION_PCT / 100);
const SAMPLE_MARGIN = SAMPLE_GROSS - SAMPLE_AWAK_COST;
const SAMPLE_MARGIN_PCT = (SAMPLE_MARGIN / SAMPLE_GROSS * 100).toFixed(1);

// "How it works": one day in the mandi, in the order the app is used
const HOW_STEPS = [
  { id: 'Entry', icon: Truck, tone: 'emerald' },
  { id: 'Sale', icon: Tag, tone: 'amber' },
  { id: 'Patti', icon: Sprout, tone: 'teal' },
  { id: 'Money', icon: Wallet, tone: 'indigo' }
];
const HOW_TONES = {
  emerald: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
  amber: 'bg-amber-500/10 border-amber-500/30 text-amber-400',
  teal: 'bg-teal-500/10 border-teal-500/30 text-teal-400',
  indigo: 'bg-indigo-500/10 border-indigo-500/30 text-indigo-400'
};
const MADE_FOR = ['madeForFruitVeg', 'madeForBanana', 'madeForPotatoOnion', 'madeForGrain', 'madeForColdStore', 'madeForTraders'];

export default function LandingPage() {
  const { language, setLanguage, t } = useLanguage();
  // Sections, text, contact details and prices the super admin set (re-renders when they load)
  const { isSectionOn, blogCount } = useSite();
  // The Blog link shows whenever the super admin has the Blog section on (Website → Sections);
  // the "latest posts" block on this page only once a post is live.
  const showBlog = isSectionOn('blog');
  const navLinks = [
    ['solutions', 'landing.howNav', '#how'],
    ['features', 'landing.features', '#features'],
    ['pricing', 'landing.pricing', '#pricing'],
    ['blog', 'landing.blog', '/blog'],
    ['contact', 'landing.contactUs', '#contact']
  ].filter(([id]) => (id === 'blog' ? showBlog : isSectionOn(id)));

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState('login');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Quick Contact Form state
  const [contactForm, setContactForm] = useState({
    name: '',
    phone: '',
    mandiName: '',
    email: '',
    businessType: 'banana_store',
    message: ''
  });
  const [contactSubmitted, setContactSubmitted] = useState(false);
  const [contactSending, setContactSending] = useState(false);
  const [contactError, setContactError] = useState('');
  const helpdeskLink = whatsappLink(t('landing.whatsappPrefill'));

  const openAuth = (tab = 'login') => {
    setAuthModalTab(tab);
    setAuthModalOpen(true);
    setMobileMenuOpen(false);
  };

  const handleContactSubmit = async (e) => {
    e.preventDefault();
    setContactError('');
    const cleanName = sanitizeText(contactForm.name, 100);
    const cleanPhone = sanitizeText(contactForm.phone, 20);
    if (!cleanName || !cleanPhone) {
      setContactError(t('landing.pleaseFillNameMobileNumber'));
      return;
    }
    if (!isValidPhone(cleanPhone)) {
      setContactError(t('landing.pleaseEnterValidMobileNumber'));
      return;
    }
    const cleanEmail = sanitizeText(contactForm.email, 254).trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setContactError(t('landing.pleaseEnterValidEmail'));
      return;
    }
    setContactSending(true);
    try {
      await api.submitDemoRequest({
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        mandiName: sanitizeText(contactForm.mandiName, 120),
        businessType: contactForm.businessType,
        message: sanitizeText(contactForm.message, 500),
        language
      });
      setContactForm({ name: '', phone: '', mandiName: '', email: '', businessType: contactForm.businessType, message: '' });
      setContactSubmitted(true);
    } catch {
      setContactError(t('errors.demoRequest'));
    } finally {
      setContactSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-white">
      
      {/* ──────────────────────────────────────────────────────────────────────────
          1. STICKY NAVBAR
      ────────────────────────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 bg-slate-900/90 backdrop-blur-md border-b border-slate-800 transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">
          
          {/* Logo & Brand Identity */}
          <a href="/" aria-label={t('landing.home')} className="flex items-center gap-3 group">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-600 to-amber-500 flex items-center justify-center text-2xl shadow-lg shadow-emerald-900/30 group-hover:scale-105 transition-transform">
              🌾
            </div>
            <div>
              <div className="font-black text-xl tracking-tight text-white flex items-center gap-2">
                {t('landing.arhatpro')} <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold uppercase tracking-wider">{t('landing.mandiErp')}</span>
              </div>
              <p className="text-[10px] text-slate-400 font-medium">
                {t('landing.tagline')}
              </p>
            </div>
          </a>

          {/* Desktop Nav Links */}
          <nav className="hidden lg:flex items-center gap-8 text-sm font-bold text-slate-300">
            {navLinks.map(([id, label, href]) => (
              <a key={id} href={href} className="hover:text-emerald-400 transition-colors">
                {t(label)}
              </a>
            ))}
          </nav>

          {/* Right Header Actions */}
          <div className="hidden sm:flex items-center gap-3">
            {/* Language Switcher */}
            <div className="flex items-center bg-slate-800 border border-slate-700 px-2 py-1.5 rounded-xl text-xs font-bold text-slate-300">
              <span className="mr-1">🌐</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                aria-label={t('landing.selectLanguage')}
              >
                {SUPPORTED_LANGUAGES.map(lang => (
                  <option key={lang.code} value={lang.code} className="text-slate-900 bg-white">
                    {lang.flag} {lang.nativeName}
                  </option>
                ))}
              </select>
            </div>

            {/* Login Button */}
            <button
              onClick={() => openAuth('login')}
              className="px-4 py-2 text-xs font-bold text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl transition-all cursor-pointer"
            >
              {t('landing.login')}
            </button>

            {/* Start Free Trial / Onboarding CTA */}
            <button
              onClick={() => openAuth('signup')}
              className="px-5 py-2.5 text-xs font-black text-slate-950 bg-gradient-to-r from-emerald-400 to-teal-400 hover:from-emerald-300 hover:to-teal-300 rounded-xl shadow-lg shadow-emerald-500/20 transition-all cursor-pointer hover:scale-[1.02] flex items-center gap-1.5"
            >
              <span>{t('landing.startFreeTrial')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Mobile Right Controls (Language + Hamburger) */}
          <div className="lg:hidden flex items-center gap-2">
            <div className="sm:hidden flex items-center bg-slate-800 border border-slate-700 px-2 py-1.5 rounded-xl text-xs font-bold text-slate-300">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                aria-label={t('landing.selectLanguage')}
              >
                {SUPPORTED_LANGUAGES.map(lang => (
                  <option key={lang.code} value={lang.code} className="text-slate-900 bg-white">
                    {lang.flag} {lang.nativeName}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800"
              aria-label={mobileMenuOpen ? t('landing.closeMenu') : t('landing.openMenu')}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Mobile Slide-down Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-800 bg-slate-900/95 p-4 space-y-3 animate-fade-in text-sm font-bold">
            {navLinks.map(([id, label, href]) => (
              <a
                key={id}
                href={href}
                onClick={() => setMobileMenuOpen(false)}
                className="block p-2 hover:text-emerald-400"
              >
                {t(label)}
              </a>
            ))}

            <div className="pt-3 border-t border-slate-800 flex flex-col gap-2">
              <button
                onClick={() => openAuth('login')}
                className="w-full py-2.5 text-center bg-slate-800 text-white rounded-xl font-bold"
              >
                {t('landing.login')}
              </button>
              <button
                onClick={() => openAuth('signup')}
                className="w-full py-3 text-center bg-emerald-500 text-slate-950 rounded-xl font-black shadow-md flex items-center justify-center gap-2"
              >
                <span>{t('landing.startFreeOnboarding')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </header>


      {/* ──────────────────────────────────────────────────────────────────────────
          2. HERO SECTION
      ────────────────────────────────────────────────────────────────────────── */}
      {isSectionOn('hero') && (
      <section className="relative overflow-hidden pt-12 pb-20 lg:pt-20 lg:pb-28 bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950">
        
        {/* Glow backdrop shapes */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-emerald-500/10 rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute top-1/3 right-10 w-[300px] h-[300px] bg-amber-500/10 rounded-full blur-[100px] pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="text-center max-w-4xl mx-auto space-y-6">
            
            {/* Trust Pill */}
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-950/80 border border-emerald-500/30 text-emerald-400 text-xs font-bold uppercase tracking-wider shadow-inner">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
              <span>{t('landing.heroBadge')}</span>
            </div>

            {/* Main Headline */}
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-white tracking-tight leading-tight">
              {t('landing.completeDigitalPlatform')} <br />
              <span className="bg-gradient-to-r from-emerald-400 via-teal-300 to-amber-400 bg-clip-text text-transparent">
                {t('landing.mandiAgenciesStores')}
              </span>
            </h1>

            {/* Subhead */}
            <p className="text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed font-normal">
              {t('landing.purposeBuiltBananaStoresCold')}{' '}
              <span className="text-emerald-400 font-bold">{t('landing.yardAuctionsCrateTrackingDriver')}</span>{' '}
              {t('landing.text')}{' '}
              <span className="text-amber-300 font-bold">{t('landing.doubleEntryBahiKhataRokad')}</span>{' '}
              {t('landing.under1Minute')}
            </p>

            {/* CTAs */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 pt-4">
              <button
                onClick={() => openAuth('signup')}
                className="w-full sm:w-auto px-8 py-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 rounded-2xl font-black text-sm shadow-xl shadow-emerald-500/25 transition-all cursor-pointer hover:scale-105 flex items-center justify-center gap-2 group"
              >
                <span>{t('landing.startFreeOnboardingToday')}</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </button>

              <button
                type="button"
                onClick={() => openAuth('login')}
                className="w-full sm:w-auto px-8 py-4 bg-slate-800/90 hover:bg-slate-700/90 text-white border border-slate-700 rounded-2xl font-bold text-sm transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <span>🔐 {t('landing.merchantLogin')}</span>
              </button>
            </div>

            {/* Trust Metrics Grid */}
            <div className="pt-10 grid grid-cols-2 md:grid-cols-4 gap-4 max-w-3xl mx-auto text-left">
              {[
                ['1', 'landing.statOneScreen', 'text-emerald-400'],
                [String(SUPPORTED_LANGUAGES.length), 'landing.statLanguages', 'text-amber-400'],
                [t('landing.statCloudAccessValue'), 'landing.statCloudAccess', 'text-teal-400'],
                [String(TRIAL_DAYS), 'landing.statTrialDays', 'text-indigo-400']
              ].map(([value, label, tone]) => (
                <div key={label} className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/60 backdrop-blur-xs">
                  <div className={`text-2xl font-black ${tone}`}>{value}</div>
                  <div className="text-xs text-slate-400 font-medium mt-0.5">{t(label)}</div>
                </div>
              ))}
            </div>

          </div>

          {/* Interactive Hero Preview Card Mockup */}
          <div className="mt-14 max-w-5xl mx-auto bg-slate-800/80 rounded-3xl p-3 sm:p-5 border border-slate-700 shadow-2xl backdrop-blur-md">
            
            {/* Fake browser bar */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/60 px-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-rose-500" />
                <span className="w-3 h-3 rounded-full bg-amber-500" />
                <span className="w-3 h-3 rounded-full bg-emerald-500" />
                <span className="text-slate-400 font-mono text-[11px] ml-2">{t('landing.appArhatproComQuickTrade')}</span>
              </div>
              <div className="text-[11px] font-bold text-emerald-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                <span>{t('landing.liveCloudDbConnected')}</span>
              </div>
            </div>

            {/* Mockup content */}
            <div className="pt-4 grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              
              {/* Left Column: Truck Logistics & Crates */}
              <div className="bg-slate-900/90 p-4 rounded-2xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-emerald-400" />
                    <span>{t('landing.inwardTruckDl01Ab')}</span>
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-bold">
                    {t('landing.bananaRipening')}
                  </span>
                </div>

                <div className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between text-slate-400">
                    <span>{t('landing.grower')}</span>
                    <span className="font-bold text-white">{t('landing.rameshPatilJalgaon')}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>{t('landing.awakRate')}</span>
                    <span className="font-bold text-emerald-400">{t('landing.ratePerCrate', { amount: formatRupees(SAMPLE_AWAK_RATE) })}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>{t('landing.storageChamber')}</span>
                    <span className="font-bold text-indigo-400">{t('landing.chamber4Ripening')}</span>
                  </div>
                </div>

                {/* Crates Tracker Chip */}
                <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-800/40 space-y-1">
                  <div className="flex justify-between text-[10px] text-amber-300 font-bold">
                    <span>📦 {t('landing.driverCratesLedger')}</span>
                    <span>{t('landing.n35050Return')}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-black text-amber-400">
                    <span>{t('landing.crateBalance')}</span>
                    <span className="bg-amber-400 text-slate-950 px-2 py-0.5 rounded font-mono">{t('landing.n300Crates')}</span>
                  </div>
                </div>

                {/* Freight Chip */}
                <div className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 flex justify-between text-[11px]">
                  <span className="text-slate-400">{t('landing.totalFreight')}</span>
                  <span className="font-bold text-white">{t('landing.n25000Advance10kBal')}</span>
                </div>
              </div>

              {/* Middle & Right Column: Multi-Buyer Split Sales */}
              <div className="lg:col-span-2 bg-slate-900/90 p-4 rounded-2xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white">{t('landing.n1MinuteMultiBuyerSplit')}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400">
                      {t('landing.balancedUnits', { sold: SAMPLE_TOTAL_QTY, total: SAMPLE_TOTAL_QTY })}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-400 font-bold">{t('landing.grossAmount', { amount: formatRupees(SAMPLE_GROSS) })}</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="pb-2">{t('landing.buyer')}</th>
                        <th className="pb-2">{t('landing.qty')}</th>
                        <th className="pb-2">{t('landing.rate')}</th>
                        <th className="pb-2">{t('landing.amount')}</th>
                        <th className="pb-2 text-right">{t('landing.whatsappBill')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-medium">
                      {SAMPLE_SALES.map((sale) => (
                        <tr key={sale.buyerKey}>
                          <td className="py-2 text-white font-bold">{t(sale.buyerKey)}</td>
                          <td className="py-2 text-amber-400 font-mono font-bold">{t('landing.cratesCount', { count: sale.qty })}</td>
                          <td className="py-2">{formatRupees(sale.rate)}</td>
                          <td className="py-2 font-mono text-emerald-400 font-bold">{formatRupees(sale.qty * sale.rate)}</td>
                          <td className="py-2 text-right">
                            <span className="px-2 py-0.5 bg-emerald-600/30 text-emerald-400 rounded text-[10px] font-bold">
                              {t('landing.shared')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Footer KPI within Mockup */}
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs">
                  <div className="flex gap-4">
                    <span className="text-slate-400">{t('landing.awakCost')} <strong className="text-white">{formatRupees(SAMPLE_AWAK_COST)}</strong></span>
                    <span className="text-slate-400">{t('landing.commission')} <strong className="text-emerald-400">{formatRupees(SAMPLE_COMMISSION)}</strong></span>
                  </div>
                  <div className="text-emerald-400 font-bold bg-emerald-950/60 px-3 py-1 rounded-lg border border-emerald-800/60">
                    {t('landing.netTradingMargin', { amount: formatRupees(SAMPLE_MARGIN), pct: SAMPLE_MARGIN_PCT })}
                  </div>
                </div>
              </div>

            </div>
          </div>

        </div>
      </section>
      )}


      {/* ──────────────────────────────────────────────────────────────────────────
          3. HOW IT WORKS: ONE DAY IN THE MANDI
      ────────────────────────────────────────────────────────────────────────── */}
      {isSectionOn('solutions') && (
      <section id="how" className="py-20 bg-slate-950 border-t border-slate-800 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

          <div className="text-center max-w-3xl mx-auto space-y-4 mb-14">
            <span className="text-xs font-black uppercase tracking-wider text-emerald-400 bg-emerald-950/60 px-3 py-1 rounded-full border border-emerald-800/60">
              {t('landing.howBadge')}
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
              {t('landing.howTitle')}
            </h2>
            <p className="text-sm text-slate-400">
              {t('landing.howSubtitle')}
            </p>
          </div>

          <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {HOW_STEPS.map((step, i) => {
              const Icon = step.icon;
              return (
                <li key={step.id} className="bg-slate-900 rounded-3xl p-6 border border-slate-800 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <span className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${HOW_TONES[step.tone]}`}>
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="text-4xl font-black text-slate-800 font-mono" aria-hidden="true">{i + 1}</span>
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-white">{t(`landing.howStep${step.id}Title`)}</h3>
                    <p className="text-xs text-slate-400 leading-relaxed mt-1">{t(`landing.howStep${step.id}Text`)}</p>
                  </div>
                  <ul className="space-y-2 text-xs text-slate-300 mt-auto">
                    {[1, 2, 3].map(n => (
                      <li key={n} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{t(`landing.howStep${step.id}Point${n}`)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>

          <div className="mt-12 text-center space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">{t('landing.madeForTitle')}</div>
            <div className="flex flex-wrap justify-center gap-2">
              {MADE_FOR.map(key => (
                <span key={key} className="px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300">
                  {t(`landing.${key}`)}
                </span>
              ))}
            </div>
            <p className="text-xs text-slate-500 max-w-xl mx-auto">{t('landing.madeForNote')}</p>
            <button
              type="button"
              onClick={() => openAuth('signup')}
              className="mt-2 px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-sm cursor-pointer inline-flex items-center gap-2"
            >
              {t('landing.howCta')}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

        </div>
      </section>
      )}


      {/* ──────────────────────────────────────────────────────────────────────────
          4. CORE HIGHLIGHTED FEATURES
      ────────────────────────────────────────────────────────────────────────── */}
      {isSectionOn('features') && (
      <section id="features" className="py-20 bg-slate-900 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto space-y-4 mb-16">
            <span className="text-xs font-black uppercase tracking-wider text-teal-400 bg-teal-950/60 px-3 py-1 rounded-full border border-teal-800/60">
              {t('landing.completeFeatureSuite')}
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
              {t('landing.powerfulToolsMandiStoreOperations')}
            </h2>
            <p className="text-sm text-slate-400">
              {t('landing.sayGoodbyePaperLedgersExcel')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            
            {/* Feature 1 */}
            <div className="bg-slate-950 p-6 rounded-3xl border border-slate-800 hover:border-emerald-500/30 transition-all space-y-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                <Zap className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{t('landing.n1MinuteQuickTrade')}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t('landing.completeTruckArrivalFarmerRate')}
              </p>
            </div>

            {/* Feature 2 */}
            <div className="bg-slate-950 p-6 rounded-3xl border border-slate-800 hover:border-amber-500/30 transition-all space-y-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
                <Package className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{t('landing.plasticCrateAccounting')}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t('landing.trackExactPlasticCrateBalances')}
              </p>
            </div>

            {/* Feature 3 */}
            <div className="bg-slate-950 p-6 rounded-3xl border border-slate-800 hover:border-indigo-500/30 transition-all space-y-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center">
                <Truck className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{t('landing.driverFreightHead')}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t('landing.vehicleNumberDriverMobileFreight')}
              </p>
            </div>

            {/* Feature 4 */}
            <div className="bg-slate-950 p-6 rounded-3xl border border-slate-800 hover:border-teal-500/30 transition-all space-y-3">
              <div className="w-10 h-10 rounded-xl bg-teal-500/10 text-teal-400 flex items-center justify-center">
                <BookOpen className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{t('landing.doubleEntryBahiKhata')}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t('landing.dailyRokadCashbookAutomaticJournal')}
              </p>
            </div>

            {/* Feature 5 */}
            <div className="bg-slate-950 p-6 rounded-3xl border border-slate-800 hover:border-green-500/30 transition-all space-y-3">
              <div className="w-10 h-10 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{t('landing.whatsappBillsJForms')}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t('landing.sendProfessionalBuyerPurchaSlips')}
              </p>
            </div>

            {/* Feature 6 */}
            <div className="bg-slate-950 p-6 rounded-3xl border border-slate-800 hover:border-purple-500/30 transition-all space-y-3">
              <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{t('landing.auditLogsStaffTracking')}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t('landing.everyActionMunshiCashierLogged')}
              </p>
            </div>

          </div>

        </div>
      </section>
      )}


      {/* ──────────────────────────────────────────────────────────────────────────
          5. PRICING PLANS
      ────────────────────────────────────────────────────────────────────────── */}
      {isSectionOn('pricing') && (
      <section id="pricing" className="py-20 bg-slate-900 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto space-y-4 mb-16">
            <span className="text-xs font-black uppercase tracking-wider text-purple-400 bg-purple-950/60 px-3 py-1 rounded-full border border-purple-800/60">
              {t('landing.transparentPricing')}
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
              {t('landing.simpleAffordableSubscriptionPlans')}
            </h2>
            <p className="text-sm text-slate-400">
              {t('landing.noHiddenChargesFairPricing')}
            </p>
            <p className="text-sm font-bold text-emerald-400">
              {t('landing.freeTrialNote', { days: TRIAL_DAYS })}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            
            {/* Plan 1: Starter */}
            <div className="bg-slate-950 rounded-3xl p-6 border border-slate-800 flex flex-col justify-between space-y-6">
              <div>
                <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">{t('landing.starter')}</span>
                <h3 className="text-xl font-bold text-white mt-1">{t('landing.starterAgency')}</h3>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-black text-white">{formatRupees(PLAN_PRICES.Starter.monthly)}</span>
                  <span className="text-xs text-slate-400">/ {t('landing.month')}</span>
                </div>
                <p className="text-xs text-slate-400 mt-2">{t('landing.bestSmallTradersNewAgencies')}</p>

                <div className="mt-6 space-y-3 text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.n2UsersMunshiCashier')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.n250ConsignmentsMonth')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.bahiKhataLedgerCashbook')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.whatsappTeepJFormShare')}</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => openAuth('signup')}
                className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs transition-colors cursor-pointer"
              >
                {t('landing.startStarterPlan')}
              </button>
            </div>

            {/* Plan 2: Pro (Popular) */}
            <div className="bg-gradient-to-b from-slate-950 to-slate-900 rounded-3xl p-6 border-2 border-emerald-500 shadow-xl shadow-emerald-950/40 flex flex-col justify-between space-y-6 relative">
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-emerald-500 text-slate-950 text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full shadow-md">
                ⭐ {t('landing.mostPopular')}
              </span>

              <div>
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">{t('landing.mandiPro')}</span>
                <h3 className="text-xl font-bold text-white mt-1">{t('landing.mandiProAgency')}</h3>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-black text-white">{formatRupees(PLAN_PRICES.Pro.monthly)}</span>
                  <span className="text-xs text-slate-400">/ {t('landing.month')}</span>
                </div>
                <p className="text-xs text-slate-400 mt-2">{t('landing.bestFullScaleAgenciesBanana')}</p>

                <div className="mt-6 space-y-3 text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.n5UsersAdminCashierMunshis')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="font-bold text-white">{t('landing.unlimitedTrucksTrades')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.crateLedgerDriverFreight')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.doubleEntryJournalBalanceSheet')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.customMandiExpensesVarietiesMaster')}</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => openAuth('signup')}
                className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl font-black text-xs shadow-lg shadow-emerald-500/20 transition-all cursor-pointer hover:scale-105"
              >
                {t('landing.chooseMandiProRecommended')}
              </button>
            </div>

            {/* Plan 3: Enterprise */}
            <div className="bg-slate-950 rounded-3xl p-6 border border-slate-800 flex flex-col justify-between space-y-6">
              <div>
                <span className="text-xs font-bold text-purple-400 uppercase tracking-wider">{t('landing.enterprise')}</span>
                <h3 className="text-xl font-bold text-white mt-1">{t('landing.corporateMandiLeader')}</h3>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-black text-white">{formatRupees(PLAN_PRICES.Enterprise.monthly)}</span>
                  <span className="text-xs text-slate-400">/ {t('landing.month')}</span>
                </div>
                <p className="text-xs text-slate-400 mt-2">{t('landing.multiBranchColdStorageNetworks')}</p>

                <div className="mt-6 space-y-3 text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.unlimitedStaffAccounts')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.multiBranchYardStorageSync')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.coldStorageIntegrationReady')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('landing.dedicatedAccountManager')}</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => openAuth('signup')}
                className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs transition-colors cursor-pointer"
              >
                {t('landing.startEnterprisePlan')}
              </button>
            </div>

          </div>

        </div>
      </section>
      )}


      {/* Latest blog posts (Super Admin → Blog) */}
      {showBlog && blogCount > 0 && <LatestPosts />}

      {/* ──────────────────────────────────────────────────────────────────────────
          7. CONTACT & SUPPORT SECTION
      ────────────────────────────────────────────────────────────────────────── */}
      {isSectionOn('contact') && (
      <section id="contact" className="py-20 bg-slate-950 border-t border-slate-800 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            
            {/* Contact Info */}
            <div className="space-y-6">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-400 bg-emerald-950/60 px-3 py-1 rounded-full border border-emerald-800/60">
                {t('landing.helpMandiOnboarding')}
              </span>
              <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
                {t('landing.contactUsDigitizeMandiAgency')}
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                {t('landing.ourTeamHelpsCompleteSetup')}
              </p>

              <div className="space-y-4 pt-2">
                {SITE_CONTACT.phone && (
                  <div className="flex items-center gap-3 p-3.5 bg-slate-900 rounded-2xl border border-slate-800">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                      <Phone className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">{t('landing.callWhatsappHelpline')}</div>
                      <a href={`tel:${SITE_CONTACT.phone.replace(/[^\d+]/g, '')}`} className="font-bold text-white text-sm hover:text-emerald-400">{SITE_CONTACT.phone}</a>
                    </div>
                  </div>
                )}

                {SITE_CONTACT.email && (
                  <div className="flex items-center gap-3 p-3.5 bg-slate-900 rounded-2xl border border-slate-800">
                    <div className="w-10 h-10 rounded-xl bg-teal-500/10 text-teal-400 flex items-center justify-center shrink-0">
                      <Mail className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">{t('landing.emailSupport')}</div>
                      <a href={`mailto:${SITE_CONTACT.email}`} className="font-bold text-white text-sm hover:text-emerald-400">{SITE_CONTACT.email}</a>
                    </div>
                  </div>
                )}

                {SITE_CONTACT.address && (
                  <div className="flex items-center gap-3 p-3.5 bg-slate-900 rounded-2xl border border-slate-800">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">{t('landing.headOffice')}</div>
                      <div className="font-bold text-white text-sm">{SITE_CONTACT.address}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Quick Inquiry Form */}
            <div className="bg-slate-900 p-6 sm:p-8 rounded-3xl border border-slate-800 shadow-xl">
              <h3 className="text-lg font-bold text-white mb-1">
                {t('landing.requestDemoSetup')}
              </h3>
              <p className="text-xs text-slate-400 mb-6">
                {t('landing.fillDetailsOurMandiSpecialists')}
              </p>

              {contactSubmitted ? (
                <div className="p-6 bg-emerald-950/60 border border-emerald-500/40 rounded-2xl text-center space-y-3">
                  <div className="w-12 h-12 bg-emerald-500 text-slate-950 rounded-full flex items-center justify-center mx-auto text-xl font-bold">
                    ✓
                  </div>
                  <h4 className="text-base font-bold text-white">{t('landing.thankYouRequestReceived')}</h4>
                  <p className="text-xs text-slate-300">
                    {t('landing.ourRepresentativeWillContactYou')}
                  </p>
                  <button
                    onClick={() => setContactSubmitted(false)}
                    className="text-xs font-bold text-emerald-400 hover:underline pt-2 cursor-pointer"
                  >
                    {t('landing.submitAnotherInquiry')}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="space-y-4 text-xs">
                  <div>
                    <label className="block text-slate-300 font-bold mb-1">{t('landing.name')}</label>
                    <input
                      type="text"
                      required
                      placeholder={t('landing.eGRameshKumar')}
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                      className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-300 font-bold mb-1">{t('landing.mobileNumber')}</label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        required
                        placeholder={t('landing.n10DigitMobile')}
                        value={contactForm.phone}
                        onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                        className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-bold mb-1">{t('landing.mandiName')}</label>
                      <input
                        type="text"
                        placeholder={t('landing.eGAzadpurVashiKhanna')}
                        value={contactForm.mandiName}
                        onChange={(e) => setContactForm({ ...contactForm, mandiName: e.target.value })}
                        className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-300 font-bold mb-1">{t('landing.emailOptional')}</label>
                    <input
                      type="email"
                      autoComplete="email"
                      placeholder={t('landing.emailPlaceholder')}
                      value={contactForm.email}
                      onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                      className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-300 font-bold mb-1">{t('landing.businessModel')}</label>
                    <select
                      value={contactForm.businessType}
                      onChange={(e) => setContactForm({ ...contactForm, businessType: e.target.value })}
                      className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="banana_store">🍌 {t('landing.bananaStoreRipeningChamber')}</option>
                      <option value="cold_storage">❄️ {t('landing.potatoAppleColdStorage')}</option>
                      <option value="grain_mandi">🌾 {t('landing.grainAnajMandiCommission')}</option>
                      <option value="fruit_vegetable">🍎 {t('landing.fruitVegetableApmcYard2')}</option>
                      <option value="general_wholesale">📦 {t('landing.generalWholesaleTrading')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-300 font-bold mb-1">{t('landing.optionalMessage')}</label>
                    <textarea
                      rows="3"
                      placeholder={t('landing.shopNumberDailyTruckCount')}
                      value={contactForm.message}
                      onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                      className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  {contactError && (
                    <p role="alert" className="p-3 rounded-xl bg-rose-950/60 border border-rose-800/60 text-rose-300 font-bold">
                      {contactError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={contactSending}
                    className="w-full py-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black rounded-xl text-xs shadow-lg transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    {contactSending ? t('landing.sending') : t('landing.bookDemoSetupCall')}
                  </button>
                </form>
              )}
            </div>

          </div>

        </div>
      </section>
      )}


      {/* ──────────────────────────────────────────────────────────────────────────
          8. MODERN FOOTER
      ────────────────────────────────────────────────────────────────────────── */}
      <footer className="bg-slate-950 border-t border-slate-800 text-slate-400 text-xs py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-2xl">🌾</span>
                <span className="font-black text-lg text-white">{t('landing.arhatproMandiErp')}</span>
              </div>
              <p className="text-slate-500 text-[11px] leading-relaxed">
                {t('landing.footerAbout')}
              </p>
              <div className="text-[10px] text-emerald-400 font-bold">
                {t('landing.cloudNativePostgresqlApmcReady')}
              </div>
            </div>

            {isSectionOn('solutions') && (
              <div>
                <h4 className="font-bold text-white mb-3 text-xs uppercase tracking-wider">{t('landing.howNav')}</h4>
                <ul className="space-y-2 text-[11px]">
                  {HOW_STEPS.map(step => (
                    <li key={step.id}><a href="#how" className="hover:text-white">{t(`landing.howStep${step.id}Title`)}</a></li>
                  ))}
                </ul>
              </div>
            )}

            {isSectionOn('features') && (
              <div>
                <h4 className="font-bold text-white mb-3 text-xs uppercase tracking-wider">{t('landing.coreFeatures')}</h4>
                <ul className="space-y-2 text-[11px]">
                  <li><a href="#features" className="hover:text-white">{t('landing.n1MinuteQuickTrade')}</a></li>
                  <li><a href="#features" className="hover:text-white">{t('landing.plasticCrateCirculation')}</a></li>
                  <li><a href="#features" className="hover:text-white">{t('landing.driverFreightHeadLedger')}</a></li>
                  <li><a href="#features" className="hover:text-white">{t('landing.doubleEntryRokadBahiKhata')}</a></li>
                  <li><a href="#features" className="hover:text-white">{t('landing.shiftWiseAuditLogs')}</a></li>
                </ul>
              </div>
            )}

            <div>
              <h4 className="font-bold text-white mb-3 text-xs uppercase tracking-wider">{t('landing.quickLinks')}</h4>
              <ul className="space-y-2 text-[11px]">
                <li><button onClick={() => openAuth('login')} className="hover:text-white text-left cursor-pointer">🔐 {t('landing.merchantLogin')}</button></li>
                <li><button onClick={() => openAuth('signup')} className="hover:text-white text-left cursor-pointer">🚀 {t('landing.createFreeAccount')}</button></li>
                {isSectionOn('pricing') && <li><a href="#pricing" className="hover:text-white">💰 {t('landing.subscriptionPlans')}</a></li>}
                {isSectionOn('contact') && <li><a href="#contact" className="hover:text-white">📞 {t('landing.helpSupport')}</a></li>}
                {showBlog && <li><a href="/blog" className="hover:text-white">📰 {t('landing.blog')}</a></li>}
              </ul>
            </div>

          </div>

          <div className="pt-8 border-t border-slate-900 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-slate-500">
            <div>
              {t('landing.copyright', { year: new Date().getFullYear() })}
            </div>
            <div className="flex gap-4">
              <span>{t('landing.builtForApmcWorkflows')}</span>
              <span>•</span>
              <span>{t('landing.tenantIsolatedData')}</span>
              <span>•</span>
              <span>{t('landing.cloudDatabase')}</span>
            </div>
          </div>

        </div>
      </footer>


      {/* ──────────────────────────────────────────────────────────────────────────
          9. FLOATING WHATSAPP / CONTACT ACTION BUTTON
      ────────────────────────────────────────────────────────────────────────── */}
      {helpdeskLink && isSectionOn('whatsappButton') && (
        <a
          href={helpdeskLink}
          target="_blank"
          rel="noopener noreferrer"
          className="fixed bottom-6 right-6 z-40 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs px-4 py-3 rounded-full shadow-2xl flex items-center gap-2 hover:scale-105 transition-all cursor-pointer"
          title={t('landing.whatsappMandiHelpdesk')}
          aria-label={t('landing.whatsappMandiHelpdesk')}
        >
          <span className="text-base" aria-hidden="true">💬</span>
          <span className="hidden sm:inline">{t('landing.mandiHelplineWhatsapp')}</span>
        </a>
      )}


      {/* ──────────────────────────────────────────────────────────────────────────
          10. AUTH MODAL (LOGIN / SIGNUP POPUP)
      ────────────────────────────────────────────────────────────────────────── */}
      <AuthModal
        isModal={true}
        isOpen={authModalOpen}
        initialTab={authModalTab}
        onClose={() => setAuthModalOpen(false)}
      />

    </div>
  );
}