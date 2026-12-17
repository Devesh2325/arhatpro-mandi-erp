import React from 'react';

// A row of pill buttons on top of a menu screen that has more than one part
// (e.g. Nayi Entry: "new entry" | "all entries").
export default function PageTabs({ tabs, active, onChange }) {
  return (
    <div className="flex flex-wrap gap-2 no-print" role="tablist">
      {tabs.map(tab => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            data-pagetab={tab.id}
            onClick={() => onChange(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
              isActive
                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
