import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiFetch } from '../utils/api.js'

const META_BROWSER_NONCE_KEY = 'ecm_meta_oauth_browser_nonce'

function createBrowserNonce() {
  const bytes = new Uint8Array(32)
  window.crypto.getRandomValues(bytes)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export default function Connections() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [whatsapp, setWhatsapp] = useState('')
  const [calLink, setCalLink] = useState('')
  const [saved, setSaved] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [metaLoading, setMetaLoading] = useState(true)
  const [metaConnecting, setMetaConnecting] = useState(false)
  const [metaState, setMetaState] = useState({ enabled: false, agencyBillingAvailable: false, connections: [] })
  const [selectedAssets, setSelectedAssets] = useState({})
  const [accountPreferences, setAccountPreferences] = useState({})
  const [metaStatusError, setMetaStatusError] = useState(false)
  const [savingAssets, setSavingAssets] = useState('')
  const [notice, setNotice] = useState('')

  async function loadMetaStatus() {
    setMetaLoading(true)
    try {
      const result = await apiFetch('/api/integrations/meta/status')
      setMetaStatusError(false)
      setMetaState({ enabled: Boolean(result.enabled), agencyBillingAvailable: Boolean(result.agency_billing_available), connections: result.connections || [] })
      const selections = {}
      const preferences = {}
      for (const connection of result.connections || []) {
        selections[connection.id] = (connection.assets || [])
          .filter(asset => asset.asset_type === 'ad_account' && asset.selected)
          .map(asset => asset.provider_asset_id)
        for (const asset of connection.assets || []) {
          if (asset.asset_type === 'ad_account') preferences[asset.provider_asset_id] = {
            management_mode: asset.management_mode || 'customer_managed',
            billing_owner: asset.billing_owner || 'customer',
          }
        }
      }
      setSelectedAssets(selections)
      setAccountPreferences(preferences)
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
        setMetaState({ enabled: Boolean(meta.value.enabled), agencyBillingAvailable: Boolean(meta.value.agency_billing_available), connections: meta.value.connections || [] })
        const selections = {}
        const preferences = {}
        for (const connection of meta.value.connections || []) {
          selections[connection.id] = (connection.assets || [])
            .filter(asset => asset.asset_type === 'ad_account' && asset.selected)
            .map(asset => asset.provider_asset_id)
          for (const asset of connection.assets || []) {
            if (asset.asset_type === 'ad_account') preferences[asset.provider_asset_id] = {
              management_mode: asset.management_mode || 'customer_managed',
              billing_owner: asset.billing_owner || 'customer',
            }
          }
        }
        setSelectedAssets(selections)
        setAccountPreferences(preferences)
      } else {
        setMetaStatusError(true)
        setNotice('Could not reach the Meta connection service. Please retry in a moment.')
      }
    }).finally(() => { if (active) { setLoading(false); setMetaLoading(false) } })
    return () => { active = false }
  }, [])

  async function finishMetaConnection(ticket) {
    const browserNonce = window.sessionStorage.getItem(META_BROWSER_NONCE_KEY)
    if (!browserNonce) {
      setNotice('Meta returned in a different browser session. Start Connect Meta again in this same browser.')
      return
    }
    try {
      const result = await apiFetch('/api/integrations/meta/complete', {
        method: 'POST',
        body: JSON.stringify({ ticket, browser_nonce: browserNonce }),
      })
      window.sessionStorage.removeItem(META_BROWSER_NONCE_KEY)
      setNotice(`Meta connected. ${result.asset_count || 0} business assets found; choose the ad accounts to enable.`)
      await loadMetaStatus()
    } catch (error) {
      window.sessionStorage.removeItem(META_BROWSER_NONCE_KEY)
      setNotice(error.message || 'Meta connection could not be finalized. Start a fresh connection.')
    }
  }

  useEffect(() => {
    const result = searchParams.get('meta')
    const reason = searchParams.get('reason')
    if (result === 'complete') {
      const ticket = searchParams.get('ticket')
      if (ticket) finishMetaConnection(ticket)
      else setNotice('Meta completion ticket is missing. Start a fresh connection.')
    }
    if (result === 'error') {
      window.sessionStorage.removeItem(META_BROWSER_NONCE_KEY)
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
    setMetaConnecting(true)
    setNotice('')
    try {
      const browserNonce = createBrowserNonce()
      window.sessionStorage.setItem(META_BROWSER_NONCE_KEY, browserNonce)
      const result = await apiFetch('/api/integrations/meta/start', {
        method: 'POST',
        body: JSON.stringify({ browser_nonce: browserNonce }),
      })
      if (!result.authorization_url || !result.authorization_url.startsWith('https://www.facebook.com/')) {
        throw new Error('Meta returned an invalid authorization URL.')
      }
      window.location.assign(result.authorization_url)
    } catch (error) {
      window.sessionStorage.removeItem(META_BROWSER_NONCE_KEY)
      setNotice(error.message || 'Meta authorization could not be started.')
      setMetaConnecting(false)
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

  function updateAccountPreference(assetId, field, value) {
    setAccountPreferences(current => {
      const previous = { management_mode: 'customer_managed', billing_owner: 'customer', ...current[assetId] }
      const updated = { ...previous, [field]: value }
      if (field === 'management_mode' && value !== 'agency_managed') updated.billing_owner = 'customer'
      return { ...current, [assetId]: updated }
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
            management_mode: accountPreferences[provider_asset_id]?.management_mode || 'customer_managed',
            billing_owner: accountPreferences[provider_asset_id]?.billing_owner || 'customer',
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
    if (!window.confirm('Disconnect this Meta account from ECM-AI? Its saved token and selected assets will be deleted.')) return
    try {
      await apiFetch(`/api/integrations/meta/connections/${encodeURIComponent(connection.id)}`, { method: 'DELETE' })
      setNotice('Meta account disconnected. You can also remove ECM-AI from Meta Business Integrations to revoke its permission.')
      await loadMetaStatus()
    } catch (error) {
      setNotice(error.message || 'Meta account could not be disconnected.')
    }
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
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                          <label className="text-xs text-gray-600 dark:text-gray-300">
                            Management
                            <select className="mt-1 w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-2" value={accountPreferences[asset.provider_asset_id]?.management_mode || 'customer_managed'} onChange={event => updateAccountPreference(asset.provider_asset_id, 'management_mode', event.target.value)}>
                              <option value="customer_managed">Customer manages</option>
                              <option value="agency_managed">Agency manages</option>
                            </select>
                          </label>
                          <label className="text-xs text-gray-600 dark:text-gray-300">
                            Who pays Meta?
                            <select className="mt-1 w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-2" value={accountPreferences[asset.provider_asset_id]?.billing_owner || 'customer'} onChange={event => updateAccountPreference(asset.provider_asset_id, 'billing_owner', event.target.value)}>
                              <option value="customer">Customer pays Meta</option>
                              {metaState.agencyBillingAvailable && <option value="agency" disabled={accountPreferences[asset.provider_asset_id]?.management_mode !== 'agency_managed'}>Agency pays Meta (verified agency-owned account only)</option>}
                            </select>
                          </label>
                        </div>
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
