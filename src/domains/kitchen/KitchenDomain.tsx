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
import { RecordForm, toOptions } from '../../components/ui/RecordForm';

type Tab = 'menu' | 'meals' | 'stock' | 'suppliers';

export const KitchenDomain: React.FC = () => {
  const { state, addRecord, saveMenuDay, logMealCount, adjustKitchenStock } = useSchool();
  const [tab, setTab] = useState<Tab>('menu');
  const [mealOpen, setMealOpen] = useState(false);
  const [planned, setPlanned] = useState('');
  const [served, setServed] = useState('');
  const [staff, setStaff] = useState('');
  const [note, setNote] = useState('');

  const lowStock = state.kitchenStock.filter((k) => k.quantity <= k.reorderLevel);
  const latestMeal = state.mealCounts[0];
  const lunchVotehead = state.voteheadCollections?.find((v) => v.votehead === 'Lunch/Kitchen');

  const handleLogMeal = () => {
    logMealCount(Number(planned) || 0, Number(served) || 0, Number(staff) || 0, note.trim() || 'Normal service.');
    setNote('');
    setMealOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kitchen"
        subtitle="Weekly menu, daily meal counts, pantry stock, and suppliers"
        domain="kitchen"
        action={
          <>
            <RecordForm
              button="Set menu"
              title="Set a day's menu"
              fields={[
                { name: 'day', label: 'Day', type: 'select', options: toOptions(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) },
                { name: 'breakTea', label: 'Break tea' },
                { name: 'lunchMain', label: 'Lunch main' },
                { name: 'lunchSide', label: 'Lunch side', optional: true },
                { name: 'fruit', label: 'Fruit', optional: true },
              ]}
              onSave={(v) =>
                saveMenuDay({
                  day: v.day as 'Monday', breakTea: v.breakTea, lunchMain: v.lunchMain,
                  lunchSide: v.lunchSide, fruit: v.fruit,
                })
              }
            />
            <RecordForm
              button="Add supplier"
              title="Add supplier"
              fields={[
                { name: 'name', label: 'Name' },
                { name: 'category', label: 'Supplies' },
                { name: 'phone', label: 'Phone' },
                { name: 'location', label: 'Location', optional: true },
                { name: 'paymentTerms', label: 'Payment terms', optional: true },
              ]}
              onSave={(v) =>
                addRecord('suppliers', {
                  name: v.name, category: v.category, phone: v.phone, location: v.location, paymentTerms: v.paymentTerms,
                })
              }
            />
            <RecordForm
              button="Add stock item"
              title="Add stock item"
              fields={[
                { name: 'name', label: 'Item' },
                { name: 'unit', label: 'Unit (kg, litres…)' },
                { name: 'quantity', label: 'Quantity now', type: 'number' },
                { name: 'reorderLevel', label: 'Reorder at', type: 'number' },
                { name: 'unitCostKES', label: 'Cost per unit (KES)', type: 'number' },
                { name: 'supplierId', label: 'Supplier', type: 'select', optional: true, options: state.suppliers.map((s) => ({ value: s.id, label: s.name })) },
              ]}
              onSave={(v) =>
                addRecord('kitchenStock', {
                  name: v.name, unit: v.unit, quantity: Number(v.quantity), reorderLevel: Number(v.reorderLevel),
                  unitCostKES: Number(v.unitCostKES), supplierId: v.supplierId,
                })
              }
            />
            <Button variant="primary" size="sm" onClick={() => setMealOpen(true)}>Log meal count</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Meals served today" value={`${latestMeal?.servedCount ?? 0}/${latestMeal?.plannedCount ?? 0}`} sublabel={`${latestMeal?.staffCount ?? 0} staff meals`} />
        <StatCard label="Low stock alerts" value={String(lowStock.length)} severity={lowStock.length > 0 ? 'amber' : 'green'} />
        <StatCard label="Suppliers" value={String(state.suppliers.length)} sublabel="Active accounts" />
        <StatCard
          label="Lunch fees collected"
          value={formatKES(lunchVotehead?.collectedKES ?? 0)}
          sublabel={lunchVotehead ? `Charged ${formatKES(lunchVotehead.chargedKES)} · Bal ${formatKES(lunchVotehead.outstandingKES)}` : 'No lunch billing data'}
          severity={lunchVotehead && lunchVotehead.outstandingKES > 0 ? 'amber' : 'green'}
        />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'menu', label: 'Weekly Menu' },
          { id: 'meals', label: 'Meal Counts', count: state.mealCounts.length },
          { id: 'stock', label: 'Stock', count: lowStock.length },
          { id: 'suppliers', label: 'Suppliers' },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'menu' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Day</th>
                  <th className="py-3 px-4">10:00 Break</th>
                  <th className="py-3 px-4">Lunch Main</th>
                  <th className="py-3 px-4">Side</th>
                  <th className="py-3 px-4">Fruit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[14px]">
                {state.weeklyMenu.map((m) => (
                  <tr key={m.day}>
                    <td className="py-3.5 px-4 font-semibold text-[#0C1C33] whitespace-nowrap">{m.day}</td>
                    <td className="py-3.5 px-4 text-slate-700">{m.breakTea}</td>
                    <td className="py-3.5 px-4 font-medium text-[#132A4A]">{m.lunchMain}</td>
                    <td className="py-3.5 px-4 text-slate-700">{m.lunchSide}</td>
                    <td className="py-3.5 px-4 text-slate-600">{m.fruit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'meals' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.mealCounts.map((mc) => (
            <div key={mc.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <p className="text-sm font-semibold font-mono tabular-nums text-[#0C1C33]">
                  {formatDateDDMMYYYY(mc.date)} · {mc.servedCount} / {mc.plannedCount} students
                </p>
                <p className="text-[13px] text-slate-600 mt-0.5">{mc.note}</p>
              </div>
              <span className="text-[13px] font-mono text-slate-500">+{mc.staffCount} staff</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'stock' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">In Stock</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Unit Cost</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.kitchenStock.map((item) => {
                  const low = item.quantity <= item.reorderLevel;
                  return (
                    <tr key={item.id}>
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#0C1C33]">{item.name}</p>
                        <p className="text-[12px] text-slate-500">Reorder at {item.reorderLevel} {item.unit}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">{formatKES(item.unitCostKES)}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusLabel severity={low ? 'amber' : 'green'}>{low ? 'Low stock' : 'OK'}</StatusLabel>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <Button size="sm" variant="secondary" onClick={() => adjustKitchenStock(item.id, -5)}>-5</Button>
                          <Button size="sm" variant="secondary" onClick={() => adjustKitchenStock(item.id, 10)}>+10</Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {state.suppliers.map((sup) => (
            <div key={sup.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <h3 className="text-base font-semibold text-[#0C1C33]">{sup.name}</h3>
              <p className="text-[13px] text-slate-600">{sup.category}</p>
              <p className="text-[13px] font-mono text-slate-700 pt-2 border-t border-slate-100">{sup.phone}</p>
              <p className="text-[12px] text-slate-500">{sup.location} · {sup.paymentTerms}</p>
            </div>
          ))}
        </div>
      )}

      <Modal open={mealOpen} onClose={() => setMealOpen(false)} title="Log daily meal count">
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Planned"><input type="number" value={planned} onChange={(e) => setPlanned(e.target.value)} className={inputClass} /></Field>
            <Field label="Served"><input type="number" value={served} onChange={(e) => setServed(e.target.value)} className={inputClass} /></Field>
            <Field label="Staff"><input type="number" value={staff} onChange={(e) => setStaff(e.target.value)} className={inputClass} /></Field>
          </div>
          <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="Normal service" /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMealOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleLogMeal}>Save count</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
