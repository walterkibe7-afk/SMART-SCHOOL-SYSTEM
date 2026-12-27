import React, { useState } from 'react';
import { formatDateDDMMYYYY, formatKES, useSchool } from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  PageHeader,
  SegmentedTabs,
  StatCard,
  StatusLabel,
  inputClass,
} from '../../components/ui';
import { RecordForm } from '../../components/ui/RecordForm';

type Tab = 'stock' | 'issues';

export const UniformDomain: React.FC = () => {
  const { state, addRecord, issueUniform, restockUniform } = useSchool();
  const [tab, setTab] = useState<Tab>('stock');
  const [issueOpen, setIssueOpen] = useState(false);
  const [itemId, setItemId] = useState('');
  const [adm, setAdm] = useState('');
  const [qty, setQty] = useState('1');
  const [payStatus, setPayStatus] = useState<'Paid' | 'Billed to fee'>('Paid');

  const lowSizes = state.uniformItems.filter((u) => u.quantity <= 5);
  const totalSales = state.uniformIssues.reduce((a, i) => a + i.totalKES, 0);

  const handleIssue = () => {
    issueUniform(itemId, adm, Number(qty) || 1, payStatus);
    setIssueOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Uniform"
        subtitle="Stock by item and size, issues, and sales"
        domain="uniform"
        action={
          <>
            <RecordForm
              button="Add item"
              title="Add uniform item"
              fields={[
                { name: 'name', label: 'Item' },
                { name: 'size', label: 'Size' },
                { name: 'quantity', label: 'Quantity', type: 'number' },
                { name: 'reorderLevel', label: 'Reorder at', type: 'number' },
                { name: 'priceKES', label: 'Price (KES)', type: 'number' },
              ]}
              onSave={(v) =>
                addRecord('uniformItems', {
                  name: v.name, size: v.size, quantity: Number(v.quantity),
                  reorderLevel: Number(v.reorderLevel), priceKES: Number(v.priceKES),
                }, 'Uniform', `${v.name} size ${v.size}`)
              }
            />
            <Button variant="primary" size="sm" onClick={() => setIssueOpen(true)}>Issue uniform</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="SKUs tracked" value={String(state.uniformItems.length)} />
        <StatCard label="Low size alerts" value={String(lowSizes.length)} severity={lowSizes.length > 0 ? 'amber' : 'green'} />
        <StatCard label="Sales logged" value={formatKES(totalSales)} />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'stock', label: 'Stock by Size', count: state.uniformItems.length },
          { id: 'issues', label: 'Issues & Sales', count: state.uniformIssues.length },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'stock' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4 whitespace-nowrap">Size</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Qty</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Price</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Restock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.uniformItems.map((u) => {
                  const low = u.quantity <= 5;
                  return (
                    <tr key={u.id}>
                      <td className="py-3 px-4 font-medium text-[#0C1C33]">{u.name}</td>
                      <td className="py-3 px-4 font-mono">{u.size}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">{u.quantity}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatKES(u.priceKES)}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusLabel severity={low ? 'red' : u.quantity <= u.reorderLevel ? 'amber' : 'green'}>
                          {low ? 'Running out' : u.quantity <= u.reorderLevel ? 'Low' : 'In stock'}
                        </StatusLabel>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button size="sm" variant="secondary" onClick={() => restockUniform(u.id, 10)}>
                          +10
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'issues' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.uniformIssues.map((iss) => (
            <div key={iss.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">
                  {iss.qty}× {iss.itemName} (Size {iss.size})
                </p>
                <p className="text-[13px] text-slate-600 font-mono tabular-nums">
                  {iss.studentName} · {iss.admissionNumber} · {formatDateDDMMYYYY(iss.date)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold font-mono tabular-nums text-[#0C1C33]">{formatKES(iss.totalKES)}</p>
                <StatusLabel severity={iss.paymentStatus === 'Paid' ? 'green' : 'amber'}>{iss.paymentStatus}</StatusLabel>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="Issue uniform item">
        <div className="space-y-4">
          <Field label="Item & size">
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} className={inputClass}>
              <option value="">Select…</option>
              {state.uniformItems.map((u) => (
                <option key={u.id} value={u.id}>{u.name} · Sz {u.size} ({u.quantity} left) — {formatKES(u.priceKES)}</option>
              ))}
            </select>
          </Field>
          <Field label="Student">
            <select value={adm} onChange={(e) => setAdm(e.target.value)} className={inputClass}>
              <option value="">Select…</option>
              {state.students.filter((s) => s.status === 'Active').map((s) => (
                <option key={s.id} value={s.admissionNumber}>{s.admissionNumber} — {s.name}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity"><input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} className={inputClass} /></Field>
            <Field label="Payment">
              <select value={payStatus} onChange={(e) => setPayStatus(e.target.value as typeof payStatus)} className={inputClass}>
                <option value="Paid">Paid</option>
                <option value="Billed to fee">Billed to fee</option>
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIssueOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleIssue} disabled={!adm || !(Number(qty) > 0) || (state.uniformItems.find((u) => u.id === itemId)?.quantity ?? -1) < Number(qty)}>Confirm issue</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
