import React, { useState } from 'react';
import { Button, ButtonProps, Field, Modal, inputClass } from '.';

export interface FieldDef {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'select' | 'multi';
  options?: { value: string; label: string }[];
  optional?: boolean;
  initial?: string;
}

// A button that opens a form. `multi` fields arrive as comma-separated values.
export const RecordForm: React.FC<{
  button: string;
  title: string;
  fields: FieldDef[];
  onSave: (values: Record<string, string>) => string | void | Promise<string | void>;
  variant?: ButtonProps['variant'];
}> = ({ button, title, fields, onSave, variant = 'secondary' }) => {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (name: string, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setError('');
  };

  const show = () => {
    setValues(Object.fromEntries(fields.map((f) => [f.name, f.initial ?? ''])));
    setError('');
    setOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = Object.fromEntries(fields.map((f) => [f.name, (values[f.name] ?? '').trim()]));
    const missing = fields.find((f) => !f.optional && !clean[f.name]);
    if (missing) return setError(`${missing.label} is required.`);
    const negative = fields.find((f) => f.type === 'number' && Number(clean[f.name]) < 0);
    if (negative) return setError(`${negative.label} cannot be negative.`);
    setBusy(true);
    const problem = await onSave(clean);
    setBusy(false);
    if (problem) return setError(problem);
    setOpen(false);
  };

  return (
    <>
      <Button variant={variant} size="sm" onClick={show}>{button}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        <form onSubmit={submit} className="space-y-4 text-left">
          {fields.map((f) => {
            const value = values[f.name] ?? '';
            if (f.type === 'multi') {
              const picked = value ? value.split(',') : [];
              return (
                <fieldset key={f.name}>
                  <legend className="text-[13px] font-medium text-slate-700 mb-1.5">{f.label}</legend>
                  <div className="max-h-40 overflow-y-auto border border-slate-300 rounded-lg p-2 grid grid-cols-2 gap-1">
                    {f.options?.length === 0 && <p className="text-[13px] text-slate-500">Nothing to choose yet.</p>}
                    {f.options?.map((o) => (
                      <label key={o.value} className="flex items-center gap-2 py-1 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={picked.includes(o.value)}
                          onChange={(e) =>
                            set(f.name, (e.target.checked ? [...picked, o.value] : picked.filter((x) => x !== o.value)).join(','))
                          }
                        />
                        <span className="truncate">{o.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            }
            return (
              <Field key={f.name} label={f.optional ? `${f.label} (optional)` : f.label}>
                {f.type === 'select' ? (
                  <select value={value} onChange={(e) => set(f.name, e.target.value)} className={inputClass}>
                    <option value="">Select…</option>
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : (
                  <input
                    type={f.type ?? 'text'}
                    min={f.type === 'number' ? 0 : undefined}
                    value={value}
                    onChange={(e) => set(f.name, e.target.value)}
                    className={inputClass}
                  />
                )}
              </Field>
            );
          })}
          {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>Save</Button>
          </div>
        </form>
      </Modal>
    </>
  );
};

export const toOptions = (values: (string | number)[]) =>
  values.map((v) => ({ value: String(v), label: String(v) }));
