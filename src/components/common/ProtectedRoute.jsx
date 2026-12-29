import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import FullPageLoader from './FullPageLoader';
import SetupRequired from './SetupRequired';
import ErrorState from './ErrorState';

function AccessBlocked({ title, message, onSignOut }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-base font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-sm text-slate-500">{message}</p>
        <button type="button" onClick={onSignOut} className="btn-primary mt-6 w-full">
          Sign out
        </button>
      </div>
    </div>
  );
}

/** Guards every dashboard route: requires a session belonging to the registered admin. */
export default function ProtectedRoute() {
  const { status, authError, signOut } = useAuth();
  const location = useLocation();

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (error) {
      toast.error(error.message || 'Sign out failed');
    }
  };

  switch (status) {
    case 'unconfigured':
      return <SetupRequired />;
    case 'loading':
      return <FullPageLoader message="Verifying access…" />;
    case 'signed_out':
      return <Navigate to="/login" replace state={{ from: location }} />;
    case 'unauthorised':
      return (
        <AccessBlocked
          title="Access denied"
          message="This account is not the authorised Prajoshanti administrator."
          onSignOut={handleSignOut}
        />
      );
    case 'error':
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <div className="card w-full max-w-lg">
            <ErrorState
              title="Could not verify administrator access"
              message={`${authError ?? ''} Check that the database migrations have been applied.`}
              onRetry={() => window.location.reload()}
            />
            <div className="border-t border-slate-100 p-4 text-center">
              <button type="button" onClick={handleSignOut} className="btn-ghost">
                Sign out
              </button>
            </div>
          </div>
        </div>
      );
    case 'admin':
      return <Outlet />;
    default:
      return <Navigate to="/login" replace />;
  }
}
