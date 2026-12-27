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

type Tab = 'catalogue' | 'loans' | 'overdue';

export const LibraryDomain: React.FC = () => {
  const { state, addRecord, borrowLibraryBook, returnLibraryBook } = useSchool();
  const [tab, setTab] = useState<Tab>('catalogue');
  const [loanOpen, setLoanOpen] = useState(false);
  const [bookId, setBookId] = useState('');
  const [adm, setAdm] = useState('');

  const overdue = state.libraryLoans.filter((l) => l.status === 'Overdue');
  const activeLoans = state.libraryLoans.filter((l) => l.status !== 'Returned');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Library"
        subtitle="Catalogue, borrowing, returns, and overdue list"
        domain="library"
        action={
          <>
            <RecordForm
              button="Add book"
              title="Add library book"
              fields={[
                { name: 'title', label: 'Title' },
                { name: 'author', label: 'Author' },
                { name: 'isbn', label: 'ISBN', optional: true },
                { name: 'category', label: 'Category', type: 'select', options: toOptions(['Fiction', 'Kiswahili', 'Science', 'History', 'Biography']) },
                { name: 'shelf', label: 'Shelf', optional: true },
                { name: 'totalCopies', label: 'Copies', type: 'number' },
              ]}
              onSave={(v) =>
                addRecord('libraryBooks', {
                  title: v.title, author: v.author, isbn: v.isbn, category: v.category as 'Fiction', shelf: v.shelf,
                  totalCopies: Number(v.totalCopies), availableCopies: Number(v.totalCopies),
                }, 'Library', v.title)
              }
            />
            <Button variant="primary" size="sm" onClick={() => setLoanOpen(true)}>Lend book</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Catalogue titles" value={String(state.libraryBooks.length)} />
        <StatCard label="Active loans" value={String(activeLoans.length)} />
        <StatCard label="Overdue loans" value={String(overdue.length)} severity={overdue.length > 0 ? 'red' : 'green'} />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'catalogue', label: 'Catalogue', count: state.libraryBooks.length },
          { id: 'loans', label: 'All Loans', count: state.libraryLoans.length },
          { id: 'overdue', label: 'Overdue', count: overdue.length },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'catalogue' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Title</th>
                  <th className="py-3 px-4 whitespace-nowrap">Author</th>
                  <th className="py-3 px-4 whitespace-nowrap">Category</th>
                  <th className="py-3 px-4 whitespace-nowrap">Shelf</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.libraryBooks.map((bk) => (
                  <tr key={bk.id}>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#0C1C33]">{bk.title}</p>
                      <p className="text-[12px] font-mono text-slate-500">{bk.isbn}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{bk.author}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{bk.category}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{bk.shelf}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {bk.availableCopies}/{bk.totalCopies}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(tab === 'loans' || tab === 'overdue') && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {(tab === 'overdue' ? overdue : state.libraryLoans).map((ln) => (
            <div key={ln.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">{ln.bookTitle}</p>
                <p className="text-[13px] font-mono tabular-nums text-slate-600 mt-0.5">
                  {ln.studentName} · {ln.admissionNumber} · Due {formatDateDDMMYYYY(ln.dueDate)}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <StatusLabel severity={ln.status === 'Overdue' ? 'red' : ln.status === 'Returned' ? 'green' : 'amber'}>
                  {ln.status}
                </StatusLabel>
                {ln.status !== 'Returned' && (
                  <Button size="sm" variant="secondary" onClick={() => returnLibraryBook(ln.id)}>
                    Return
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={loanOpen} onClose={() => setLoanOpen(false)} title="Lend library book">
        <div className="space-y-4">
          <Field label="Book">
            <select value={bookId} onChange={(e) => setBookId(e.target.value)} className={inputClass}>
              <option value="">Select…</option>
              {state.libraryBooks.filter((b) => b.availableCopies > 0).map((b) => (
                <option key={b.id} value={b.id}>{b.title} ({b.availableCopies} free)</option>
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
            <Button variant="secondary" onClick={() => setLoanOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!adm || !state.libraryBooks.some((b) => b.id === bookId && b.availableCopies > 0)}
              onClick={() => {
                borrowLibraryBook(bookId, adm);
                setLoanOpen(false);
              }}
            >
              Confirm loan
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
