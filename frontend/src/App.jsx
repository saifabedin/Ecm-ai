import React, { lazy, Suspense } from 'react'
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import Header from './components/Header'
const Dashboard = lazy(() => import('./components/Dashboard'))
const Discover = lazy(() => import('./components/Discover'))
const KnowledgeGraph = lazy(() => import('./components/KnowledgeGraph'))
const AgentMemory = lazy(() => import('./components/AgentMemory'))
const KnowledgeGalaxy = lazy(() => import('./components/KnowledgeGalaxy'))
const AgentCollaboration = lazy(() => import('./components/AgentCollaboration'))
const SelfLearning = lazy(() => import('./components/SelfLearning'))
const ExecutiveDashboard = lazy(() => import('./components/ExecutiveDashboard'))
const SystemHealth = lazy(() => import('./components/SystemHealth'))
const CreateContent = lazy(() => import('./components/create/CreateContent'))
const ManageAds = lazy(() => import('./components/ads/ManageAds'))
const ContentCalendar = lazy(() => import('./components/calendar/ContentCalendar'))
const CRM = lazy(() => import('./components/CRM'))
const Research = lazy(() => import('./components/Research'))
const Documents = lazy(() => import('./components/Documents'))
const Funnel = lazy(() => import('./components/Funnel'))
const Outreach = lazy(() => import('./components/Outreach'))
const VoiceCalls = lazy(() => import('./components/VoiceCalls'))
const Chat = lazy(() => import('./components/Chat'))
const AITeam = lazy(() => import('./components/AITeam'))
const HelpCenter = lazy(() => import('./components/HelpCenter'))
const Proposals = lazy(() => import('./components/Proposals'))
const LeadIntel = lazy(() => import('./components/LeadIntel'))
const Meetings = lazy(() => import('./components/Meetings'))
const ClientSuccess = lazy(() => import('./components/ClientSuccess'))
const Autopilot = lazy(() => import('./components/Autopilot'))
const ImageStudio = lazy(() => import('./components/studio/ImageStudio'))
const VideoStudio = lazy(() => import('./components/studio/VideoStudio'))
const Settings = lazy(() => import('./components/Settings'))
const Billing = lazy(() => import('./components/Billing'))
const Connections = lazy(() => import('./components/Connections'))
const AdminPanel = lazy(() => import('./components/admin/AdminPanel'))
const Login = lazy(() => import('./components/auth/Login'))
const Register = lazy(() => import('./components/auth/Register'))
const DataDeletionStatus = lazy(() => import('./components/PrivacyDataDeletion'))
const Onboarding = lazy(() => import('./components/auth/Onboarding'))
import ProtectedRoute from './components/auth/ProtectedRoute'
import { ThemeProvider } from './context/ThemeContext'
import { AuthProvider } from './context/AuthContext'
import { SidebarProvider, useSidebar } from './context/SidebarContext'
import FeatureUnavailable from './components/FeatureUnavailable'
import { isFeatureAvailable } from './config/featureAvailability.js'

/**
 * Layout component that manages the shared UI elements (Sidebar, Header) 
 * and handles the responsive margin shift based on sidebar state.
 */
function Layout({ children }) {
  const { isCollapsed } = useSidebar()
  
  return (
    <div className="flex bg-gray-50 dark:bg-gray-900 min-h-screen font-['Outfit',sans-serif] transition-colors duration-300">
      {/* Sidebar - Reconstructed with exact fidelity and collapse logic */}
      <Sidebar />
      
      {/* Main Content Area - shifts with sidebar width */}
      <main className={`flex-1 min-h-screen flex flex-col transition-all duration-300 ${isCollapsed ? 'ml-[90px]' : 'ml-[290px]'}`}>
        <Header />
        
        <div className="flex-1">
          {children}
        </div>

        {/* Footer fidelity */}
        <footer className="mt-auto border-t border-gray-200 p-6 text-center text-xs text-gray-400 dark:border-gray-800">
          Copyright © 2026 FixMyLeads - AI Sales Platform
        </footer>
      </main>
    </div>
  )
}

