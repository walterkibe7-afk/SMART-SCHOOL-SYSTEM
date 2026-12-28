import React from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { DomainKey, StatusSeverity, formatTimeEAT, useSchool } from '../../data/schoolData';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  domain: DomainKey;
  action?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, domain, action }) => {
  const { state, isOffline, syncDomain } = useSchool();
  const lastSync = state.lastSynced[domain];

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-5 border-b border-slate-200">
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#0C1C33]">
          {title}
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-slate-600">
          {subtitle && <span>{subtitle}</span>}
          {subtitle && <span aria-hidden="true" className="text-slate-300">·</span>}
          <span className="font-mono text-[12px] tabular-nums text-slate-500">
            Last synced {formatTimeEAT(lastSync)}
          </span>
          <button
            type="button"
            onClick={() => syncDomain(domain)}
            disabled={isOffline}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#1B3A61] hover:text-[#0C1C33] disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0 underline-offset-2 hover:underline"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isOffline ? 'Offline' : 'Sync'}</span>
          </button>
        </div>
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'accent' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}) => {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2';
  const sizes = {
    sm: 'px-3 py-2 text-[13px] min-h-[40px]',
    md: 'px-4 py-2.5 text-sm min-h-[44px]',
  };
  const variants = {
    primary: 'bg-[#132A4A] text-white hover:bg-[#0C1C33]',
    accent: 'bg-[#B46910] text-white hover:bg-[#93530B]',
    secondary: 'bg-white text-[#132A4A] border border-slate-300 hover:bg-slate-50',
    danger: 'bg-[#B91C1C] text-white hover:bg-[#991B1B]',
    ghost: 'text-slate-700 hover:bg-slate-100',
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
};

export const StatusLabel: React.FC<{
  severity: StatusSeverity;
  children: React.ReactNode;
}> = ({ severity, children }) => {
  const color =
    severity === 'green'
      ? 'text-[#15803D]'
      : severity === 'amber'
        ? 'text-[#B45309]'
        : 'text-[#B91C1C]';
  return <span className={`font-medium text-[13px] ${color}`}>{children}</span>;
};

export const StatCard: React.FC<{
  label: string;
  value: string;
  sublabel?: string;
  severity?: StatusSeverity;
  /** Overrides the colour the severity would give the value. */
  valueClass?: string;
}> = ({ label, value, sublabel, severity, valueClass }) => {
  const valueColor =
    severity === 'red'
      ? 'text-[#B91C1C]'
      : severity === 'amber'
        ? 'text-[#B45309]'
        : 'text-[#0C1C33]';
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
      <p className="text-[13px] font-medium text-slate-600">{label}</p>
      <p className={`mt-1.5 text-2xl sm:text-[26px] font-semibold tracking-tight font-mono tabular-nums ${valueClass ?? valueColor}`}>
        {value}
      </p>
      {sublabel && <p className="mt-1 text-[12px] text-slate-500">{sublabel}</p>}
    </div>
  );
};

export const SegmentedTabs: React.FC<{
  tabs: { id: string; label: string; count?: number }[];
  active: string;
  onChange: (id: string) => void;
}> = ({ tabs, active, onChange }) => {
  return (
    <div className="overflow-x-auto -mx-1 px-1 pb-1">
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg min-w-max">
        {tabs.map((tab) => {
          const isActive = tab.id === active;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`px-3.5 py-2 min-h-[40px] text-[13px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-white text-[#0C1C33] shadow-xs'
                  : 'text-slate-700 hover:text-[#0C1C33]'
              }`}
            >
              {tab.label}
              {typeof tab.count === 'number' && (
                <span className={`ml-1.5 font-mono tabular-nums text-[12px] ${isActive ? 'text-[#B46910]' : 'text-slate-500'}`}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const SearchInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}> = ({ value, onChange, placeholder = 'Search...', className = '' }) => (
  <div className={`relative ${className}`}>
    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full min-h-[44px] pl-10 pr-9 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1B3A61] focus:outline-none"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        aria-label="Clear search"
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0C1C33]/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white">
          <h2 className="text-lg font-semibold text-[#0C1C33]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="py-10 px-6 text-center bg-white border border-slate-200 rounded-xl">
    <h3 className="text-base font-semibold text-[#0C1C33]">{title}</h3>
    <p className="mt-1 text-sm text-slate-600 max-w-md mx-auto">{description}</p>
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

export const Field: React.FC<{
  label: string;
  children: React.ReactNode;
  hint?: string;
}> = ({ label, children, hint }) => (
  <label className="block">
    <span className="block text-[13px] font-medium text-slate-700 mb-1.5">{label}</span>
    {children}
    {hint && <span className="block text-[12px] text-slate-500 mt-1">{hint}</span>}
  </label>
);

export const inputClass =
  'w-full min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1B3A61] focus:outline-none';
