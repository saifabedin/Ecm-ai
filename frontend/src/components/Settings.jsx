import React, { useState } from 'react';
import { apiFetch } from '../utils/api.js';
import { ShieldCheck, AlertCircle, CheckCircle2, LoaderCircle } from 'lucide-react';

export default function Settings() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });

  async function changePassword(event) {
    event.preventDefault();
    setNotice({ type: '', text: '' });
    if (newPassword.length < 12) {
      setNotice({ type: 'error', text: 'Use at least 12 characters for your new password.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setNotice({ type: 'error', text: 'The new passwords do not match.' });
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice({ type: 'success', text: 'Password changed successfully.' });
    } catch (error) {
      setNotice({ type: 'error', text: error.message || 'Password could not be changed.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 lg:p-10">
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-brand-500">Account</p>
        <h1 className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">Security settings</h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Change your FixMyLeads account password.</p>
      </header>

      <section className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><ShieldCheck size={21}/></div>
          <div><h2 className="font-bold text-gray-900 dark:text-white">Change password</h2><p className="text-xs text-gray-500 dark:text-gray-400">Your current password is required.</p></div>
        </div>

        {notice.text && (
          <div role="status" className={`mb-5 flex items-start gap-2 rounded-lg p-3 text-sm ${notice.type === 'success' ? 'bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-200' : 'bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-200'}`}>
            {notice.type === 'success' ? <CheckCircle2 size={17}/> : <AlertCircle size={17}/>}
            <span>{notice.text}</span>
          </div>
        )}

        <form onSubmit={changePassword} className="space-y-4">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Current password
            <input type="password" autoComplete="current-password" required value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"/>
          </label>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">New password
            <input type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={event => setNewPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"/>
          </label>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Confirm new password
            <input type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"/>
          </label>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-60">
            {saving && <LoaderCircle size={16} className="animate-spin"/>}
            {saving ? 'Saving…' : 'Update password'}
          </button>
        </form>
      </section>
    </div>
  );
}
