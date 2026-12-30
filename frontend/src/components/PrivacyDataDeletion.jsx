import React from 'react'
import { useSearchParams, Link } from 'react-router-dom'

export default function DataDeletionStatus() {
  const [params] = useSearchParams()
  const code = params.get('code')
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 p-6">
      <section className="w-full max-w-lg rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center space-y-4">
        <div className="text-3xl" aria-hidden="true">✓</div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Meta data deletion request processed</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          ECM-AI has removed the Meta connection token and linked ad-account records associated with this Meta user.
        </p>
        {code && (
          <p className="rounded-lg bg-gray-100 dark:bg-gray-800 p-3 text-xs text-gray-700 dark:text-gray-200 break-all">
            Confirmation code: {code}
          </p>
        )}
        <p className="text-xs text-gray-500">If you still see ECM-AI in Meta Business Integrations, you can remove it from your Meta account settings.</p>
        <Link to="/login" className="inline-block rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white">Return to ECM-AI</Link>
      </section>
    </main>
  )
}
