import React, { useState } from 'react';
import { formatDateDDMMYYYY, useSchool } from '../../data/schoolData';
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

type Tab = 'stock' | 'issues';

export const BooksDomain: React.FC = () => {
  const { state, addRecord, issueTextbook, returnTextbook } = useSchool();
  const [tab, setTab] = useState<Tab>('stock');
  const [open, setOpen] = useState(false);
  const [bookId, setBookId] = useState('');
  const [adm, setAdm] = useState('');

  const totalCopies = state.textbooks.reduce((a, b) => a + b.totalCopies, 0);
  const issuedCopies = state.textbooks.reduce((a, b) => a + b.issuedCopies, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Books"
        subtitle="CBC textbook stock by class, issues, and returns"
        domain="books"
        action={
          <>
            <RecordForm
              button="Add textbook"
              title="Add textbook"
              fields={[
                { name: 'title', label: 'Title' },
                { name: 'subject', label: 'Subject' },
                { name: 'grade', label: 'Grade', type: 'select', options: toOptions([1, 2, 3, 4, 5, 6]) },
                { name: 'publisher', label: 'Publisher', optional: true },
                { name: 'totalCopies', label: 'Copies', type: 'number' },
              ]}
              onSave={(v) => {
                // Returns are matched by title, so titles must be unique
                if (state.textbooks.some((b) => b.title === v.title)) return 'That title is already listed.';
                addRecord('textbooks', {
                  title: v.title, subject: v.subject, grade: Number(v.grade) as 1, publisher: v.publisher,
                  totalCopies: Number(v.totalCopies), issuedCopies: 0,
                }, 'Books', v.title);
              }}
            />
            <Button variant="primary" size="sm" onClick={() => setOpen(true)}>Issue textbook</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Textbook titles" value={String(state.textbooks.length)} />
        <StatCard label="Issued to pupils" value={`${issuedCopies}/${totalCopies}`} />
        <StatCard label="Available in store" value={String(totalCopies - issuedCopies)} severity="green" />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'stock', label: 'Stock by Class', count: state.textbooks.length },
          { id: 'issues', label: 'Issues & Returns', count: state.textbookIssues.length },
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
                  <th className="py-3 px-4">Title</th>
                  <th className="py-3 px-4 whitespace-nowrap">Grade</th>
                  <th className="py-3 px-4 whitespace-nowrap">Publisher</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Issued</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">In Store</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.textbooks.map((bk) => (
                  <tr key={bk.id}>
                    <td className="py-3 px-4 font-medium text-[#0C1C33]">{bk.title}</td>
                    <td className="py-3 px-4 whitespace-nowrap">Grade {bk.grade}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{bk.publisher}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{bk.issuedCopies}/{bk.totalCopies}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#15803D]">
                      {bk.totalCopies - bk.issuedCopies}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'issues' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.textbookIssues.map((iss) => (
            <div key={iss.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">{iss.bookTitle}</p>
                <p className="text-[13px] font-mono tabular-nums text-slate-600">
                  {iss.studentName} · {iss.admissionNumber} · Issued {formatDateDDMMYYYY(iss.date)}
                </p>
              </div>
              {iss.status === 'Issued' ? (
                <Button size="sm" variant="secondary" onClick={() => returnTextbook(iss.id)}>Mark returned</Button>
              ) : (
                <StatusLabel severity="green">Returned {iss.returnDate ? formatDateDDMMYYYY(iss.returnDate) : ''}</StatusLabel>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Issue textbook">
        <div className="space-y-4">
          <Field label="Textbook">
            <select value={bookId} onChange={(e) => setBookId(e.target.value)} className={inputClass}>
              <option value="">Select…</option>
              {state.textbooks.map((b) => (
                <option key={b.id} value={b.id}>G{b.grade} — {b.title} ({b.totalCopies - b.issuedCopies} free)</option>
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
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!adm || !state.textbooks.some((b) => b.id === bookId && b.issuedCopies < b.totalCopies)}
              onClick={() => {
                issueTextbook(bookId, adm);
                setOpen(false);
              }}
            >
              Confirm issue
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
