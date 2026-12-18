// Public legal pages: /terms, /privacy, /refund-policy.
//
// The super admin can replace any page (Super Admin → Business & payments → Legal pages). Until then the
// built-in text below is shown. {{name}} placeholders are filled from the business and contact details
// saved in Super Admin; a detail that is not saved yet shows as [in brackets], so nothing is made up.
// These are a starting point, not legal advice: have a lawyer read them before relying on them.

const PAGES = {
  terms: { field: 'terms', title: { en: 'Terms of Service', hi: 'सेवा की शर्तें' } },
  privacy: { field: 'privacy', title: { en: 'Privacy Policy', hi: 'गोपनीयता नीति' } },
  refund: { field: 'refund', title: { en: 'Cancellation & Refund Policy', hi: 'रद्द करने और रिफंड की नीति' } }
};

const DEFAULT_TEXT = {
  terms: `These terms are an agreement between you and {{legalName}} ("we", "us"), which runs {{brand}}, an online accounting app for mandi commission agents. By creating an account or using {{brand}} you agree to them.

## The service
{{brand}} lets an agency record arrivals, sales, farmer settlements (Kisan Patti), payments and accounts, and print bills. It is provided online, as it is, and we keep improving it. We may change or stop a feature, and we will tell you in the app before a change that takes away something you pay for.

## Your account
- You must give true details when you sign up and keep your PIN or password private.
- The agency owner decides who in the agency can log in, and is responsible for what those users do.
- You are responsible for the entries you make. {{brand}} works out totals from them, but you should check bills and pattis before you hand them out.
- You must not use {{brand}} for anything unlawful, try to break into it, or slow it down for others.

## Plans and payment
- New agencies get a free trial of {{trialDays}} days. After it, the agency moves to the Free plan unless a paid plan is bought.
- Prices are shown in the app and on the website.{{gstNote}} A plan is paid in advance for a month or a year and does not renew by itself.
- Payments are taken by Razorpay. We never see or store your card or bank login details.
- If a paid plan runs out, it keeps working for a few days with a warning, then the agency moves to the Free plan. Your data stays.
- Refunds are covered by our [Cancellation & Refund Policy](/refund-policy).

## Your data
The data you enter belongs to you. We keep it safe as described in our [Privacy Policy](/privacy) and do not sell it. You can ask us for a copy, or to delete your agency, by writing to {{email}}.

## Limits of our responsibility
We work to keep {{brand}} available and correct, but we cannot promise it will never be down or never have a mistake. As far as the law allows, we are not liable for indirect losses, and our total liability is limited to what you paid us in the 12 months before the claim.

## Ending the service
You can stop using {{brand}} at any time. We may suspend an account that breaks these terms, after telling you why where we can.

## Changes and law
We may update these terms; the date at the top shows the latest version. These terms are governed by the laws of India, and the courts at {{city}} have jurisdiction.

## Contact
{{legalName}}, {{address}}. Email: {{email}}. Phone: {{phone}}.`,

  privacy: `This policy explains what {{legalName}} ("we"), which runs {{brand}}, collects, why, and what you can ask us to do. It follows the Information Technology Act, 2000 and its rules, and the Digital Personal Data Protection Act, 2023.

## What we collect
- **Account details:** the agency's name, owner's name, phone number, email, mandi and shop details, and GSTIN if you give it.
- **Business entries:** the farmers, buyers, arrivals, sales, payments and accounts that your agency enters.
- **Payment details:** the plan bought, amount and Razorpay's payment reference. Card, UPI and bank details are handled by Razorpay, not us.
- **Technical details:** your browser type, IP address and error reports, to keep the app secure and fix problems.
- **Enquiries:** what you send through the website's contact form.

## How we use it
To run {{brand}} for you, to sign you in, to issue invoices, to answer your questions, to tell you about your plan, and to keep the service secure. We do not sell your data or use your business entries for advertising.

## Who we share it with
Only the service providers needed to run {{brand}}: hosting and database (Vercel, Supabase), payments (Razorpay) and email (Resend). They may only use it to provide their service to us. We may also share data when the law requires it.

## Where and how long
Data is stored on servers in India where available, and is protected by encryption in transit and access controls. We keep your agency's data while the account is open, and for as long as the law requires afterwards (for example, invoices for tax records).

## Your rights
You can ask to see, correct or delete your personal data, or withdraw consent, by writing to the grievance officer below. Some data, such as invoices, must be kept by law.

## Cookies
{{brand}} stores your sign-in and language choice in your browser so you stay signed in. We do not use advertising cookies.

## Grievance officer
{{grievanceName}}, {{grievanceEmail}}. We will reply within 30 days.

## Changes
We may update this policy; the date at the top shows the latest version.`,

  refund: `This policy covers plans bought for {{brand}}, run by {{legalName}}.

## Try before you pay
Every new agency gets a free trial of {{trialDays}} days with the paid features, so you can check that {{brand}} suits you before paying.

## Cancellation
Plans do not renew by themselves, so there is nothing to cancel: if you do not pay again, the plan ends on its expiry date. Your agency then moves to the Free plan and keeps its data.

## Refunds
- **Charged twice, or charged but the plan did not start:** write to {{email}} with the payment reference. We will start the plan or refund the extra payment in full.
- Payments for a plan period that has started are not refunded, but the plan keeps working until its end date. This is why every agency gets a free trial first.

Approved refunds go back to the original payment method through Razorpay, usually within 5 to 7 working days.

## Delivery
{{brand}} is an online service. A plan starts in the app as soon as the payment is confirmed, usually within a minute. Nothing is shipped.

## Contact
{{legalName}}, {{address}}. Email: {{email}}. Phone: {{phone}}.`
};

