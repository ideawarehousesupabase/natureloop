import { useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Banner, type BannerMessage } from '@/components/ui/feedback';
import { templateCsv, TEMPLATES, type ParsedCsv, type TemplateType } from '@/services/csvImportService';
import { downloadText } from '@/services/exportService';
import type { ImportMeta } from '@/services/siteRepository';
import { readFileText } from '@/utils/geo';

interface CsvImportDialogProps<T> {
  open: boolean;
  onClose: () => void;
  template: TemplateType;
  parse: (text: string) => ParsedCsv<T>;
  /** Commit the valid rows. Return a result; the dialog closes on success. */
  onCommit: (rows: T[], meta: ImportMeta) => Promise<{ success: boolean; message: string }>;
  commitLabel?: string;
  description?: string;
}

export function CsvImportDialog<T>({ open, onClose, template, parse, onCommit, commitLabel, description }: CsvImportDialogProps<T>) {
  const spec = TEMPLATES[template];
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedCsv<T> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<BannerMessage | null>(null);

  const reset = () => {
    setFileName('');
    setParsed(null);
    setMessage(null);
  };

  const handleFile = async (file: File | undefined) => {
    setMessage(null);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setMessage({ kind: 'error', text: 'CSV files must be under 2 MB.' });
      return;
    }
    try {
      const text = await readFileText(file);
      setFileName(file.name);
      setParsed(parse(text));
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'The file could not be read.' });
    }
  };

  const commit = async () => {
    if (!parsed || !parsed.valid.length) return;
    setBusy(true);
    const res = await onCommit(parsed.valid, {
      fileName,
      rowsTotal: parsed.rows.length,
      rejected: parsed.errors.map((e) => `Row ${e.row}: ${e.message}`),
    });
    setBusy(false);
    if (res.success) {
      reset();
      onClose();
    } else {
      setMessage({ kind: 'error', text: res.message });
    }
  };

  const invalidCount = parsed ? parsed.rows.filter((r) => r.errors.length).length : 0;
  const cols = spec.columns.slice(0, 6);

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={`Import ${spec.title} from CSV`}
      description={description ?? 'Upload a CSV, check the preview, then import the valid rows.'}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={() => downloadText(spec.fileName, templateCsv(template), 'text/csv')}>
            <Download className="h-4 w-4" /> Download template ({spec.fileName})
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#245C42] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#173C2B]">
            <FileUp className="h-4 w-4" /> Choose CSV file
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void handleFile(e.target.files?.[0])} />
          </label>
          {fileName && <span className="text-xs text-[#64748B]">{fileName}</span>}
        </div>

        <details className="rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3 text-xs">
          <summary className="cursor-pointer font-semibold text-[#173C2B]">Expected columns</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {spec.columns.map((c) => (
              <li key={c.name}>
                <code className="font-semibold">{c.name}</code>
                {c.required && <span className="text-red-700"> *</span>} — {c.help}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[#64748B]">Dates may be DD/MM/YYYY or YYYY-MM-DD. Column names are not case-sensitive.</p>
        </details>

        <Banner message={message} />

        {parsed && parsed.fileErrors.length > 0 && (
          <Banner message={{ kind: 'error', text: parsed.fileErrors.join(' ') }} />
        )}

        {parsed && parsed.fileErrors.length === 0 && (
          <>
            <div className="text-sm">
              <strong className="text-emerald-800">{parsed.valid.length} valid</strong> ·{' '}
              <strong className={invalidCount ? 'text-red-700' : 'text-[#64748B]'}>{invalidCount} with errors</strong> of{' '}
              {parsed.rows.length} row(s). Rows with errors are not imported.
            </div>
            <div className="max-h-80 overflow-auto rounded-md border border-[#E2E8E3]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#F7F9F6]">
                  <tr>
                    <th className="px-2 py-1.5 text-left font-semibold text-[#64748B]">Row</th>
                    {cols.map((c) => (
                      <th key={c.name} className="px-2 py-1.5 text-left font-semibold text-[#64748B]">
                        {c.name}
                      </th>
                    ))}
                    <th className="px-2 py-1.5 text-left font-semibold text-[#64748B]">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.rows.map((r) => (
                    <tr key={r.row} className={r.errors.length ? 'bg-red-50' : ''}>
                      <td className="px-2 py-1 align-top">{r.row}</td>
                      {cols.map((c) => (
                        <td key={c.name} className="px-2 py-1 align-top">
                          {r.raw[c.name]}
                        </td>
                      ))}
                      <td className="px-2 py-1 align-top">
                        {r.errors.length ? <span className="text-red-800">{r.errors.join(' ')}</span> : <span className="text-emerald-800">OK</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 border-t border-[#E2E8E3] pt-4">
          <Button type="button" variant="outline" onClick={() => { reset(); onClose(); }}>
            Cancel
          </Button>
          <Button type="button" disabled={!parsed || !parsed.valid.length || busy} onClick={() => void commit()}>
            {busy ? 'Importing…' : commitLabel ?? `Import ${parsed?.valid.length ?? 0} valid row(s)`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
