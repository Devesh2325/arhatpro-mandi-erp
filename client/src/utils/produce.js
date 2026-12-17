import { useEffect, useState, useCallback } from 'react';
import { api } from '../api';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';

// Produce names in the reader's language. Lots, sales and arrivals store the English
// commodity name; the agency's produce list (commodities) has the Hindi name next to it.
// The list is loaded once per agency and again when it changes (api.js sends
// 'commodities:changed' after adding, editing or deleting produce).

const cache = new Map(); // agency id -> Promise<Map<lowercase English name, Hindi name>>

function loadNames(tenantId) {
  if (!cache.has(tenantId)) {
    cache.set(tenantId, api.getCommodities()
      .then(list => new Map((list || [])
        .filter(c => c.name_en && c.name_hi)
        .map(c => [String(c.name_en).trim().toLowerCase(), String(c.name_hi).trim()])))
      .catch(() => {
        cache.delete(tenantId); // try again next time
        return new Map();
      }));
  }
  return cache.get(tenantId);
}

if (typeof window !== 'undefined') {
  window.addEventListener('commodities:changed', () => cache.clear());
}

/** const produceName = useProduceName();  produceName('Banana') → 'केला' in Hindi, 'Banana' in English */
export function useProduceName() {
  const { currentTenant, activeTenant } = useTenant();
  const { localize } = useLanguage();
  const tenantId = (currentTenant || activeTenant)?.id || null;
  const [names, setNames] = useState(() => new Map());

  useEffect(() => {
    if (!tenantId) return undefined;
    let alive = true;
    const refresh = () => loadNames(tenantId).then(map => { if (alive) setNames(map); });
    refresh();
    window.addEventListener('commodities:changed', refresh);
    return () => { alive = false; window.removeEventListener('commodities:changed', refresh); };
  }, [tenantId]);

  return useCallback((name) => {
    const en = String(name || '').trim();
    if (!en) return '';
    return localize(en, names.get(en.toLowerCase()) || '');
  }, [names, localize]);
}
