import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import PageTabs from '../components/PageTabs';
import QuickTrade from './QuickTrade';
import Arrivals from './Arrivals';

// "Nayi Entry": one screen for every gaadi / maal that comes in.
//   quick-trade: the entry form (sold now to buyers, or kept in stock to sell later)
//   arrivals:    the register of all entries
export default function NewEntry({ activeTab, setActiveTab }) {
  const { t } = useLanguage();
  const showRegister = activeTab === 'arrivals';

  return (
    <div className="space-y-4">
      <PageTabs
        active={showRegister ? 'arrivals' : 'quick-trade'}
        onChange={setActiveTab}
        tabs={[
          { id: 'quick-trade', label: t('newEntry.tabForm') },
          { id: 'arrivals', label: t('newEntry.tabRegister') }
        ]}
      />
      {showRegister
        ? <Arrivals registerOnly onNewEntry={() => setActiveTab('quick-trade')} />
        : <QuickTrade onGoToStock={() => setActiveTab('sales')} />}
    </div>
  );
}
