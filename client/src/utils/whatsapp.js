// Share text on WhatsApp through a wa.me link (opens WhatsApp or WhatsApp Web with the message
// typed in; the user presses send). Nothing is sent by the app itself.

// Digits of an Indian mobile number with the country code, or '' when it does not look like one
export function waPhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (d.length === 10) d = `91${d}`;
  return d.length >= 11 && d.length <= 13 ? d : '';
}

// wa.me link; without a valid number WhatsApp asks whom to send it to
export function waLink(phone, text) {
  const p = waPhone(phone);
  return `https://wa.me/${p}?text=${encodeURIComponent(text || '')}`;
}

export function openWhatsApp(phone, text) {
  window.open(waLink(phone, text), '_blank', 'noopener,noreferrer');
}
