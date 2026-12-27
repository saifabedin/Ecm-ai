import React, { useState, useCallback, useEffect } from 'react'
import {
  Wand2,
  Copy,
  CheckCheck,
  RefreshCw,
  Save,
  Sparkles,
  Loader2,
  FileText,
  Video
} from 'lucide-react'
import PromptEditor from './PromptEditor'
import ContentForm from './ContentForm'
import PlatformSelector from './PlatformSelector'
import PhoneMockup from './PhoneMockup'
import OutputDetails from './OutputDetails'
import VideoGenerator from './VideoGenerator'
import { apiFetch } from '../../utils/api.js'

export default function CreateContent() {
  /* ─── Tabs ─── */
  const [activeTab, setActiveTab] = useState('content')

  /* ─── State ─── */
  const [prompt, setPrompt] = useState(
    'Create engaging social media content for my business. Include a compelling hook, useful information, a clear call to action, and a platform-appropriate caption.'
  )
  const [inputs, setInputs] = useState({
    clinicName: '',
    location: '',
    audience: 'general',
    goal: 'awareness',
    tone: 'friendly',
    avatarImage: null,
  })
  const [selectedPlatform, setSelectedPlatform] = useState('instagram')
  const [generatedContent, setGeneratedContent] = useState(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [generationError, setGenerationError] = useState('')
  const [caption, setCaption] = useState('')
  const [copiedCaption, setCopiedCaption] = useState(false)
  const [copiedScript, setCopiedScript] = useState(false)

  const [savedDraft, setSavedDraft] = useState(false)
  const [drafts, setDrafts] = useState([])
  const [selectedDraftId, setSelectedDraftId] = useState('')
  const [draftTitle, setDraftTitle] = useState('')
  const [draftBusy, setDraftBusy] = useState(false)
  const [draftNotice, setDraftNotice] = useState('')

  const loadDrafts = useCallback(async () => {
    try {
      const result = await apiFetch('/api/content/drafts?limit=100')
      setDrafts(Array.isArray(result.drafts) ? result.drafts : [])
    } catch (error) {
      setDraftNotice(error.message || 'Saved drafts could not be loaded.')
    }
  }, [])

  useEffect(() => {
    loadDrafts()
  }, [loadDrafts])

  const handleLoadDraft = useCallback(async (draftId) => {
    if (!draftId) {
      setSelectedDraftId('')
      setDraftTitle('')
      return
    }
    setDraftBusy(true)
    setDraftNotice('')
    try {
      const result = await apiFetch('/api/content/drafts/' + encodeURIComponent(draftId))
      const draft = result.draft
      if (!draft) throw new Error('The selected draft was not returned by the server.')
      const savedContent = draft.content && typeof draft.content === 'object' ? draft.content : {}
      setSelectedDraftId(draft.id)
      setDraftTitle(draft.title || '')
      setSelectedPlatform(draft.platform)
      setCaption(draft.caption || '')
      setGeneratedContent(savedContent.generatedContent || null)
      if (savedContent.prompt) setPrompt(savedContent.prompt)
      if (savedContent.inputs && typeof savedContent.inputs === 'object') {
        setInputs(current => ({ ...current, ...savedContent.inputs }))
      }
      setDraftNotice('Draft loaded.')
    } catch (error) {
      setDraftNotice(error.message || 'Draft could not be loaded.')
    } finally {
      setDraftBusy(false)
    }
  }, [])


  /* ─── Handlers ─── */
  const pollJobStatus = async (jobId, maxAttempts = 60, intervalMs = 3000) => {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const status = await apiFetch('/api/engines/' + (jobId ? 'content-generation' : 'content-generation') + '/status/' + encodeURIComponent(jobId))
      if (status.status === 'done') return status
      if (status.status === 'failed') throw new Error(status.error || 'Generation job failed')
      await new Promise((r) => setTimeout(r, intervalMs))
    }
    throw new Error('Job timed out')
  }

  const handleGenerate = useCallback(async () => {
    setIsGenerating(true)
    setGenerationError('')
    try {
      const payload = {
        jobType: 'research',
        prompt,
        clinicName: inputs.clinicName,
        location: inputs.location,
        audience: inputs.audience,
        goal: inputs.goal,
        tone: inputs.tone,
      }
      const queued = await apiFetch('/api/engines/content-generation/run', {
        method: 'POST',
        body: JSON.stringify({ input: payload, options: {} }),
      })
      if (!queued.job_id) throw new Error('The content engine did not return a job ID.')
      const result = await pollJobStatus(queued.job_id)
      if (result && result.result) {
        const content = result.result
        setGeneratedContent({
          hook: content.hook || '',
          body: content.body || '',
          cta: content.cta || '',
          caption: content.caption || '',
          hashtags: content.hashtags || '',
          script: content.script || '',
          hookVariations: content.hookVariations || [],
        })
        setCaption(content.caption || '')
      }
    } catch (err) {
      setGenerationError(err.message || 'Content generation failed. Please try again.')
      console.error('Generation failed:', err)
    } finally {
      setIsGenerating(false)
    }
  }, [prompt, inputs])

  const handleRegenerate = useCallback(async () => {
    setIsGenerating(true)
    setGenerationError('')
    try {
      const payload = {
        jobType: 'research',
        prompt,
        clinicName: inputs.clinicName,
        location: inputs.location,
        audience: inputs.audience,
        goal: inputs.goal,
        tone: inputs.tone,
        regenerate: true,
      }
      const queued = await apiFetch('/api/engines/content-generation/run', {
        method: 'POST',
        body: JSON.stringify({ input: payload, options: {} }),
      })
      if (!queued.job_id) throw new Error('The content engine did not return a job ID.')
      const result = await pollJobStatus(queued.job_id)
      if (result && result.result) {
        const content = result.result
        setGeneratedContent({
          hook: content.hook || '',
          body: content.body || '',
          cta: content.cta || '',
          caption: content.caption || '',
          hashtags: content.hashtags || '',
          script: content.script || '',
          hookVariations: content.hookVariations || [],
        })
        setCaption(content.caption || '')
      }
    } catch (err) {
      setGenerationError(err.message || 'Content regeneration failed. Please try again.')
      console.error('Regeneration failed:', err)
    } finally {
      setIsGenerating(false)
    }
  }, [prompt, inputs])

  const copyToClipboard = useCallback((text, type) => {
    navigator.clipboard.writeText(text)
    if (type === 'caption') {
      setCopiedCaption(true)
      setTimeout(() => setCopiedCaption(false), 2500)
    } else {
      setCopiedScript(true)
      setTimeout(() => setCopiedScript(false), 2500)
    }
  }, [])


const handleSaveDraft = useCallback(async () => {
    setDraftBusy(true)
    setDraftNotice('')
    try {
      const draft = {
        platform: selectedPlatform,
        title: (draftTitle || generatedContent?.hook || ('Untitled ' + selectedPlatform + ' draft')).trim().slice(0, 200),
        caption: caption || generatedContent?.caption || '',
        content: {
          prompt,
          inputs: {
            ...inputs,
            avatarImage: typeof inputs.avatarImage === 'string' && inputs.avatarImage.startsWith('data:') ? null : inputs.avatarImage,
          },
          generatedContent,
        },
        status: 'draft',
      }
      const url = selectedDraftId
        ? '/api/content/drafts/' + encodeURIComponent(selectedDraftId)
        : '/api/content/drafts'
      const result = await apiFetch(url, {
        method: selectedDraftId ? 'PUT' : 'POST',
        body: JSON.stringify({ draft }),
      })
      const saved = result.draft
      if (!saved?.id) throw new Error('The server did not confirm the saved draft.')
      setSelectedDraftId(saved.id)
      setDraftTitle(saved.title || draft.title)
      setSavedDraft(true)
      await loadDrafts()
      setDraftNotice('Draft saved to this workspace.')
      window.setTimeout(() => setSavedDraft(false), 2500)
    } catch (error) {
      setSavedDraft(false)
      setDraftNotice(error.message || 'Draft could not be saved.')
    } finally {
      setDraftBusy(false)
    }
  }, [selectedPlatform, draftTitle, caption, prompt, inputs, generatedContent, selectedDraftId, loadDrafts])

  const handleDeleteDraft = useCallback(async () => {
    if (!selectedDraftId || !window.confirm('Delete this saved draft from this workspace?')) return
    setDraftBusy(true)
    setDraftNotice('')
    try {
      await apiFetch('/api/content/drafts/' + encodeURIComponent(selectedDraftId), { method: 'DELETE' })
      setSelectedDraftId('')
      setDraftTitle('')
      setGeneratedContent(null)
      setCaption('')
      await loadDrafts()
      setDraftNotice('Draft deleted.')
    } catch (error) {
      setDraftNotice(error.message || 'Draft could not be deleted.')
    } finally {
      setDraftBusy(false)
    }
  }, [selectedDraftId, loadDrafts]);

  /* ─── Preview content object passed to phone ─── */
  const previewContent = generatedContent ? {
    ...generatedContent,
    clinicName: inputs.clinicName,
    location: inputs.location,
  } : {
    hook: '',
    cta: '',
    caption: '',
    hashtags: '',
    clinicName: inputs.clinicName,
    location: inputs.location,
  }

  return (
    <div className="p-6 lg:p-10 transition-colors">
      {/* Page header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Create Content</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Generate AI-powered social content and cinematic video reels
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-8 p-1 rounded-xl bg-gray-100 dark:bg-white/[0.05] w-fit">
        <button
          onClick={() => setActiveTab('content')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all ${
            activeTab === 'content'
              ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <FileText size={16} />
          Content
        </button>
        <button
          onClick={() => setActiveTab('video')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all ${
            activeTab === 'video'
              ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <Video size={16} />
          AI Reel
        </button>
      </div>

      {/* Content Tab */}
      {activeTab === 'content' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
              <PromptEditor value={prompt} onChange={setPrompt} />
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="flex items-center gap-2 mb-5">
                <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Content Settings</span>
              </div>
              <ContentForm inputs={inputs} onChange={setInputs} />
            </div>

            <button
              onClick={generatedContent ? handleRegenerate : handleGenerate}
              disabled={isGenerating}
              className={`w-full flex items-center justify-center gap-2.5 h-12 rounded-xl font-bold text-sm transition-all duration-200 shadow-lg ${
                isGenerating
                  ? 'bg-brand-400 text-white/80 cursor-not-allowed shadow-brand-500/10'
                  : 'bg-brand-500 text-white hover:bg-brand-600 shadow-brand-500/20 active:scale-[0.98]'
              }`}
            >
              {isGenerating ? (
                <><Loader2 size={18} className="animate-spin" /> Generating...</>
              ) : generatedContent ? (
                <><RefreshCw size={18} /> Regenerate</>
              ) : (
                <><Wand2 size={18} /> Generate Content</>
              )}
            </button>
          </div>

          <div className="lg:col-span-3 space-y-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="flex items-center gap-2 mb-5">
                <Sparkles size={14} className="text-brand-500" />
                <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Live Preview</span>
              </div>
              <PlatformSelector selected={selectedPlatform} onSelect={setSelectedPlatform} />
              {generationError && <p className="mt-3 text-sm text-red-600" role="alert">{generationError}</p>}
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="content-draft-title" className="block mb-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">Draft name</label>
                  <input
                    id="content-draft-title"
                    value={draftTitle}
                    onChange={(event) => setDraftTitle(event.target.value)}
                    maxLength={200}
                    placeholder="e.g. January product launch"
                    className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm dark:border-gray-800 dark:bg-white/[0.03] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="saved-content-drafts" className="block mb-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">Saved drafts</label>
                  <select
                    id="saved-content-drafts"
                    value={selectedDraftId}
                    onChange={(event) => handleLoadDraft(event.target.value)}
                    disabled={draftBusy}
                    className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm dark:border-gray-800 dark:bg-gray-900 dark:text-white"
                  >
                    <option value="">New draft</option>
                    {drafts.map((draft) => (
                      <option key={draft.id} value={draft.id}>
                        {draft.title || 'Untitled'} · {draft.platform} · {new Date(draft.updated_at).toLocaleDateString()}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {draftNotice && <p className="mt-3 text-xs text-gray-500 dark:text-gray-400" role="status" aria-live="polite">{draftNotice}</p>}
              {generatedContent ? (
                <PhoneMockup platform={selectedPlatform} content={previewContent} caption={caption} onCaptionChange={setCaption} />
              ) : (
                <div className="flex justify-center py-4">
                  <div className="w-[280px] aspect-[9/16] rounded-[2.5rem] border-[3px] border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-white/[0.02] flex items-center justify-center">
                    <div className="text-center px-8">
                      <div className="w-12 h-12 mx-auto mb-4 rounded-2xl bg-brand-50 dark:bg-brand-500/10 flex items-center justify-center">
                        <Wand2 size={22} className="text-brand-500" />
                      </div>
                      <p className="text-sm font-semibold text-gray-500 dark:text-gray-400">Preview will appear here</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">Generate content to see a live preview</p>
                    </div>
                  </div>
                </div>
              )}
              {generatedContent && (
                <p className="text-center text-[11px] text-gray-400 dark:text-gray-500 mt-2">
                  Click on the caption inside the preview to edit it directly
                </p>
              )}
            </div>
            {generatedContent && <OutputDetails content={generatedContent} />}
            {generatedContent && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button onClick={() => copyToClipboard(caption || generatedContent.caption, 'caption')}
                  className={`flex items-center justify-center gap-2 h-11 rounded-xl text-sm font-semibold transition-all ${copiedCaption ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' : 'border border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-300 dark:hover:border-gray-700'}`}
                >{copiedCaption ? <CheckCheck size={16} /> : <Copy size={16} />} {copiedCaption ? 'Copied!' : 'Caption'}</button>
                <button onClick={() => copyToClipboard(generatedContent.script, 'script')}
                  className={`flex items-center justify-center gap-2 h-11 rounded-xl text-sm font-semibold transition-all ${copiedScript ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' : 'border border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-300 dark:hover:border-gray-700'}`}
                >{copiedScript ? <CheckCheck size={16} /> : <Copy size={16} />} {copiedScript ? 'Copied!' : 'Script'}</button>
                <button onClick={handleRegenerate} disabled={isGenerating}
                  className="flex items-center justify-center gap-2 h-11 rounded-xl text-sm font-semibold border border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-300 dark:hover:border-gray-700 transition-all disabled:opacity-50"
                ><RefreshCw size={16} className={isGenerating ? 'animate-spin' : ''} /> Regenerate</button>
                <button onClick={handleSaveDraft} disabled={draftBusy}
                  className={`flex items-center justify-center gap-2 h-11 rounded-xl text-sm font-semibold transition-all ${savedDraft ? 'bg-brand-500 text-white shadow-lg shadow-brand-500/20' : 'border border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-300 dark:hover:border-gray-700'}`}
                >{draftBusy ? <Loader2 size={16} className="animate-spin" /> : savedDraft ? <CheckCheck size={16} /> : <Save size={16} />} {draftBusy ? 'Saving...' : savedDraft ? 'Saved!' : selectedDraftId ? 'Update Draft' : 'Save Draft'}</button>
                {selectedDraftId && <button onClick={handleDeleteDraft} disabled={draftBusy} className="col-span-2 sm:col-span-1 flex items-center justify-center h-11 rounded-xl border border-red-200 text-sm font-semibold text-red-600 disabled:opacity-50">Delete Draft</button>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Video Tab */}
      {activeTab === 'video' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
              <PromptEditor value={prompt} onChange={setPrompt} />
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="flex items-center gap-2 mb-5">
                <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Video Settings</span>
              </div>
              <ContentForm inputs={inputs} onChange={setInputs} />
            </div>
            <VideoGenerator inputs={inputs} prompt={prompt} />
          </div>
          <div className="lg:col-span-3 space-y-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="flex items-center gap-2 mb-5">
                <Video size={14} className="text-violet-500" />
                <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Video Preview</span>
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-12">
                Click "Generate AI Reel" to start — rendering takes 1-3 minutes
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
