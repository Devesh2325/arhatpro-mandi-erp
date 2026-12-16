// Public contact details shown on the website.
// Built-in defaults come from client/.env (see client/.env.example). Once the super admin saves contact
// details (Super Admin → Website → Contact), those are used instead (applySiteContact).
// A detail that is not set is not shown.
const env = import.meta.env;

const digits = (value) => String(value || '').replace(/\D/g, '');

export const DEFAULT_SITE_CONTACT = Object.freeze({
  phone: (env.VITE_SUPPORT_PHONE || '').trim(),
  whatsapp: digits(env.VITE_SUPPORT_WHATSAPP),
  email: (env.VITE_SUPPORT_EMAIL || '').trim(),
  address: (env.VITE_SUPPORT_ADDRESS || '').trim()
});

// Changed in place, so every screen that imported it shows the current details
export const SITE_CONTACT = { ...DEFAULT_SITE_CONTACT };

// contact: the saved details, or null to go back to the defaults
export function applySiteContact(contact) {
  const source = contact && typeof contact === 'object' ? contact : DEFAULT_SITE_CONTACT;
  SITE_CONTACT.phone = String(source.phone || '').trim();
  SITE_CONTACT.whatsapp = digits(source.whatsapp);
  SITE_CONTACT.email = String(source.email || '').trim();
  SITE_CONTACT.address = String(source.address || '').trim();
}

export const whatsappLink = (message) =>
  SITE_CONTACT.whatsapp
    ? `https://wa.me/${SITE_CONTACT.whatsapp}?text=${encodeURIComponent(message)}`
    : '';
