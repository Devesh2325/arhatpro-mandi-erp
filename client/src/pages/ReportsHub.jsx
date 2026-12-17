import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import PageTabs from '../components/PageTabs';
import Reports from './Reports';
import BahiKhata from './BahiKhata';

// Reports menu: the day-to-day reports, and the accountant's books
// (journal, trial balance, balance sheet) as "Hisaab-kitab (CA)".
export default function ReportsHub() {
  const { t } = useLanguage();
  const [part, setPart] = useState('reports');

  return (
    <div className="space-y-4">
      <PageTabs
        active={part}
        onChange={setPart}
        tabs={[
          { id: 'reports', label: t('menu.reports') },
          { id: 'ca', label: t('menu.caBooks') }
        ]}
      />
      {part === 'ca' ? <BahiKhata view="ca" /> : <Reports />}
    </div>
  );
}