const missing = (label) => `[${label}]`;

function fillPlaceholders(text, { business, contact, trialDays }) {
  const b = business || {};
  const c = contact || {};
  const address = String(b.address || c.address || '').trim();
  const lastLine = address.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const values = {
    brand: 'ArhatPro',
    legalName: String(b.legalName || '').trim() || missing('business legal name'),
    address: address || missing('business address'),
    city: lastLine.length ? lastLine[lastLine.length - 1].replace(/[\d\s-]+$/, '').trim() || missing('city') : missing('city'),
    email: String(c.email || '').trim() || missing('support email'),
    phone: String(c.phone || '').trim() || missing('support phone'),
    grievanceName: String(b.grievanceName || '').trim() || missing('grievance officer name'),
    grievanceEmail: String(b.grievanceEmail || c.email || '').trim() || missing('grievance officer email'),
    trialDays: String(trialDays),
    gstNote: b.gstRegistered && b.gstPct > 0 ? ` GST at ${b.gstPct}% is added to the price.` : ''
  };
  return String(text).replace(/\{\{(\w+)\}\}/g, (m, name) => (values[name] !== undefined ? values[name] : m));
}

/**
 * The page as shown: { page, title, body (Markdown), language, custom, fallback }
 * lang 'hi' uses the Hindi text when one is saved, else the English text (fallback: true).
 */
function legalPage(page, lang, { legal, business, contact, trialDays }) {
  const def = PAGES[page];
  if (!def) return null;
  const saved = legal || {};
  const en = String(saved[`${def.field}En`] || '').trim();
  const hi = String(saved[`${def.field}Hi`] || '').trim();
  let body = en || DEFAULT_TEXT[page];
  let language = 'en';
  let fallback = false;
  if (lang === 'hi') {
    if (hi) { body = hi; language = 'hi'; } else fallback = true;
  }
  return {
    page,
    title: def.title[language === 'hi' ? 'hi' : 'en'],
    body: fillPlaceholders(body, { business, contact, trialDays }),
    language,
    custom: Boolean(language === 'hi' ? hi : en),
    fallback
  };
}

module.exports = { LEGAL_PAGE_IDS: Object.keys(PAGES), DEFAULT_LEGAL_TEXT: DEFAULT_TEXT, legalPage, fillPlaceholders };
