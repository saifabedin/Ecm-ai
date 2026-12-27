import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../utils/api.js';
import { Link2, ShieldCheck, AlertCircle, Settings, CheckCircle2, RefreshCw } from 'lucide-react';

export default function Dashboard() {
  const [state, setState] = useState({ loading: true, error: '', onboarding: null, meta: null, jobs: [] });

  async function loadWorkspace() {
    setState(current => ({ ...current, loading: true, error: '' }));
    const [onboarding, meta, jobs] = await Promise.allSettled([
      apiFetch('/api/onboarding/status'),
      apiFetch('/api/integrations/meta/status'),
      apiFetch('/api/engines/jobs?limit=8'),
    ]);

    const errors = [];
    if (onboarding.status === 'rejected') errors.push('Workspace settings could not be loaded.');
    if (meta.status === 'rejected') errors.push('Meta connection status could not be loaded.');
    if (jobs.status === 'rejected') errors.push('Recent engine activity could not be loaded.');

    setState({
      loading: false,
      error: errors.join(' '),
      onboarding: onboarding.status === 'fulfilled' ? onboarding.value : null,
      meta: meta.status === 'fulfilled' ? meta.value : null,
      jobs: jobs.status === 'fulfilled' ? (jobs.value.jobs || []) : [],
    });
  }

  useEffect(() => { loadWorkspace(); }, []);

  const connections = state.meta?.connections || [];
  const connectedCount = connections.filter(connection => connection.status === 'connected').length;
  const selectedAdAccounts = connections.reduce((total, connection) =>
    total + (connection.assets || []).filter(asset => asset.asset_type === 'ad_account' && asset.selected).length, 0);

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-6 lg:p-10">
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-brand-500">Workspace</p>
        <h1 className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">Command Center</h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">A live view of the account connections and settings currently supported by this workspace.</p>
      </header>

      {state.error && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-200">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <div><p className="font-semibold">Some workspace status could not be loaded</p><p className="mt-1">{state.error}</p></div>
          <button onClick={loadWorkspace} className="ml-auto inline-flex items-center gap-2 font-semibold"><RefreshCw size={14}/> Retry</button>
        </div>
      )}

      <section className="grid gap-5 md:grid-cols-2">
        <article className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><Link2 size={21}/></div>
            <div><h2 className="font-bold text-gray-900 dark:text-white">Meta Business</h2><p className="text-xs text-gray-500 dark:text-gray-400">Read-only connection status</p></div>
          </div>
          {state.loading ? <p className="mt-6 text-sm text-gray-500">Loading connection status…</p> : state.meta ? (
            <div className="mt-6 space-y-2">
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{connectedCount} <span className="text-sm font-medium text-gray-500">connected accounts</span></p>
              <p className="text-sm text-gray-500 dark:text-gray-400">{selectedAdAccounts} ad accounts selected for this workspace.</p>
              <p className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600 dark:text-gray-300">
                {state.meta.enabled ? <CheckCircle2 size={14} className="text-green-600"/> : <AlertCircle size={14} className="text-amber-600"/>}
                {state.meta.enabled ? 'Meta integration enabled' : 'Meta integration not configured'}
              </p>
            </div>
          ) : <p className="mt-6 text-sm text-gray-500">Connection status unavailable.</p>}
          <Link to="/connections" className="mt-6 inline-flex items-center rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600">Manage connections</Link>
        </article>

        <article className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200"><ShieldCheck size={21}/></div>
            <div><h2 className="font-bold text-gray-900 dark:text-white">Workspace setup</h2><p className="text-xs text-gray-500 dark:text-gray-400">Saved workspace configuration</p></div>
          </div>
          {state.loading ? <p className="mt-6 text-sm text-gray-500">Loading workspace settings…</p> : state.onboarding ? (
            <div className="mt-6 space-y-2">
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{state.onboarding.onboarding_complete ? 'Complete' : 'In progress'}</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">Business category: {state.onboarding.niche || 'Not set'}</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">WhatsApp number: {state.onboarding.whatsapp_number ? 'Saved' : 'Not connected'}</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">Booking link: {state.onboarding.cal_link ? 'Saved' : 'Not set'}</p>
            </div>
          ) : <p className="mt-6 text-sm text-gray-500">Workspace setup unavailable.</p>}
          <Link to="/settings" className="mt-6 inline-flex items-center gap-2 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-white/5"><Settings size={16}/> Account security</Link>
        </article>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-bold text-gray-900 dark:text-white">Recent engine activity</h2>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Read-only job history for this workspace. Payloads and provider errors are not exposed here.</p>
          </div>
          <span className="text-xs text-gray-500 dark:text-gray-400">Latest 8</span>
        </div>
        {state.loading ? <p className="mt-5 text-sm text-gray-500">Loading activity…</p> : state.jobs.length ? (
          <div className="mt-5 divide-y divide-gray-100 dark:divide-gray-800">
            {state.jobs.map(job => (
              <div key={job.job_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">{job.engine_slug}</p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{job.created_at ? new Date(job.created_at).toLocaleString() : 'Time unavailable'}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${job.status === 'done' ? 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300' : job.status === 'failed' ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'}`}>{job.status}</span>
              </div>
            ))}
          </div>
        ) : <p className="mt-5 text-sm text-gray-500 dark:text-gray-400">No engine jobs have been recorded for this workspace yet.</p>}
      </section>

      <section className="rounded-2xl border border-gray-200 bg-gray-50 p-6 dark:border-gray-800 dark:bg-white/[0.02]">
        <h2 className="font-bold text-gray-900 dark:text-white">Feature availability</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-600 dark:text-gray-400">
          Content publishing, CRM, billing, AI agents and campaign management are temporarily hidden while their backend APIs and tenant-isolation tests are completed. We will enable each module only after its complete workflow is verified. Meta reporting remains read-only.
        </p>
      </section>
    </div>
  );
}
