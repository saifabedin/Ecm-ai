import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

function isSuperAdmin(user) {
  return user?.role === 'super_admin';
}

export default function ProtectedRoute({ children, adminOnly }) {
  const { user, loading, sessionError, refreshSession } = useAuth();
  const location = useLocation();
  const superAdmin = isSuperAdmin(user);

  if (loading) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-gray-500" role="status" aria-live="polite">Verifying session...</div>;
  }
  if (!user && sessionError) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
        <p className="text-sm text-gray-600">{sessionError}</p>
        <button type="button" onClick={refreshSession} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white">Retry session verification</button>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (adminOnly && !superAdmin) return <Navigate to="/" replace />;
  if (!user.onboarding_complete && !superAdmin && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }
  return children;
}
