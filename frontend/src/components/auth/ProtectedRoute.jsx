import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

function isSuperAdmin(user) {
  return user?.role === 'super_admin';
}

export default function ProtectedRoute({ children, adminOnly }) {
  const { user } = useAuth();
  const location = useLocation();
  const superAdmin = isSuperAdmin(user);

  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && !superAdmin) return <Navigate to="/" replace />;
  if (!user.onboarding_complete && !superAdmin && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }
  return children;
}
