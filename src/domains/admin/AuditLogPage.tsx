import React, { useMemo, useState } from 'react';
import { formatDateTimeEAT, useSchool } from '../../data/schoolData';
import { EmptyState, PageHeader, SearchInput } from '../../components/ui';

export const AuditLogPage: React.FC = () => {
  const { state } = useSchool();
  const [query, setQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState('All');

  const domains = useMemo(() => {
    const set = new Set(state.auditLogs.map((l) => l.domain));
    return ['All', ...Array.from(set).sort()];
  }, [state.auditLogs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.auditLogs.filter((entry) => {
      if (domainFilter !== 'All' && entry.domain !== domainFilter) return false;
      if (!q) return true;
      return (
        entry.actor.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q) ||
        entry.domain.toLowerCase().includes(q)
      );
    });
  }, [state.auditLogs, query, domainFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Log"
        subtitle="Record of who performed each action and when (Africa/Nairobi)"
        domain="audit"
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Filter by user, action, or detail..."
          className="flex-1"
        />
        <select
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          className="min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-800 sm:w-48"
        >
          {domains.map((d) => (
            <option key={d} value={d}>
              {d === 'All' ? 'All domains' : d}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No audit entries match" description="Try clearing the search or choosing another domain." />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">When</th>
                  <th className="py-3 px-4 whitespace-nowrap">Who</th>
                  <th className="py-3 px-4 whitespace-nowrap">Domain</th>
                  <th className="py-3 px-4 whitespace-nowrap">What</th>
                  <th className="py-3 px-4">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateTimeEAT(entry.timestamp)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-[#0C1C33]">{entry.actor}</p>
                      <p className="text-[12px] text-slate-500">{entry.role}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{entry.domain}</td>
                    <td className="py-3 px-4 font-medium text-[#0C1C33] whitespace-nowrap">{entry.action}</td>
                    <td className="py-3 px-4 text-slate-600 min-w-[240px]">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
