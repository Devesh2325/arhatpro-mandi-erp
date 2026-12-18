import React, { useState } from 'react';
import { useLanguage, SUPPORTED_LANGUAGES } from '../context/LanguageContext';
import AuthModal from './AuthModal';
import { api } from '../api';
import { sanitizeText, isValidPhone } from '../utils/sanitize';
import { SITE_CONTACT, whatsappLink } from '../config/site';
import { useSite } from '../context/SiteContext';
import LatestPosts from '../components/LatestPosts';
import { LegalLinks } from './LegalPage';
import { PLAN_PRICES, TRIAL_DAYS, formatRupees, planLimitLines } from '../constants/plans';
import {
  Check,
  Truck,
  Package,
  BookOpen,
  Users,
  Phone,
  Mail,
  MapPin,
  MessageCircle,
  PenLine,
  Menu,
  X
} from 'lucide-react';

// The public website: a plain, light page in the colours of a bahi-khata (cream paper, dark
// green ink). The pictures are real screens of the app with sample entries
// (public/site/<name>-<en|hi>.webp, taken with scripts in the repo's test tooling).

// "How it works": one day in the mandi, in the order the app is used
const HOW_STEPS = ['Entry', 'Sale', 'Patti', 'Money'];

const FEATURES = [
  { icon: PenLine, title: 'landing.n1MinuteQuickTrade', text: 'landing.completeTruckArrivalFarmerRate' },
  { icon: BookOpen, title: 'landing.doubleEntryBahiKhata', text: 'landing.dailyRokadCashbookAutomaticJournal' },
  { icon: MessageCircle, title: 'landing.whatsappBillsJForms', text: 'landing.sendProfessionalBuyerPurchaSlips' },
  { icon: Package, title: 'landing.plasticCrateAccounting', text: 'landing.trackExactPlasticCrateBalances' },
  { icon: Truck, title: 'landing.driverFreightHead', text: 'landing.vehicleNumberDriverMobileFreight' },
  { icon: Users, title: 'landing.auditLogsStaffTracking', text: 'landing.everyActionMunshiCashierLogged' }
];

const PLANS = [
  {
    id: 'Starter', name: 'landing.starter', forWhom: 'landing.bestSmallTradersNewAgencies',
    limits: { entries: true },
    points: ['landing.bahiKhataLedgerCashbook', 'landing.whatsappTeepJFormShare']
  },
  {
    id: 'Pro', name: 'landing.mandiPro', forWhom: 'landing.bestFullScaleAgenciesBanana', suggested: true,
    limits: { entries: true },
    points: ['landing.crateLedgerDriverFreight', 'landing.doubleEntryJournalBalanceSheet', 'landing.customMandiExpensesVarietiesMaster']
  },
  {
    id: 'Enterprise', name: 'landing.enterprise', forWhom: 'landing.multiBranchColdStorageNetworks',
    limits: { entries: false },
    points: ['landing.dedicatedAccountManager', 'landing.multiBranchYardStorageSync']
  }
];

const MADE_FOR = ['madeForFruitVeg', 'madeForBanana', 'madeForPotatoOnion', 'madeForGrain', 'madeForColdStore', 'madeForTraders'];

const SHOTS = [
  { name: 'patti', caption: 'landing.shotPatti' },
  { name: 'udhaar', caption: 'landing.shotUdhaar' }
];

// A real screen of the app, in the page's language
function Screen({ name, alt, className = '' }) {
  const { localize } = useLanguage();
  return (
    <img
      src={localize(`/site/${name}-en.webp`, `/site/${name}-hi.webp`)}
      alt={alt}
      loading={name === 'today' ? 'eager' : 'lazy'}
      className={`block w-full h-auto rounded-md border border-stone-300 bg-white ${className}`}
    />
  );
}

