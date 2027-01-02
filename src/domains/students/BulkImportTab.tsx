import React, { useMemo, useState } from 'react';
import { GradeLevel, StreamName, useSchool } from '../../data/schoolData';
import { Button, StatusLabel, inputClass } from '../../components/ui';

const TEMPLATE_CSV = [
  'name,gender,grade,stream,admissionNumber,upi,guardianName,guardianPhone,guardianRelationship',
  'Amani Wanjiku,F,1,Blue,,KEMIS-1001,Grace Wanjiku,0712345678,Mother',
  'Brian Kiprop,M,4,Yellow,,KEMIS-1002,Peter Kiprop,0723456789,Father',
].join('\n');

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

interface ParsedRow {
  rowNum: number;
  name: string;
  gender: 'M' | 'F';
  grade: GradeLevel;
  stream: StreamName;
  admissionNumber: string;
  upi: string;
  guardianName: string;
  guardianPhone: string;
  guardianRelationship: string;
  error: string;
}

export const BulkImportTab: React.FC = () => {
  const { bulkImportStudents } = useSchool();
  const [csvText, setCsvText] = useState(TEMPLATE_CSV);
  const [busy, setBusy] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const parsed = useMemo<ParsedRow[]>(() => {
    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (k: string) => headers.indexOf(k.toLowerCase());

    return lines.slice(1).map((line, i) => {
      const cols = parseCsvLine(line);
      const get = (k: string) => {
        const pos = idx(k);
        return pos >= 0 ? cols[pos] ?? '' : '';
      };
      const name = get('name');
      const gRaw = get('gender').toUpperCase();
      const gender: 'M' | 'F' = gRaw === 'F' || gRaw === 'FEMALE' ? 'F' : 'M';
      const gradeNum = Number(get('grade'));
      const sRaw = get('stream');
      const stream: StreamName = sRaw.toLowerCase() === 'yellow' ? 'Yellow' : 'Blue';

      let error = '';
      if (!name) error = 'Missing name';
      else if (gRaw !== 'M' && gRaw !== 'F' && gRaw !== 'MALE' && gRaw !== 'FEMALE') error = 'Gender must be M or F';
      else if (!(gradeNum >= 1 && gradeNum <= 6)) error = 'Grade must be 1–6';
      else if (sRaw && sRaw.toLowerCase() !== 'blue' && sRaw.toLowerCase() !== 'yellow') error = 'Stream must be Blue or Yellow';

      return {
        rowNum: i + 1,
        name,
        gender,
        grade: (gradeNum >= 1 && gradeNum <= 6 ? gradeNum : 1) as GradeLevel,
        stream,
        admissionNumber: get('admissionNumber'),
        upi: get('upi'),
        guardianName: get('guardianName'),
        guardianPhone: get('guardianPhone'),
        guardianRelationship: get('guardianRelationship') || 'Guardian',
        error,
      };
    });
  }, [csvText]);

  const invalidCount = parsed.filter((r) => r.error).length;

  const downloadTemplate = () => {
    const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'student_bulk_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    if (parsed.length === 0 || invalidCount > 0) return;
    setBusy(true);
    setResultMsg('');
    setErrMsg('');
    const res = await bulkImportStudents(
      parsed.map((r) => ({
        name: r.name,
        gender: r.gender,
        grade: r.grade,
        stream: r.stream,
        admissionNumber: r.admissionNumber || undefined,
        upi: r.upi || undefined,
        guardianName: r.guardianName || undefined,
        guardianPhone: r.guardianPhone || undefined,
        guardianRelationship: r.guardianRelationship || undefined,
      })),
    );
    setBusy(false);
    if (!res.ok) {
      setErrMsg(res.error ?? 'Bulk import failed.');
      return;
    }
    setResultMsg(`Successfully imported ${parsed.length} student(s).`);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Bulk Student Import (CSV)</h3>
            <p className="text-xs text-slate-500">
              Onboard an entire class or school at once. Admission numbers are auto-generated if left blank, and guardians are linked automatically.
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={downloadTemplate}>
              Download CSV Template
            </Button>
            <Button
              size="sm"
              disabled={busy || parsed.length === 0 || invalidCount > 0}
              onClick={() => void handleImport()}
            >
              {busy ? 'Importing…' : `Import ${parsed.length} Student(s)`}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".csv,text/csv"
            className="text-xs"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then(setCsvText);
            }}
          />
          {parsed.length > 0 && (
            <span className="text-xs text-slate-500">
              {parsed.length} row(s) parsed · {invalidCount === 0 ? 'All valid' : `${invalidCount} error(s)`}
            </span>
          )}
        </div>

        <textarea
          className={`${inputClass} min-h-[120px] font-mono text-xs`}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
        />

        {resultMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {resultMsg}
          </div>
        )}
        {errMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errMsg}
          </div>
        )}
      </div>

      {parsed.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="text-left px-3 py-2">#</th>
                <th className="text-left px-3 py-2">Name</th>
                <th className="text-left px-3 py-2">Gender</th>
                <th className="text-left px-3 py-2">Class</th>
                <th className="text-left px-3 py-2">UPI</th>
                <th className="text-left px-3 py-2">Guardian</th>
                <th className="text-left px-3 py-2">Validation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {parsed.map((r) => (
                <tr key={r.rowNum}>
                  <td className="px-3 py-2 font-mono text-slate-400">{r.rowNum}</td>
                  <td className="px-3 py-2 font-medium text-slate-900">{r.name || '—'}</td>
                  <td className="px-3 py-2">{r.gender}</td>
                  <td className="px-3 py-2">Grade {r.grade} {r.stream}</td>
                  <td className="px-3 py-2 font-mono">{r.upi || 'Auto'}</td>
                  <td className="px-3 py-2">{r.guardianName ? `${r.guardianName} (${r.guardianPhone})` : '—'}</td>
                  <td className="px-3 py-2">
                    {r.error ? (
                      <StatusLabel severity="red">{r.error}</StatusLabel>
                    ) : (
                      <StatusLabel severity="green">Ready</StatusLabel>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
