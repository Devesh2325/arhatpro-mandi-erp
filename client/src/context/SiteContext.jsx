import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { API } from '../api';
import { useLanguage } from './LanguageContext';
import { applySiteContact } from '../config/site';
import { applyPlanPrices, applyPlanSettings } from '../constants/plans';

// Parts of the home page the super admin can show or hide (Super Admin → Website → Sections)
export const SITE_SECTIONS = ['hero', 'solutions', 'features', 'pricing', 'contact', 'whatsappButton', 'blog'];

const SiteContext = createContext(null);

function setMetaDescription(text) {
  let tag = document.querySelector('meta[name="description"]');
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute('name', 'description');
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', text);
}

// Loads the website settings the super admin saved (text, contact details, sections, SEO, prices,
// GST, trial length and plan limits)
// once on start, and applies them. Without them (or offline) the built-in defaults stay.
export function SiteProvider({ children }) {
  const { localize, setContentOverrides } = useLanguage();
  const [state, setState] = useState({ sections: null, seo: null, blogCount: 0, loaded: false, version: 0 });

  const apply = useCallback((data) => {
    setContentOverrides(data?.content || {});
    applySiteContact(data?.contact || null);
    applyPlanPrices(data?.pricing || null);
    applyPlanSettings({ gstPct: data?.gstPct, trialDays: data?.trialDays, limits: data?.limits });
    setState(prev => ({
      sections: data?.sections || null,
      seo: data?.seo || null,
      blogCount: Number(data?.blogCount) || 0,
      loaded: true,
      version: prev.version + 1
    }));
  }, [setContentOverrides]);

  const reload = useCallback(async () => {
    try {
      apply(await API.getSite());
    } catch {
      setState(prev => ({ ...prev, loaded: true }));
    }
  }, [apply]);

  useEffect(() => { reload(); }, [reload]);

  // Browser tab title and search description, in the visitor's language
  useEffect(() => {
    const seo = state.seo;
    if (!seo) return;
    const title = localize(seo.title_en, seo.title_hi);
    const description = localize(seo.description_en, seo.description_hi);
    if (title) document.title = title;
    if (description) setMetaDescription(description);
  }, [state.seo, localize]);

  const value = useMemo(() => ({
    ...state,
    reload,
    isSectionOn: (id) => !state.sections || state.sections[id] !== false
  }), [state, reload]);

  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export function useSite() {
  const ctx = useContext(SiteContext);
  if (!ctx) {
    return { sections: null, seo: null, blogCount: 0, loaded: true, version: 0, reload: async () => {}, isSectionOn: () => true };
  }
  return ctx;
}
