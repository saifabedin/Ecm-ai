import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Link2, ShieldCheck } from 'lucide-react';
import { unavailableFeatures } from '../config/featureAvailability.js';

export default function FeatureUnavailable({ path }) {
  const feature = unavailableFeatures[path];
  if (!feature) return null;

  return (
    <div className="mx-auto max-w-3xl p-6 lg:p-10">
      <div className="rounded-2xl border border-amber-200 bg-white p-7 shadow-sm dark:border-amber-500/20 dark:bg-white/[0.03]">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertCircle size={24} />
        </div>
        <p className="mb-2 text-xs font-bold uppercase tracking-widest text-amber-700 dark:text-amber-300">Not available yet</p>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{feature.name}</h1>
        <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300">{feature.reason}</p>
        <p className="mt-4 text-xs leading-5 text-gray-500 dark:text-gray-400">
          We have temporarily disabled this module rather than show sample data or let actions fail silently. It will return after its API, tenant isolation and end-to-end checks are complete.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link to="/connections" className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600">
            <Link2 size={16} /> Manage connections
          </Link>
          <Link to="/" className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-white/5">
            <ArrowLeft size={16} /> Back to workspace
          </Link>
        </div>
        <div className="mt-6 flex items-center gap-2 border-t border-gray-100 pt-4 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
          <ShieldCheck size={15} /> Workspace data and connected accounts remain unchanged.
        </div>
      </div>
    </div>
  );
}
