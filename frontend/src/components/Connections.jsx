import React, { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiFetch } from '../utils/api.js'

const META_BROWSER_NONCE_KEY = 'ecm_meta_oauth_browser_nonce'
const META_BROWSER_NONCE_CREATED_KEY = 'ecm_meta_oauth_browser_nonce_created_at'
const META_BROWSER_NONCE_MAX_AGE_MS = 10 * 60 * 1000

const OAUTH_COMPLETION_TIMEOUT_MS = 20000

async function completeOAuthTicket(path, ticket, browserNonce) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), OAUTH_COMPLETION_TIMEOUT_MS)
  try {
    return await apiFetch(path, {
      method: 'POST',
      body: JSON.stringify({ ticket, browser_nonce: browserNonce }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Meta completion timed out. The server may have processed the ticket; refresh connection status before starting a new connection.')
    }
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

function storeBrowserNonce(nonce) {
  window.sessionStorage.setItem(META_BROWSER_NONCE_KEY, nonce)
  window.sessionStorage.setItem(META_BROWSER_NONCE_CREATED_KEY, String(Date.now()))
}

function readBrowserNonce() {
  const nonce = window.sessionStorage.getItem(META_BROWSER_NONCE_KEY)
  const createdAt = Number(window.sessionStorage.getItem(META_BROWSER_NONCE_CREATED_KEY))
  if (!nonce || !Number.isFinite(createdAt) || createdAt <= 0 || Date.now() - createdAt > META_BROWSER_NONCE_MAX_AGE_MS) {
    clearBrowserNonce()
    return null
  }
  return nonce
}

function clearBrowserNonce() {
  window.sessionStorage.removeItem(META_BROWSER_NONCE_KEY)
  window.sessionStorage.removeItem(META_BROWSER_NONCE_CREATED_KEY)
}

function createBrowserNonce() {
  const bytes = new Uint8Array(32)
  window.crypto.getRandomValues(bytes)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export default function Connections() {
  const [searchParams, setSearchParams] = useSearchParams()
  // Prevent duplicate callback completion during StrictMode and router re-renders.
  const processedOAuthCallbacks = useRef(new Set())
  const completingOAuthTickets = useRef(new Set())
  const activeMutations = useRef(new Set())
  const [whatsapp, setWhatsapp] = useState('')
  const [calLink, setCalLink] = useState('')
  const [saved, setSaved] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [metaLoading, setMetaLoading] = useState(true)
  const [metaConnecting, setMetaConnecting] = useState(false)
  const [metaState, setMetaState] = useState({ enabled: false, agencyBillingAvailable: false, connections: [] })
  const [selectedAssets, setSelectedAssets] = useState({})
  const [metaStatusError, setMetaStatusError] = useState(false)
  const [savingAssets, setSavingAssets] = useState('')
  const [notice, setNotice] = useState('')
  const [agencyWorkspace, setAgencyWorkspace] = useState(null)
  const [agencyName, setAgencyName] = useState('')
  const [agencyConnections, setAgencyConnections] = useState([])
  const [agencyAssignments, setAgencyAssignments] = useState([])
  const [agencyClients, setAgencyClients] = useState([])
  const [agencyLoading, setAgencyLoading] = useState(true)
  const [agencyStatusError, setAgencyStatusError] = useState(false)
  const [agencyBusy, setAgencyBusy] = useState(false)
  const [agencySelectedAccount, setAgencySelectedAccount] = useState('')
  const [agencySelectedClient, setAgencySelectedClient] = useState('')
  const [clientAgencyRequests, setClientAgencyRequests] = useState([])

  async function loadAgencyStatus() {
    setAgencyLoading(true)
    const [workspace, status, assignments, clients, clientRequests] = await Promise.allSettled([
      apiFetch('/api/integrations/meta/agency/workspace'),
      apiFetch('/api/integrations/meta/agency/status'),
      apiFetch('/api/integrations/meta/agency/assignments'),
      apiFetch('/api/integrations/meta/agency/clients'),
      apiFetch('/api/integrations/meta/agency/client-assignments'),
    ])
    if (workspace.status === 'fulfilled') setAgencyWorkspace(workspace.value.workspace || null)
    if (status.status === 'fulfilled') setAgencyConnections(status.value.connections || [])
    if (assignments.status === 'fulfilled') setAgencyAssignments(assignments.value.assignments || [])
    if (clients.status === 'fulfilled') setAgencyClients(clients.value.clients || [])
    if (clientRequests.status === 'fulfilled') setClientAgencyRequests(clientRequests.value.assignments || [])
    const adminFailure = [workspace, status, assignments, clients].some(result => result.status === 'rejected')
    const anyFailure = adminFailure || clientRequests.status === 'rejected'
    setAgencyStatusError(anyFailure)
    if (anyFailure) {
      setNotice(adminFailure
        ? 'Some agency workspace details could not be loaded. Retry to refresh the agency connection status.'
        : 'Agency client access requests could not be loaded. Retry to refresh the agency workspace.')
    }
    setAgencyLoading(false)
  }

  async function createAgencyWorkspace() {
    setAgencyBusy(true)
    try {
      const result = await apiFetch('/api/integrations/meta/agency/workspace', {
        method: 'POST', body: JSON.stringify({ name: agencyName }),
      })
      setAgencyWorkspace(result.workspace)
      setAgencyName('')
      setNotice('Agency workspace is ready. Connect the agency-owned Meta account next.')
      await loadAgencyStatus()
    } catch (error) { setNotice(error.message || 'Agency workspace could not be created.') }
    finally { setAgencyBusy(false) }
  }

  async function connectAgencyMeta() {
    const lockKey = 'connect-agency-meta'
    if (activeMutations.current.has(lockKey)) return
    activeMutations.current.add(lockKey)
    setAgencyBusy(true)
    setNotice('')
    try {
      const browserNonce = createBrowserNonce()
      storeBrowserNonce(browserNonce)
      const result = await apiFetch('/api/integrations/meta/agency/start', {
        method: 'POST', body: JSON.stringify({ browser_nonce: browserNonce }),
      })
      if (!result.authorization_url || !result.authorization_url.startsWith('https://www.facebook.com/')) {
        throw new Error('Meta returned an invalid agency authorization URL.')
      }
      window.location.assign(result.authorization_url)
    } catch (error) {
      clearBrowserNonce()
      setNotice(error.message || 'Agency Meta authorization could not be started.')
      setAgencyBusy(false)
      activeMutations.current.delete(lockKey)
    }
  }

  async function finishAgencyMetaConnection(ticket) {
    const lockKey = 'agency:' + ticket
    if (completingOAuthTickets.current.has(lockKey)) return
    completingOAuthTickets.current.add(lockKey)
    const browserNonce = readBrowserNonce()
    if (!browserNonce) {
      completingOAuthTickets.current.delete(lockKey)
      setNotice('Agency Meta authorization returned in a different browser session. Start again in this browser.')
      return
    }
    try {
      const result = await completeOAuthTicket('/api/integrations/meta/agency/complete', ticket, browserNonce)
      clearBrowserNonce()
      setNotice(`Agency Meta connected. ${result.discovered_asset_count || 0} assets discovered; only verified owned ad accounts can be assigned.`)
      await loadAgencyStatus()
    } catch (error) {
      clearBrowserNonce()
      setNotice(error.message || 'Agency Meta connection could not be finalized.')
    } finally {
      completingOAuthTickets.current.delete(lockKey)
    }
  }

  async function assignAgencyAccount() {
    if (!agencySelectedAccount || !agencySelectedClient) {
      setNotice('Select both an agency ad account and a client workspace.')
      return
    }
    setAgencyBusy(true)
    try {
      await apiFetch('/api/integrations/meta/agency/assignments', {
        method: 'POST',
        body: JSON.stringify({ ad_account_id: agencySelectedAccount, client_brand_id: agencySelectedClient }),
      })
      setAgencySelectedAccount('')
      setAgencySelectedClient('')
      setNotice('Verified agency ad account assigned to the client workspace.')
      await loadAgencyStatus()
    } catch (error) { setNotice(error.message || 'Agency account assignment failed.') }
    finally { setAgencyBusy(false) }
  }

  async function acceptAgencyRequest(assignmentId) {
    try {
      await apiFetch(`/api/integrations/meta/agency/client-assignments/${encodeURIComponent(assignmentId)}/accept`, { method: 'POST' })
      setNotice('Agency ad-account access approved for this workspace.')
      await loadAgencyStatus()
    } catch (error) { setNotice(error.message || 'Agency access request could not be approved.') }
  }

  async function revokeAgencyAssignment(assignmentId) {
    if (!window.confirm('Revoke this agency ad-account assignment? The client will immediately lose access through this assignment.')) return
    try {
      await apiFetch(`/api/integrations/meta/agency/assignments/${encodeURIComponent(assignmentId)}`, { method: 'DELETE' })
      setNotice('Agency account assignment revoked.')
      await loadAgencyStatus()
    } catch (error) { setNotice(error.message || 'Assignment could not be revoked.') }
  }

  async function disconnectAgencyMeta(connection) {
    const lockKey = 'disconnect-agency:' + connection.id
    if (activeMutations.current.has(lockKey)) return
    if (!window.confirm('Disconnect this agency Meta account? Local credentials and its account assignments will be deleted. Meta provider consent may also need removal in Business Integrations.')) return
    activeMutations.current.add(lockKey)
    try {
      await apiFetch(`/api/integrations/meta/agency/connections/${encodeURIComponent(connection.id)}`, { method: 'DELETE' })
      setNotice('Agency Meta connection disconnected and local credentials deleted.')
      await loadAgencyStatus()
    } catch (error) { setNotice(error.message || 'Agency Meta connection could not be disconnected.') }
    finally { activeMutations.current.delete(lockKey) }
  }

  async function loadMetaStatus() {
    setMetaLoading(true)
    try {
      const result = await apiFetch('/api/integrations/meta/status')
      setMetaStatusError(false)
      setMetaState({ enabled: Boolean(result.enabled), connections: result.connections || [] })
      const selections = {}
      for (const connection of result.connections || []) {
        selections[connection.id] = (connection.assets || [])
          .filter(asset => asset.asset_type === 'ad_account' && asset.selected)
          .map(asset => asset.provider_asset_id)
      }
      setSelectedAssets(selections)
    } catch (error) {
      setMetaStatusError(true)
      setNotice('Could not reach the Meta connection service. Please retry in a moment.')
    } finally {
      setMetaLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    Promise.allSettled([
      apiFetch('/api/onboarding/status'),
      apiFetch('/api/integrations/meta/status'),
    ]).then(([onboarding, meta]) => {
      if (!active) return
      if (onboarding.status === 'fulfilled') {
        setWhatsapp(onboarding.value.whatsapp_number || '')
        setCalLink(onboarding.value.cal_link || '')
      }
      if (meta.status === 'fulfilled') {
        setMetaStatusError(false)
        setMetaState({ enabled: Boolean(meta.value.enabled), connections: meta.value.connections || [] })
        const selections = {}
        for (const connection of meta.value.connections || []) {
          selections[connection.id] = (connection.assets || [])
            .filter(asset => asset.asset_type === 'ad_account' && asset.selected)
            .map(asset => asset.provider_asset_id)
        }
        setSelectedAssets(selections)
      } else {
        setMetaStatusError(true)
        setNotice('Could not reach the Meta connection service. Please retry in a moment.')
      }
    }).finally(() => { if (active) { setLoading(false); setMetaLoading(false) } })
    return () => { active = false }
  }, [])

  useEffect(() => { loadAgencyStatus() }, [])

  async function finishMetaConnection(ticket) {
    const lockKey = 'customer:' + ticket
    if (completingOAuthTickets.current.has(lockKey)) return
    completingOAuthTickets.current.add(lockKey)
    const browserNonce = readBrowserNonce()
    if (!browserNonce) {
      completingOAuthTickets.current.delete(lockKey)
      setNotice('Meta returned in a different browser session. Start Connect Meta again in this same browser.')
      return
    }
    try {
      const result = await completeOAuthTicket('/api/integrations/meta/complete', ticket, browserNonce)
      clearBrowserNonce()
      setNotice(`Meta connected. ${result.asset_count || 0} business assets found; choose the ad accounts to enable.`)
      await loadMetaStatus()
    } catch (error) {
      clearBrowserNonce()
      setNotice(error.message || 'Meta connection could not be finalized. Start a fresh connection.')
    } finally {
      completingOAuthTickets.current.delete(lockKey)
    }
  }

  useEffect(() => {
    const result = searchParams.get('meta')
    const reason = searchParams.get('reason')
    if (result === 'agency_complete') {
      const ticket = searchParams.get('ticket')
      const callbackKey = 'agency:' + (ticket || 'missing-ticket')
      if (!processedOAuthCallbacks.current.has(callbackKey)) {
        processedOAuthCallbacks.current.add(callbackKey)
        if (ticket) finishAgencyMetaConnection(ticket)
        else setNotice('Agency Meta completion ticket is missing. Start a fresh connection.')
      }
    }
    if (result === 'complete') {
      const ticket = searchParams.get('ticket')
      const callbackKey = 'customer:' + (ticket || 'missing-ticket')
      if (!processedOAuthCallbacks.current.has(callbackKey)) {
        processedOAuthCallbacks.current.add(callbackKey)
        if (ticket) finishMetaConnection(ticket)
        else setNotice('Meta completion ticket is missing. Start a fresh connection.')
      }
    }
    if (result === 'error') {
      clearBrowserNonce()
      const messages = {
        invalid_state: 'The Meta login session could not be verified. Please try again.',
        expired_or_used_state: 'The Meta login request expired or was already used. Please reconnect.',
        authorization_cancelled: 'Meta authorization was cancelled.',
        permissions_missing: 'Required Meta permissions were not granted. Check your Business Login configuration.',
        temporarily_unavailable: 'Connection service is temporarily unavailable. Please try again.',
        connection_failed: 'Meta could not be connected. Please try again.',
      }
      setNotice(messages[reason] || 'Meta connection could not be completed.')
    }
    if (result) {
      setSearchParams({}, { replace: true })
      if (result !== 'complete') loadMetaStatus()
    }
  }, [searchParams, setSearchParams])

  async function save() {
    setSaving(true); setSaved(false)
    try {
      await apiFetch('/api/onboarding/connections', {
        method: 'POST',
        body: JSON.stringify({ whatsapp_number: whatsapp, cal_link: calLink }),
      })
      setSaved(true)
      window.setTimeout(() => setSaved(false), 3000)
    } catch (e) { setNotice(e.message) }
    finally { setSaving(false) }
  }

  async function connectMeta() {
    const lockKey = 'connect-customer-meta'
    if (activeMutations.current.has(lockKey)) return
    activeMutations.current.add(lockKey)
    setMetaConnecting(true)
    setNotice('')
    try {
      const browserNonce = createBrowserNonce()
      storeBrowserNonce(browserNonce)
      const result = await apiFetch('/api/integrations/meta/start', {
        method: 'POST',
        body: JSON.stringify({ browser_nonce: browserNonce }),
      })
      if (!result.authorization_url || !result.authorization_url.startsWith('https://www.facebook.com/')) {
        throw new Error('Meta returned an invalid authorization URL.')
      }
      window.location.assign(result.authorization_url)
    } catch (error) {
      clearBrowserNonce()
      setNotice(error.message || 'Meta authorization could not be started.')
      setMetaConnecting(false)
      activeMutations.current.delete(lockKey)
    }
  }

  function toggleAsset(connectionId, assetId, checked) {
    setSelectedAssets(current => {
      const currentIds = current[connectionId] || []
      return {
        ...current,
        [connectionId]: checked
          ? [...new Set([...currentIds, assetId])]
          : currentIds.filter(id => id !== assetId),
      }
    })
  }


  async function saveAssetSelection(connection) {
    setSavingAssets(connection.id)
    try {
      const result = await apiFetch('/api/integrations/meta/assets', {
        method: 'PUT',
        body: JSON.stringify({
          connection_id: connection.id,
          asset_ids: selectedAssets[connection.id] || [],
          account_preferences: (selectedAssets[connection.id] || []).map(provider_asset_id => ({
            provider_asset_id,
            management_mode: 'customer_managed',
            billing_owner: 'customer',
          })),
        }),
      })
      setNotice(`Saved ${result.selected_count} Meta ad account(s).`)
      await loadMetaStatus()
    } catch (error) {
      setNotice(error.message || 'Ad-account selection could not be saved.')
    } finally {
      setSavingAssets('')
    }
  }

  async function disconnectMeta(connection) {
    const lockKey = 'disconnect-customer:' + connection.id
    if (activeMutations.current.has(lockKey)) return
    if (!window.confirm('Disconnect this Meta account from ECM-AI? Its saved token and selected assets will be deleted.')) return
    activeMutations.current.add(lockKey)
    try {
      await apiFetch(`/api/integrations/meta/connections/${encodeURIComponent(connection.id)}`, { method: 'DELETE' })
      setNotice('Meta account disconnected. You can also remove ECM-AI from Meta Business Integrations to revoke its permission.')
      await loadMetaStatus()
    } catch (error) {
      setNotice(error.message || 'Meta account could not be disconnected.')
    } finally { activeMutations.current.delete(lockKey) }
  }

  if (loading) return <div className="p-6 text-gray-400">Loading...</div>

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Connections</h1>

      {notice && (
        <div role="status" aria-live="polite" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200">
          <div className="flex items-start justify-between gap-3">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notification">×</button>
          </div>
        </div>
      )}

      {clientAgencyRequests.length > 0 && (
        <section className="bg-white dark:bg-gray-800 rounded-xl p-6 border border-amber-200 dark:border-amber-900 shadow-sm space-y-3">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Agency access requests</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">A client workspace admin must approve an agency ad-account assignment before that agency can serve ads or read campaign data for this workspace.</p>
          {clientAgencyRequests.map(request => (
            <div key={request.assignment_id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-gray-200 dark:border-gray-700 p-3">
              <div><p className="font-medium text-sm">{request.agency_name}</p><p className="text-xs text-gray-500">{request.ad_account_name} · {request.provider_asset_id} · {request.status}</p></div>
              {request.status === 'pending' && <button type="button" onClick={() => acceptAgencyRequest(request.assignment_id)} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">Approve access</button>}
              {request.status === 'active' && <span className="text-xs text-green-700">Approved</span>}
            </div>
          ))}
        </section>
      )}

      <section className="bg-white dark:bg-gray-800 rounded-xl p-6 border border-gray-100 dark:border-gray-700 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Meta Ads</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">Connect Facebook Business Portfolio and choose the ad accounts ECM-AI can read.</p>
          </div>
          <span className="text-xs rounded-full bg-blue-50 text-blue-700 px-3 py-1 dark:bg-blue-950 dark:text-blue-200">Read-only</span>
        </div>

        {metaLoading ? (
          <p className="text-sm text-gray-400">Checking Meta connection...</p>
        ) : metaStatusError ? (
          <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
            <p className="text-sm text-amber-800 dark:text-amber-200">Meta connection status could not be loaded. Your saved connection has not been changed.</p>
            <button
              type="button"
              onClick={loadMetaStatus}
              className="rounded-lg border border-amber-500 px-4 py-2 text-sm font-semibold text-amber-800 dark:text-amber-200"
            >
              Retry connection status
            </button>
          </div>
        ) : (
          <>
            {metaState.connections.map(connection => (
              <div key={connection.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{connection.provider_user_name || 'Meta business account'}</p>
                    <p className="text-xs text-gray-500">Connected {connection.connected_at ? new Date(connection.connected_at).toLocaleString() : ''}</p>
                  </div>
                  <span className={`text-xs rounded-full px-2 py-1 ${connection.status === 'connected' ? 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'}`}>
                    {connection.status === 'connected' ? 'Connected' : 'Reconnect required'}
                  </span>
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-200">Facebook Pages</p>
                  {(connection.assets || []).filter(asset => asset.asset_type === 'page').length
                    ? connection.assets.filter(asset => asset.asset_type === 'page').map(asset => (
                      <div key={asset.id} className="rounded-md border border-gray-100 dark:border-gray-700 px-3 py-2">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{asset.name}</p>
                        <p className="text-xs text-gray-500">{asset.provider_asset_id}</p>
                      </div>
                    ))
                    : <p className="text-sm text-gray-500">No Facebook Pages were shared.</p>}
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-200 pt-2">Instagram professional accounts</p>
                  {(connection.assets || []).filter(asset => asset.asset_type === 'instagram_account').length
                    ? connection.assets.filter(asset => asset.asset_type === 'instagram_account').map(asset => (
                      <div key={asset.id} className="rounded-md border border-gray-100 dark:border-gray-700 px-3 py-2">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{asset.name}</p>
                        <p className="text-xs text-gray-500">{asset.provider_asset_id}</p>
                      </div>
                    ))
                    : <p className="text-sm text-gray-500">No linked Instagram professional accounts were found.</p>}
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-200">Ad accounts</p>
                  {(connection.assets || []).filter(asset => asset.asset_type === 'ad_account').length === 0 ? (
                    <p className="text-sm text-gray-500">No ad accounts were shared with this connection.</p>
                  ) : connection.assets.filter(asset => asset.asset_type === 'ad_account').map(asset => (
                    <div key={asset.id} className="rounded-md px-2 py-2 hover:bg-gray-50 dark:hover:bg-gray-700">
                      <label className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={(selectedAssets[connection.id] || []).includes(asset.provider_asset_id)}
                          onChange={event => toggleAsset(connection.id, asset.provider_asset_id, event.target.checked)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm text-gray-900 dark:text-white">{asset.name}</span>
                          <span className="block text-xs text-gray-500">{asset.provider_asset_id}{asset.currency ? ` · ${asset.currency}` : ''}{asset.timezone_name ? ` · ${asset.timezone_name}` : ''}</span>
                        </span>
                        {asset.selected && <span className="text-xs text-green-700 dark:text-green-300">Selected</span>}
                      </label>
                      {(selectedAssets[connection.id] || []).includes(asset.provider_asset_id) && (
                        <p className="mt-2 rounded-md bg-slate-50 dark:bg-gray-700 px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
                          Customer-owned account · Customer manages the account and pays Meta directly.
                          For agency-managed service, use the separate Agency workspace connection and client approval flow below.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => saveAssetSelection(connection)}
                    disabled={savingAssets === connection.id || connection.status !== 'connected'}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {savingAssets === connection.id ? 'Saving...' : 'Save selected accounts'}
                  </button>
                  <button type="button" onClick={() => disconnectMeta(connection)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 dark:border-gray-600 dark:text-gray-200">
                    Disconnect
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={connectMeta}
              disabled={!metaState.enabled || metaConnecting}
              className="w-full rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 disabled:opacity-50"
            >
              {metaConnecting ? 'Redirecting to Meta...' : metaState.connections.length ? 'Connect another Meta account' : 'Connect Meta Business'}
            </button>
            {!metaStatusError && !metaState.enabled && (
              <p className="text-xs text-amber-700 dark:text-amber-300">Meta connection is disabled because the server-side Meta app configuration is incomplete or turned off. The platform administrator must verify staging settings.</p>
            )}
          </>
        )}
        <p className="text-xs text-gray-500 dark:text-gray-400">Connected Pages and Instagram accounts are shown here. Ads access is currently read-only; campaign creation and spend controls remain disabled until Meta approves the required permissions.</p>
      </section>

      <section className="bg-white dark:bg-gray-800 rounded-xl p-6 border border-gray-100 dark:border-gray-700 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Agency-managed accounts</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Connect an agency-owned Meta account once, then assign verified ad accounts to separate client workspaces. Client-owned connections remain independent.</p>
        </div>
        {agencyLoading ? <p className="text-sm text-gray-400">Loading agency workspace...</p> : agencyStatusError ? (
          <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
            <p className="text-sm text-amber-800 dark:text-amber-200">Some agency connection or assignment details are temporarily unavailable. Existing connections and assignments have not been changed.</p>
            <button
              type="button"
              onClick={loadAgencyStatus}
              disabled={agencyLoading}
              aria-busy={agencyLoading}
              className="rounded-lg border border-amber-500 px-4 py-2 text-sm font-semibold text-amber-800 dark:text-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {agencyLoading ? 'Retrying...' : 'Retry agency status'}
            </button>
          </div>
        ) : (
          <>
            {!agencyWorkspace ? (
              <div className="space-y-2">
                <label className="block text-sm font-medium">Agency workspace name</label>
                <input value={agencyName} onChange={event => setAgencyName(event.target.value)} maxLength={120} placeholder="Your agency name" className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-transparent px-3 py-2" />
                <button type="button" onClick={createAgencyWorkspace} disabled={agencyBusy || !agencyName.trim()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{agencyBusy ? 'Saving...' : 'Create agency workspace'}</button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="font-medium text-gray-900 dark:text-white">{agencyWorkspace.name}</p><p className="text-xs text-gray-500">Agency workspace · {agencyWorkspace.status}</p></div>
                  <button type="button" onClick={connectAgencyMeta} disabled={agencyBusy || !metaState.enabled} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{agencyBusy ? 'Connecting...' : agencyConnections.length ? 'Connect another agency Meta account' : 'Connect agency Meta account'}</button>
                </div>
                {agencyConnections.map(connection => (
                  <div key={connection.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-2">
                    <div className="flex justify-between gap-2"><div><p className="font-medium">{connection.provider_user_name || 'Agency Meta account'}</p><p className="text-xs text-gray-500">{connection.verified_ad_accounts || 0} verified owned ad account(s)</p></div><span className="text-xs">{connection.status}</span></div>
                    {(connection.ad_accounts || []).map(account => (
                      <div key={account.id} className="text-sm flex flex-wrap justify-between gap-2 border-t border-gray-100 dark:border-gray-700 pt-2">
                        <span>{account.name} · {account.provider_asset_id}</span>
                        <span className={account.ownership_verified ? 'text-green-700' : 'text-amber-700'}>{account.ownership_verified ? 'Ownership verified' : 'Not assignable'}</span>
                      </div>
                    ))}
                    <button type="button" onClick={() => disconnectAgencyMeta(connection)} className="text-xs text-red-600 underline">Disconnect agency Meta</button>
                  </div>
                ))}
                {agencyConnections.some(connection => (connection.ad_accounts || []).some(account => account.ownership_verified)) && (
                  <div className="rounded-lg bg-gray-50 dark:bg-gray-900 p-3 space-y-3">
                    <h3 className="font-medium text-sm">Assign verified ad account to a client</h3>
                    <select value={agencySelectedAccount} onChange={event => setAgencySelectedAccount(event.target.value)} className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-transparent p-2">
                      <option value="">Select verified agency ad account</option>
                      {agencyConnections.flatMap(connection => (connection.ad_accounts || []).filter(account => account.ownership_verified).map(account => <option key={account.id} value={account.id}>{account.name} · {account.provider_asset_id}</option>))}
                    </select>
                    <select value={agencySelectedClient} onChange={event => setAgencySelectedClient(event.target.value)} className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-transparent p-2">
                      <option value="">Select client workspace</option>
                      {agencyClients.map(client => <option key={client.brand_id} value={client.brand_id}>{client.name}</option>)}
                    </select>
                    <button type="button" onClick={assignAgencyAccount} disabled={agencyBusy || !agencySelectedAccount || !agencySelectedClient} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{agencyBusy ? 'Saving...' : 'Assign account'}</button>
                  </div>
                )}
                <div className="space-y-2">
                  <h3 className="font-medium text-sm">Client assignments</h3>
                  {agencyAssignments.length === 0 ? <p className="text-xs text-gray-500">No client assignments yet.</p> : agencyAssignments.map(assignment => (
                    <div key={assignment.assignment_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 dark:border-gray-700 p-2">
                      <div><p className="text-sm font-medium">{assignment.client_name}</p><p className="text-xs text-gray-500">{assignment.ad_account_name} · {assignment.provider_asset_id} · {assignment.status}</p></div>
                      {assignment.status === 'active' && <button type="button" onClick={() => revokeAgencyAssignment(assignment.assignment_id)} className="text-xs text-red-600 underline">Revoke</button>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </section>

      <section className="bg-white dark:bg-gray-800 rounded-xl p-6 border border-gray-100 dark:border-gray-700 shadow-sm space-y-5">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Other connections</h2>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">WhatsApp Business Number</label>
          <input
            className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-4 py-2 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="+91 98765 43210"
            value={whatsapp}
            onChange={e => setWhatsapp(e.target.value)}
          />
          <p className="text-xs text-gray-400 mt-1">Number is saved as workspace information; WhatsApp messaging is not connected yet.</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Cal.com Booking Link (saved only)</label>
          <input
            className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-4 py-2 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="https://cal.com/your-name"
            value={calLink}
            onChange={e => setCalLink(e.target.value)}
          />
          <p className="text-xs text-gray-400 mt-1">Saved as workspace information only; booking integration is not active yet.</p>
        </div>
        <button onClick={save} disabled={saving} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 rounded-xl disabled:opacity-50">
          {saving ? 'Saving...' : saved ? 'Saved!' : 'Save Connections'}
        </button>
      </section>
    </div>
  )
}
