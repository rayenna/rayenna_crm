import { useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { Toaster, toast } from 'react-hot-toast'
import {
  RAYENNA_BROWSER_STORAGE_ERROR_EVENT,
  type BrowserStorageErrorDetail,
} from './lib/safeLocalStorage'
import { ThemeProvider } from './hooks/useTheme'
import { AuthProvider } from './contexts/AuthContext'
import { ModalEscapeProvider } from './contexts/ModalEscapeContext'
import PrivateRoute from './components/PrivateRoute'
import { ROUTE_ROLES } from './constants/routeRoles'
import ErrorBoundary from './components/ErrorBoundary'
import PageLoader from './components/PageLoader'
import Layout from './components/Layout'
import { CRM_DEFAULT_HOME } from './constants/defaultHomeRoute'
import { installCrmIosOverscrollGuard } from './utils/lockIosEdgeOverscroll'

const Login = lazy(() => import('./pages/Login'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Zenith = lazy(() => import('./pages/Zenith'))
const CustomerMaster = lazy(() => import('./pages/CustomerMaster'))
const CustomerDetail = lazy(() => import('./pages/CustomerDetail'))
const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'))
const ProjectForm = lazy(() => import('./pages/ProjectForm'))
const Users = lazy(() => import('./pages/Users'))
const AuditSecurity = lazy(() => import('./pages/AuditSecurity'))
const TallyExport = lazy(() => import('./pages/TallyExport'))
const LostDeals = lazy(() => import('./pages/LostDeals'))
const About = lazy(() => import('./pages/About'))
const ChangePassword = lazy(() => import('./pages/ChangePassword'))
const CompanyDetails = lazy(() => import('./pages/CompanyDetails'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const SupportTicketsDashboard = lazy(() => import('./pages/SupportTicketsDashboard'))
const SolarHub = lazy(() => import('./pages/SolarHub'))
const SolarHubLayout = lazy(() => import('./components/solarHub/SolarHubLayout'))
const SolarHubMaintenance = lazy(() => import('./pages/SolarHubMaintenance'))
const SolarHubProvisioning = lazy(() => import('./pages/SolarHubProvisioning'))
const SolarHubHelp = lazy(() => import('./pages/SolarHubHelp'))
const SolarHubHelpArticleEdit = lazy(() => import('./pages/SolarHubHelpArticleEdit'))
const SolarHubHelpFaqEdit = lazy(() => import('./pages/SolarHubHelpFaqEdit'))
const SolarHubUserDetail = lazy(() => import('./pages/SolarHubUserDetail'))
const Help = lazy(() => import('./pages/Help'))
const Reports = lazy(() => import('./pages/Reports'))
const SalesReview = lazy(() => import('./pages/SalesReview'))
const DeliveryControl = lazy(() => import('./pages/DeliveryControl'))
const CollectionsCash = lazy(() => import('./pages/CollectionsCash'))
const FunnelVelocity = lazy(() => import('./pages/FunnelVelocity'))
const MarginMix = lazy(() => import('./pages/MarginMix'))
const ChartBuilder = lazy(() => import('./pages/ChartBuilder'))

function RedirectWithSearch({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={`${to}${search}`} replace />
}

function App() {
  useEffect(() => {
    const onStorageError = (e: Event) => {
      const ce = e as CustomEvent<BrowserStorageErrorDetail>
      const msg = ce.detail?.message
      if (msg) toast.error(msg, { duration: 8000 })
    }
    window.addEventListener(RAYENNA_BROWSER_STORAGE_ERROR_EVENT, onStorageError as EventListener)
    return () =>
      window.removeEventListener(RAYENNA_BROWSER_STORAGE_ERROR_EVENT, onStorageError as EventListener)
  }, [])

  // Kill iOS Safari / PWA rubber-band at top + bottom (Android does not need this).
  useEffect(() => installCrmIosOverscrollGuard(), [])

  useEffect(() => {
    const isEditable = (el: EventTarget | null): boolean => {
      if (!el || !(el instanceof HTMLElement)) return false
      const node = el as HTMLElement
      const tag = node.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea') return true
      if (node.isContentEditable) return true
      return false
    }

    const handleCopy = (e: ClipboardEvent) => {
      if (!isEditable(document.activeElement)) e.preventDefault()
    }
    const handleCut = (e: ClipboardEvent) => {
      if (!isEditable(document.activeElement)) e.preventDefault()
    }
    const handlePaste = (e: ClipboardEvent) => {
      if (!isEditable(document.activeElement)) e.preventDefault()
    }
    const handleContextMenu = (e: MouseEvent) => {
      if (!isEditable(e.target as HTMLElement)) e.preventDefault()
    }

    document.addEventListener('copy', handleCopy)
    document.addEventListener('cut', handleCut)
    document.addEventListener('paste', handlePaste)
    document.addEventListener('contextmenu', handleContextMenu)
    return () => {
      document.removeEventListener('copy', handleCopy)
      document.removeEventListener('cut', handleCut)
      document.removeEventListener('paste', handlePaste)
      document.removeEventListener('contextmenu', handleContextMenu)
    }
  }, [])

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
    <ThemeProvider>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ModalEscapeProvider>
      <AuthProvider>
        <Toaster
          position="top-right"
          containerStyle={{
            top: 'max(0.75rem, env(safe-area-inset-top))',
          }}
          toastOptions={{
            className: 'font-sans',
            style: {
              background: 'var(--bg-modal)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-dropdown)',
              maxWidth: 'min(24rem, calc(100vw - 2rem))',
            },
            success: {
              iconTheme: { primary: 'var(--text-inverse)', secondary: 'var(--accent-gold)' },
            },
            error: {
              iconTheme: { primary: '#fff0f1', secondary: 'var(--accent-red)' },
            },
          }}
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Routes>
          <Route
            path="/login"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageLoader />}><Login /></Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/reset-password"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageLoader />}><ResetPassword /></Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/"
            element={
              <PrivateRoute>
                <Layout />
              </PrivateRoute>
            }
          >
            <Route index element={<Navigate to={CRM_DEFAULT_HOME} replace />} />
            <Route
              path="dashboard"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><Dashboard /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="zenith"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><Zenith /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="customers/:id"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><CustomerDetail /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="customers"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><CustomerMaster /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="projects"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><Projects /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="projects/new"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><ProjectForm /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="projects/:id"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><ProjectDetail /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="projects/:id/edit"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><ProjectForm /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="users"
              element={
                <PrivateRoute roles={ROUTE_ROLES.users}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><Users /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="audit-security"
              element={
                <PrivateRoute roles={ROUTE_ROLES.auditSecurity}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><AuditSecurity /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="tally-export"
              element={
                <PrivateRoute roles={ROUTE_ROLES.tallyExport}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><TallyExport /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="lost-deals"
              element={
                <PrivateRoute roles={ROUTE_ROLES.lostDeals}>
                  <RedirectWithSearch to="/reports/lost-deals" />
                </PrivateRoute>
              }
            />
            <Route
              path="reports"
              element={
                <PrivateRoute roles={ROUTE_ROLES.reports}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><Reports /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="reports/lost-deals"
              element={
                <PrivateRoute roles={ROUTE_ROLES.lostDeals}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><LostDeals /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="reports/sales-review"
              element={
                <PrivateRoute roles={ROUTE_ROLES.salesReview}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><SalesReview /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="reports/delivery-control"
              element={
                <PrivateRoute roles={ROUTE_ROLES.deliveryControl}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><DeliveryControl /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="reports/collections-cash"
              element={
                <PrivateRoute roles={ROUTE_ROLES.collectionsCash}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><CollectionsCash /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="reports/funnel-velocity"
              element={
                <PrivateRoute roles={ROUTE_ROLES.funnelVelocity}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><FunnelVelocity /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="reports/margin-mix"
              element={
                <PrivateRoute roles={ROUTE_ROLES.marginMix}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><MarginMix /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="reports/chart-builder"
              element={
                <PrivateRoute roles={ROUTE_ROLES.chartBuilder}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><ChartBuilder /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="support-tickets"
              element={
                <PrivateRoute roles={ROUTE_ROLES.supportTickets}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><SupportTicketsDashboard /></Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="solar-hub"
              element={
                <PrivateRoute roles={ROUTE_ROLES.solarHub}>
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}>
                    <SolarHubLayout />
                  </Suspense>
                </ErrorBoundary>
                </PrivateRoute>
              }
            >
              <Route index element={<Navigate to="users" replace />} />
              <Route
                path="users"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SolarHub />
                  </Suspense>
                }
              />
              <Route
                path="users/:id"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SolarHubUserDetail />
                  </Suspense>
                }
              />
              <Route
                path="maintenance"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SolarHubMaintenance />
                  </Suspense>
                }
              />
              <Route
                path="provisioning"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SolarHubProvisioning />
                  </Suspense>
                }
              />
              <Route
                path="help"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SolarHubHelp />
                  </Suspense>
                }
              />
              <Route
                path="help/articles/:id"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SolarHubHelpArticleEdit />
                  </Suspense>
                }
              />
              <Route
                path="help/faqs/:id"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SolarHubHelpFaqEdit />
                  </Suspense>
                }
              />
            </Route>
            <Route
              path="settings/company"
              element={
                <PrivateRoute roles={ROUTE_ROLES.companyDetails}>
                  <ErrorBoundary>
                    <Suspense fallback={<PageLoader />}><CompanyDetails /></Suspense>
                  </ErrorBoundary>
                </PrivateRoute>
              }
            />
            <Route
              path="change-password"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><ChangePassword /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="help"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><Help /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="help/:section"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><Help /></Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="about"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<PageLoader />}><About /></Suspense>
                </ErrorBoundary>
              }
            />
          </Route>
        </Routes>
        </div>
      </AuthProvider>
      </ModalEscapeProvider>
    </BrowserRouter>
    </ThemeProvider>
    </div>
  )
}

export default App
