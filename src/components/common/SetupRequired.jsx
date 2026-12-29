import { Database, ExternalLink } from 'lucide-react';
import BrandMark from './BrandMark';

/** Shown instead of the app when Supabase environment variables are missing. */
export default function SetupRequired() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-xl">
        <div className="mb-6 flex justify-center">
          <BrandMark />
        </div>
        <div className="card p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <Database className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900">Supabase configuration required</h1>
              <p className="text-sm text-slate-500">The portal cannot connect to its database yet.</p>
            </div>
          </div>

          <ol className="mt-6 list-decimal space-y-3 pl-5 text-sm text-slate-700">
            <li>
              Copy <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">.env.example</code> to{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">.env</code> in the project root.
            </li>
            <li>
              Set <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">VITE_SUPABASE_URL</code> and{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">VITE_SUPABASE_ANON_KEY</code> from your
              Supabase project (Project Settings → API).
            </li>
            <li>Apply the SQL migrations in <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">supabase/migrations</code> and register the admin account.</li>
            <li>Restart the development server.</li>
          </ol>

          <p className="mt-6 rounded-lg border border-red-100 bg-red-50 p-3 text-xs text-red-700">
            Use only the public <strong>anon</strong> key. Never place the service_role key in any{' '}
            <code>VITE_</code> variable — it would be exposed in the browser.
          </p>

          <a
            href="https://supabase.com/docs/guides/getting-started"
            target="_blank"
            rel="noreferrer noopener"
            className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800"
          >
            Supabase setup guide
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
