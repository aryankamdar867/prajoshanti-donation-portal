import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, LogIn, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import BrandMark from '../../components/common/BrandMark';
import SetupRequired from '../../components/common/SetupRequired';
import FullPageLoader from '../../components/common/FullPageLoader';
import Spinner from '../../components/common/Spinner';

function friendlyError(error) {
  if (error?.code === 'not_admin') return error.message;
  const message = (error?.message || '').toLowerCase();
  if (message.includes('invalid login credentials')) return 'Incorrect email or password.';
  if (message.includes('email not confirmed')) return 'This email address has not been confirmed.';
  if (message.includes('rate limit') || error?.status === 429) return 'Too many attempts. Please wait and try again.';
  if (message.includes('failed to fetch') || message.includes('network')) return 'Cannot reach the server. Check your connection.';
  return error?.message || 'Sign in failed. Please try again.';
}

export default function LoginPage() {
  const { status, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const redirectTo = location.state?.from?.pathname || '/dashboard';

  if (status === 'unconfigured') return <SetupRequired />;
  if (status === 'loading' && !submitting) return <FullPageLoader message="Checking session…" />;
  if (status === 'admin' && !submitting) return <Navigate to={redirectTo} replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await signIn(email, password);
      toast.success('Welcome back');
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(friendlyError(err));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Brand panel (desktop) */}
      <div className="hidden w-[44%] max-w-xl flex-col justify-between bg-brand-900 p-10 text-white lg:flex">
        <BrandMark inverted />
        <div>
          <h2 className="text-2xl font-semibold leading-snug">
            Beneficiary registration and ration distribution, managed in one place.
          </h2>
          <p className="mt-3 max-w-md text-sm text-brand-100/80">
            Register women beneficiaries, run the monthly priority lottery and record ration collection with a
            complete audit trail.
          </p>
        </div>
        <p className="text-xs text-brand-200/60">Restricted system · Authorised administrator only</p>
      </div>

      {/* Form */}
      <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <BrandMark />
          </div>
          <h1 className="text-2xl font-semibold text-slate-900">Administrator sign in</h1>
          <p className="mt-1 text-sm text-slate-500">Use the credentials issued for the Prajoshanti portal.</p>

          {status === 'unauthorised' && !error && (
            <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              The current account is not authorised. Sign in with the administrator account.
            </div>
          )}

          {error && (
            <div role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="label">Email address</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="input pl-9"
                  placeholder="admin@prajoshanti.org"
                  disabled={submitting}
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="label">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="input px-9"
                  placeholder="••••••••"
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button type="submit" className="btn-primary w-full py-2.5" disabled={submitting}>
              {submitting ? <Spinner className="h-4 w-4 text-white" label="Signing in" /> : <LogIn className="h-4 w-4" aria-hidden="true" />}
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mt-8 text-center text-xs text-slate-400">
            There is no public registration. Contact the system owner if you have lost access.
          </p>
        </div>
      </div>
    </div>
  );
}