function Logo({ t }) {
  return (
    <a href="/" aria-label={t('landing.home')} className="flex items-center gap-2.5 min-w-0">
      <span className="w-9 h-9 rounded-md bg-emerald-800 text-white flex items-center justify-center shrink-0" aria-hidden="true">
        <BookOpen className="w-5 h-5" />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-lg leading-tight text-stone-900">{t('landing.arhatpro')}</span>
        <span className="block text-[11px] text-stone-500 truncate">{t('landing.tagline')}</span>
      </span>
    </a>
  );
}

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
    businessType: 'fruit_vegetable',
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

  const languageSelect = (
    <select
      value={language}
      onChange={(e) => setLanguage(e.target.value)}
      className="bg-white border border-stone-300 rounded-md px-2 py-1.5 text-sm text-stone-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 cursor-pointer"
      aria-label={t('landing.selectLanguage')}
    >
      {SUPPORTED_LANGUAGES.map(lang => (
        <option key={lang.code} value={lang.code}>{lang.nativeName}</option>
      ))}
    </select>
  );

  const inputClass = 'w-full px-3 py-2.5 bg-white border border-stone-300 rounded-md text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:border-emerald-700';
  const primaryButton = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-sm transition-colors cursor-pointer';
  const secondaryButton = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 font-semibold text-sm transition-colors cursor-pointer';

  return (
    <div className="min-h-screen bg-[#fbf9f4] text-stone-800 flex flex-col font-sans selection:bg-emerald-200">

      {/* Top bar */}
      <header className="sticky top-0 z-40 bg-[#fbf9f4]/95 border-b border-stone-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Logo t={t} />

          <nav className="hidden lg:flex items-center gap-7 text-sm text-stone-600">
            {navLinks.map(([id, label, href]) => (
              <a key={id} href={href} className="hover:text-emerald-800">{t(label)}</a>
            ))}
          </nav>

          <div className="hidden sm:flex items-center gap-2.5">
            {languageSelect}
            <button onClick={() => openAuth('login')} className="px-3 py-1.5 text-sm font-semibold text-stone-700 hover:text-emerald-800 cursor-pointer">
              {t('landing.login')}
            </button>
            <button onClick={() => openAuth('signup')} className={primaryButton.replace('px-5 py-2.5', 'px-4 py-2')}>
              {t('landing.startFreeTrial')}
            </button>
          </div>

          <div className="lg:hidden flex items-center gap-2">
            <div className="sm:hidden">{languageSelect}</div>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 text-stone-600 hover:text-stone-900 rounded-md hover:bg-stone-100"
              aria-label={mobileMenuOpen ? t('landing.closeMenu') : t('landing.openMenu')}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-stone-200 bg-[#fbf9f4] px-4 py-3 space-y-1 text-sm">
            {navLinks.map(([id, label, href]) => (
              <a key={id} href={href} onClick={() => setMobileMenuOpen(false)} className="block py-2 text-stone-700 hover:text-emerald-800">
                {t(label)}
              </a>
            ))}
            <div className="pt-3 mt-2 border-t border-stone-200 grid grid-cols-2 gap-2">
              <button onClick={() => openAuth('login')} className={secondaryButton}>{t('landing.login')}</button>
              <button onClick={() => openAuth('signup')} className={primaryButton}>{t('landing.startFreeTrial')}</button>
            </div>
          </div>
        )}
      </header>

      {/* Opening: what it is, and a real screen */}
      {isSectionOn('hero') && (
        <section className="border-b border-stone-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-14 lg:pt-16 lg:pb-20 grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-10 lg:gap-12 items-center">
            <div className="space-y-5">
              <h1 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.25] text-stone-900">
                {t('landing.completeDigitalPlatform')} {t('landing.mandiAgenciesStores')}
              </h1>
              <p className="text-base sm:text-lg text-stone-600 leading-relaxed">
                {t('landing.heroText')}
              </p>
              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button onClick={() => openAuth('signup')} className={primaryButton}>
                  {t('landing.startFreeOnboardingToday')}
                </button>
                <button type="button" onClick={() => openAuth('login')} className={secondaryButton}>
                  {t('landing.merchantLogin')}
                </button>
              </div>
              <p className="text-sm text-stone-500">{t('landing.freeTrialNote', { days: TRIAL_DAYS })}</p>
            </div>

            <figure className="space-y-2">
              <Screen name="today" alt={t('landing.shotEntry')} className="shadow-[0_1px_0_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(60,50,30,0.25)]" />
              <figcaption className="text-xs text-stone-500">{t('landing.shotEntry')}</figcaption>
            </figure>
          </div>
        </section>
      )}

      {/* How it works: one day in the mandi, written like a ledger page */}
      {isSectionOn('solutions') && (
        <section id="how" className="py-16 lg:py-20 bg-white border-b border-stone-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl space-y-3 mb-10">
              <h2 className="font-serif text-2xl sm:text-3xl text-stone-900">{t('landing.howTitle')}</h2>
              <p className="text-stone-600 leading-relaxed">{t('landing.howSubtitle')}</p>
            </div>

            <ol className="border-t-2 border-stone-800">
              {HOW_STEPS.map((id, i) => (
                <li key={id} className="grid grid-cols-[2.5rem_minmax(0,1fr)] md:grid-cols-[3rem_minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-2 py-5 border-b border-stone-200">
                  <span className="font-mono text-sm text-stone-400 pt-0.5">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3 className="font-semibold text-stone-900">{t(`landing.howStep${id}Title`)}</h3>
                    <p className="text-sm text-stone-600 mt-0.5">{t(`landing.howStep${id}Text`)}</p>
                  </div>
                  <ul className="col-start-2 md:col-start-3 space-y-1 text-sm text-stone-700">
                    {[1, 2, 3].map(n => (
                      <li key={n} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{t(`landing.howStep${id}Point${n}`)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>

            <div className="mt-10 grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-6 items-start">
              <div>
                <h3 className="font-semibold text-stone-900">{t('landing.madeForTitle')}</h3>
                <p className="text-sm text-stone-600 mt-1">{MADE_FOR.map(key => t(`landing.${key}`)).join(' · ')}</p>
              </div>
              <div className="text-sm text-stone-600 space-y-4">
                <p>{t('landing.madeForNote')}</p>
                <button type="button" onClick={() => openAuth('signup')} className={primaryButton}>
                  {t('landing.howCta')}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* More real screens */}
      {isSectionOn('features') && (
        <section className="py-16 lg:py-20 border-b border-stone-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl space-y-3 mb-8">
              <h2 className="font-serif text-2xl sm:text-3xl text-stone-900">{t('landing.screensTitle')}</h2>
              <p className="text-stone-600">{t('landing.screensText')}</p>
            </div>
            <div className="grid md:grid-cols-2 gap-8">
              {SHOTS.map(shot => (
                <figure key={shot.name} className="space-y-2">
                  <Screen name={shot.name} alt={t(shot.caption)} />
                  <figcaption className="text-sm text-stone-600">{t(shot.caption)}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* What it does */}
      {isSectionOn('features') && (
        <section id="features" className="py-16 lg:py-20 bg-white border-b border-stone-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl space-y-3 mb-10">
              <h2 className="font-serif text-2xl sm:text-3xl text-stone-900">{t('landing.powerfulToolsMandiStoreOperations')}</h2>
              <p className="text-stone-600">{t('landing.sayGoodbyePaperLedgersExcel')}</p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <div key={title} className="border-t border-stone-200 pt-4">
                  <h3 className="font-semibold text-stone-900 flex items-center gap-2">
                    <Icon className="w-4 h-4 text-emerald-800" aria-hidden="true" />
                    {t(title)}
                  </h3>
                  <p className="text-sm text-stone-600 leading-relaxed mt-1.5">{t(text)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Prices */}
      {isSectionOn('pricing') && (
        <section id="pricing" className="py-16 lg:py-20 border-b border-stone-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl space-y-3 mb-10">
              <h2 className="font-serif text-2xl sm:text-3xl text-stone-900">{t('landing.simpleAffordableSubscriptionPlans')}</h2>
              <p className="text-stone-600">{t('landing.noHiddenChargesFairPricing')}</p>
              <p className="text-sm text-emerald-800 font-medium">{t('landing.freeTrialNote', { days: TRIAL_DAYS })}</p>
            </div>

            <div className="grid md:grid-cols-3 gap-5">
              {PLANS.map(plan => (
                <div
                  key={plan.id}
                  className={`bg-white rounded-md p-6 flex flex-col gap-5 border ${plan.suggested ? 'border-emerald-800 border-2' : 'border-stone-300'}`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-semibold text-stone-900 text-lg">{t(plan.name)}</h3>
                      {plan.suggested && <span className="text-xs text-emerald-800">{t('landing.mostPopular')}</span>}
                    </div>
                    <p className="text-sm text-stone-500 mt-0.5">{t(plan.forWhom)}</p>
                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="text-3xl font-semibold text-stone-900 tabular-nums">{formatRupees(PLAN_PRICES[plan.id].monthly)}</span>
                      <span className="text-sm text-stone-500">/ {t('landing.month')}</span>
                    </div>
                  </div>
                  <ul className="space-y-2 text-sm text-stone-700 flex-1">
                    {[...planLimitLines(t, plan.id, plan.limits), ...plan.points.map(point => t(point))].map(text => (
                      <li key={text} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{text}</span>
                      </li>
                    ))}
                  </ul>
                  <button onClick={() => openAuth('signup')} className={plan.suggested ? primaryButton : secondaryButton}>
                    {t('landing.startFreeTrial')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Latest blog posts (Super Admin → Blog) */}
      {showBlog && blogCount > 0 && <LatestPosts />}

      {/* Contact */}
      {isSectionOn('contact') && (
        <section id="contact" className="py-16 lg:py-20 bg-white border-b border-stone-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 grid lg:grid-cols-2 gap-12">

            <div className="space-y-5">
              <h2 className="font-serif text-2xl sm:text-3xl text-stone-900">{t('landing.contactUsDigitizeMandiAgency')}</h2>
              <p className="text-stone-600 leading-relaxed">{t('landing.ourTeamHelpsCompleteSetup')}</p>

              <dl className="divide-y divide-stone-200 border-y border-stone-200 text-sm">
                {SITE_CONTACT.phone && (
                  <div className="flex items-center gap-3 py-3">
                    <Phone className="w-4 h-4 text-emerald-800 shrink-0" aria-hidden="true" />
                    <dt className="text-stone-500 w-32 shrink-0">{t('landing.callWhatsappHelpline')}</dt>
                    <dd><a href={`tel:${SITE_CONTACT.phone.replace(/[^\d+]/g, '')}`} className="font-semibold text-stone-900 hover:text-emerald-800">{SITE_CONTACT.phone}</a></dd>
                  </div>
                )}
                {SITE_CONTACT.email && (
                  <div className="flex items-center gap-3 py-3">
                    <Mail className="w-4 h-4 text-emerald-800 shrink-0" aria-hidden="true" />
                    <dt className="text-stone-500 w-32 shrink-0">{t('landing.emailSupport')}</dt>
                    <dd className="min-w-0 break-all"><a href={`mailto:${SITE_CONTACT.email}`} className="font-semibold text-stone-900 hover:text-emerald-800">{SITE_CONTACT.email}</a></dd>
                  </div>
                )}
                {SITE_CONTACT.address && (
                  <div className="flex items-center gap-3 py-3">
                    <MapPin className="w-4 h-4 text-emerald-800 shrink-0" aria-hidden="true" />
                    <dt className="text-stone-500 w-32 shrink-0">{t('landing.headOffice')}</dt>
                    <dd className="font-semibold text-stone-900">{SITE_CONTACT.address}</dd>
                  </div>
                )}
              </dl>
            </div>

            <div className="bg-[#fbf9f4] p-6 sm:p-7 rounded-md border border-stone-300">
              <h3 className="font-semibold text-lg text-stone-900">{t('landing.requestDemoSetup')}</h3>
              <p className="text-sm text-stone-600 mt-1 mb-5">{t('landing.fillDetailsOurMandiSpecialists')}</p>

              {contactSubmitted ? (
                <div className="p-5 bg-white border border-emerald-700 rounded-md space-y-2">
                  <h4 className="font-semibold text-stone-900 flex items-center gap-2">
                    <Check className="w-5 h-5 text-emerald-700" /> {t('landing.thankYouRequestReceived')}
                  </h4>
                  <p className="text-sm text-stone-600">{t('landing.ourRepresentativeWillContactYou')}</p>
                  <button onClick={() => setContactSubmitted(false)} className="text-sm font-semibold text-emerald-800 hover:underline cursor-pointer">
                    {t('landing.submitAnotherInquiry')}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="space-y-4 text-sm">
                  <div>
                    <label className="block text-stone-700 font-medium mb-1" htmlFor="contact-name">{t('landing.name')}</label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      placeholder={t('landing.eGRameshKumar')}
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                      className={inputClass}
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-stone-700 font-medium mb-1" htmlFor="contact-phone">{t('landing.mobileNumber')}</label>
                      <input
                        id="contact-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        required
                        placeholder={t('landing.n10DigitMobile')}
                        value={contactForm.phone}
                        onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-stone-700 font-medium mb-1" htmlFor="contact-mandi">{t('landing.mandiName')}</label>
                      <input
                        id="contact-mandi"
                        type="text"
                        placeholder={t('landing.eGAzadpurVashiKhanna')}
                        value={contactForm.mandiName}
                        onChange={(e) => setContactForm({ ...contactForm, mandiName: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-stone-700 font-medium mb-1" htmlFor="contact-email">{t('landing.emailOptional')}</label>
                    <input
                      id="contact-email"
                      type="email"
                      autoComplete="email"
                      placeholder={t('landing.emailPlaceholder')}
                      value={contactForm.email}
                      onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block text-stone-700 font-medium mb-1" htmlFor="contact-type">{t('landing.businessModel')}</label>
                    <select
                      id="contact-type"
                      value={contactForm.businessType}
                      onChange={(e) => setContactForm({ ...contactForm, businessType: e.target.value })}
                      className={inputClass}
                    >
                      <option value="fruit_vegetable">{t('landing.fruitVegetableApmcYard2')}</option>
                      <option value="banana_store">{t('landing.bananaStoreRipeningChamber')}</option>
                      <option value="cold_storage">{t('landing.potatoAppleColdStorage')}</option>
                      <option value="grain_mandi">{t('landing.grainAnajMandiCommission')}</option>
                      <option value="general_wholesale">{t('landing.generalWholesaleTrading')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-stone-700 font-medium mb-1" htmlFor="contact-message">{t('landing.optionalMessage')}</label>
                    <textarea
                      id="contact-message"
                      rows="3"
                      placeholder={t('landing.shopNumberDailyTruckCount')}
                      value={contactForm.message}
                      onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                      className={inputClass}
                    />
                  </div>

                  {contactError && (
                    <p role="alert" className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-800">
                      {contactError}
                    </p>
                  )}

                  <button type="submit" disabled={contactSending} className={`${primaryButton} w-full disabled:opacity-60 disabled:cursor-wait`}>
                    {contactSending ? t('landing.sending') : t('landing.bookDemoSetupCall')}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Footer */}
      <footer className="text-sm text-stone-600 py-10 mt-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="grid gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="space-y-3 max-w-sm">
              <Logo t={t} />
              <p className="text-stone-500 leading-relaxed">{t('landing.footerAbout')}</p>
            </div>

            {isSectionOn('solutions') && (
              <div>
                <h4 className="font-semibold text-stone-900 mb-2">{t('landing.howNav')}</h4>
                <ul className="space-y-1.5">
                  {HOW_STEPS.map(id => (
                    <li key={id}><a href="#how" className="hover:text-emerald-800">{t(`landing.howStep${id}Title`)}</a></li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <h4 className="font-semibold text-stone-900 mb-2">{t('landing.quickLinks')}</h4>
              <ul className="space-y-1.5">
                <li><button onClick={() => openAuth('login')} className="hover:text-emerald-800 text-left cursor-pointer">{t('landing.merchantLogin')}</button></li>
                <li><button onClick={() => openAuth('signup')} className="hover:text-emerald-800 text-left cursor-pointer">{t('landing.createFreeAccount')}</button></li>
                {isSectionOn('pricing') && <li><a href="#pricing" className="hover:text-emerald-800">{t('landing.subscriptionPlans')}</a></li>}
                {isSectionOn('contact') && <li><a href="#contact" className="hover:text-emerald-800">{t('landing.helpSupport')}</a></li>}
                {showBlog && <li><a href="/blog" className="hover:text-emerald-800">{t('landing.blog')}</a></li>}
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-stone-200 text-xs text-stone-500 flex flex-col sm:flex-row sm:justify-between gap-2">
            <span>{t('landing.copyright', { year: new Date().getFullYear() })}</span>
            <LegalLinks />
          </div>
        </div>
      </footer>

      {/* WhatsApp button */}
      {helpdeskLink && isSectionOn('whatsappButton') && (
        <a
          href={helpdeskLink}
          target="_blank"
          rel="noopener noreferrer"
          className="fixed bottom-5 right-5 z-40 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-sm px-4 py-2.5 rounded-full shadow-md flex items-center gap-2 cursor-pointer"
          title={t('landing.whatsappMandiHelpdesk')}
          aria-label={t('landing.whatsappMandiHelpdesk')}
        >
          <MessageCircle className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t('landing.mandiHelplineWhatsapp')}</span>
        </a>
      )}

      <AuthModal
        isModal={true}
        isOpen={authModalOpen}
        initialTab={authModalTab}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}
