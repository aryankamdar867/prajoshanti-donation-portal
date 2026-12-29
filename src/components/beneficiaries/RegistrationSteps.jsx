import { Check } from 'lucide-react';

/** Progress indicator. Completed steps are clickable to go back and edit. */
export default function RegistrationSteps({ steps, current, maxReached, onSelect }) {
  return (
    <nav aria-label="Registration progress" className="card p-3 sm:p-4">
      <ol className="flex items-center gap-1 sm:gap-2">
        {steps.map((step, index) => {
          const done = index < current;
          const active = index === current;
          const reachable = index <= maxReached && index !== current;
          return (
            <li key={step.title} className="flex flex-1 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => reachable && onSelect(index)}
                disabled={!reachable}
                aria-current={active ? 'step' : undefined}
                className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                  reachable ? 'hover:bg-slate-50' : 'cursor-default'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    done
                      ? 'bg-brand-700 text-white'
                      : active
                        ? 'bg-brand-50 text-brand-800 ring-2 ring-brand-600'
                        : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {done ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
                </span>
                <span className="hidden min-w-0 md:block">
                  <span className={`block truncate text-xs font-semibold ${active ? 'text-brand-800' : 'text-slate-700'}`}>
                    {step.title}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">{step.subtitle}</span>
                </span>
              </button>
              {index < steps.length - 1 && (
                <span className={`h-px w-3 shrink-0 sm:w-6 ${done ? 'bg-brand-600' : 'bg-slate-200'}`} aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-center text-xs font-medium text-slate-600 md:hidden">
        Step {current + 1} of {steps.length}: {steps[current]?.title}
      </p>
    </nav>
  );
}