function FeatureGate({ path, children }) {
  return isFeatureAvailable(path) ? children : <FeatureUnavailable path={path} />
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SidebarProvider>
          <Router>
            <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center text-sm text-gray-500" role="status" aria-live="polite">Loading page...</div>}>
              <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/privacy/data-deletion" element={<DataDeletionStatus />} />
              <Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
              <Route path="/" element={<ProtectedRoute><Layout><Dashboard /></Layout></ProtectedRoute>} />
              <Route path="/content/discover" element={<ProtectedRoute><Layout><FeatureGate path="/content/discover"><Discover /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/knowledge-graph" element={<ProtectedRoute><Layout><FeatureGate path="/knowledge-graph"><KnowledgeGraph /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/agent-memory" element={<ProtectedRoute><Layout><FeatureGate path="/agent-memory"><AgentMemory /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/knowledge-galaxy" element={<ProtectedRoute><Layout><FeatureGate path="/knowledge-galaxy"><KnowledgeGalaxy /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/agent-collaboration" element={<ProtectedRoute><Layout><FeatureGate path="/agent-collaboration"><AgentCollaboration /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/self-learning" element={<ProtectedRoute><Layout><FeatureGate path="/self-learning"><SelfLearning /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/executive-dashboard" element={<ProtectedRoute><Layout><FeatureGate path="/executive-dashboard"><ExecutiveDashboard /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/system-health" element={<ProtectedRoute><Layout><FeatureGate path="/system-health"><SystemHealth /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/content/create" element={<ProtectedRoute><Layout><FeatureGate path="/content/create"><CreateContent /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/content/ads" element={<ProtectedRoute><Layout><FeatureGate path="/content/ads"><ManageAds /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/content/schedule" element={<ProtectedRoute><Layout><FeatureGate path="/content/schedule"><ContentCalendar /></FeatureGate></Layout></ProtectedRoute>} />

              <Route path="/crm" element={<ProtectedRoute><Layout><FeatureGate path="/crm"><CRM /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/research" element={<ProtectedRoute><Layout><FeatureGate path="/research"><Research /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/documents" element={<ProtectedRoute><Layout><FeatureGate path="/documents"><Documents /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/funnel" element={<ProtectedRoute><Layout><FeatureGate path="/funnel"><Funnel /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/leads/outreach" element={<ProtectedRoute><Layout><FeatureGate path="/leads/outreach"><Outreach /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/leads/voice" element={<ProtectedRoute><Layout><FeatureGate path="/leads/voice"><VoiceCalls /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/chat" element={<ProtectedRoute><Layout><FeatureGate path="/chat"><Chat /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/ai-team" element={<ProtectedRoute><Layout><FeatureGate path="/ai-team"><AITeam /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/help" element={<ProtectedRoute><Layout><HelpCenter /></Layout></ProtectedRoute>} />
              <Route path="/proposals" element={<ProtectedRoute><Layout><FeatureGate path="/proposals"><Proposals /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/leads/intel" element={<ProtectedRoute><Layout><FeatureGate path="/leads/intel"><LeadIntel /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/meetings" element={<ProtectedRoute><Layout><FeatureGate path="/meetings"><Meetings /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/clients" element={<ProtectedRoute><Layout><FeatureGate path="/clients"><ClientSuccess /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/autopilot" element={<ProtectedRoute><Layout><FeatureGate path="/autopilot"><Autopilot /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/studio/image" element={<ProtectedRoute><Layout><FeatureGate path="/studio/image"><ImageStudio /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/studio/video" element={<ProtectedRoute><Layout><FeatureGate path="/studio/video"><VideoStudio /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/billing" element={<ProtectedRoute><Layout><FeatureGate path="/billing"><Billing /></FeatureGate></Layout></ProtectedRoute>} />
              <Route path="/connections" element={<ProtectedRoute><Layout><Connections /></Layout></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute><Layout><Settings /></Layout></ProtectedRoute>} />
              <Route path="/admin" element={<ProtectedRoute adminOnly><Layout><FeatureGate path="/admin"><AdminPanel /></FeatureGate></Layout></ProtectedRoute>} />

              {/* Catch-all redirect to Home for any placeholder paths */}
              <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </Router>
        </SidebarProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}

export default App
