// Public contact details shown on the landing page.
// Set them in client/.env (see client/.env.example). A detail that is not set is not shown.
const env = import.meta.env;

const digits = (value) => String(value || '').replace(/\D/g, '');

export const SITE_CONTACT = {
  phone: (env.VITE_SUPPORT_PHONE || '').trim(),
  whatsapp: digits(env.VITE_SUPPORT_WHATSAPP),
  email: (env.VITE_SUPPORT_EMAIL || '').trim(),
  address: (env.VITE_SUPPORT_ADDRESS || '').trim()
};

export const whatsappLink = (message) =>
  SITE_CONTACT.whatsapp
    ? `https://wa.me/${SITE_CONTACT.whatsapp}?text=${encodeURIComponent(message)}`
    : '';
