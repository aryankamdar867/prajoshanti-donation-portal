import { Construction } from 'lucide-react';
import PageHeader from './PageHeader';

/**
 * Placeholder for modules scheduled for a later phase.
 * `planned` lists the capabilities the module will provide.
 */
export default function ComingSoon({ title, description, icon: Icon = Construction, planned = [], note }) {
  return (
    <div>
      <PageHeader title={title} description={description} />
      <div className="card p-6 sm:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-start">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="flex-1">
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
              Planned for an upcoming phase
            </span>
            <h2 className="mt-3 text-base font-semibold text-slate-900">This module is not available yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              The database foundation for this section is in place. The screens will be built in a later
              development phase.
            </p>
            {planned.length > 0 && (
              <ul className="mt-5 grid gap-2 sm:grid-cols-2">
                {planned.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-sm text-slate-700">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            )}
            {note && <p className="mt-5 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">{note}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
