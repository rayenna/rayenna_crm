import { useCallback, useEffect, useRef, useState } from 'react'
import { useModalEscape } from '../../contexts/ModalEscapeContext'
import { motion, AnimatePresence } from 'framer-motion'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import axiosInstance, { getFriendlyApiErrorMessage } from '../../utils/axios'
import { safePutProject, safePostProjectRemark } from '../../utils/safeOfflineMutation'
import type { SyncActionType } from '../../utils/syncQueue'
import { Project, ProjectStatus, PaymentStatus, UserRole } from '../../types'
import { useAuth } from '../../contexts/AuthContext'
import HealthBadge from './HealthBadge'
import { projectDetailToHealthProject } from '../../utils/dealHealthScore'
import { ZENITH_FLOATING_DISMISS_EVENT } from '../../utils/zenithEvents'
import { zenithDrawerStagePillClass } from './zenithDealCardUi'
import ZenithDrawerRemarksPanel from './ZenithDrawerRemarksPanel'
import ZenithDrawerProjectTitle from './ZenithDrawerProjectTitle'
import { formatZenithSystemCapacityKw } from '../../utils/zenithSystemCapacityFormat'
import { useZenithDrawerToastStyle } from '../../utils/zenithDrawerToastStyle'
import {
  zenithDrawerMotion,
  ZENITH_DRAWER_CLOSE_BTN_CLASS,
  ZENITH_DRAWER_PANEL_CLASS,
} from './zenithDrawerMotion'
import ZenithDrawerPortal from './ZenithDrawerPortal'
import ZenithDrawerProgressive from './ZenithDrawerProgressive'
import { clearZenithDrawerBodyLock } from '../../utils/zenithDrawerLifecycle'
import { toast as showToast } from 'react-hot-toast'
import { ErrorModal } from '../common/ErrorModal'
import ReminderModal from './ReminderModal'
import {
  projectAllowsPaymentReminder,
  projectToReminderTemplate,
} from '../../utils/reminderTemplates'
import {
  buildStalePaymentDateConfirmMessage,
  isFuturePaymentCollectionDate,
  isPaymentCollectionDateOlderThanOneMonth,
  paymentCollectionDateInputMax,
  formatPaymentCollectionDateLabel,
} from '../../utils/paymentCollectionDate'
import { buildAskFinancePaymentBody as buildFinanceRadarPaymentBody } from '../../utils/askFinancePaymentBody'

const STATUS_LABELS: Record<ProjectStatus, string> = {
  [ProjectStatus.LEAD]: 'Lead',
  [ProjectStatus.SITE_SURVEY]: 'Site Survey',
  [ProjectStatus.PROPOSAL]: 'Proposal',
  [ProjectStatus.CONFIRMED]: 'Confirmed Order',
  [ProjectStatus.UNDER_INSTALLATION]: 'Under Installation',
  [ProjectStatus.SUBMITTED_FOR_SUBSIDY]: 'Submitted for Subsidy',
  [ProjectStatus.COMPLETED]: 'Completed',
  [ProjectStatus.COMPLETED_SUBSIDY_CREDITED]: 'Completed - Subsidy Credited',
  [ProjectStatus.LOST]: 'Cancelled / Lost',
}

function formatINR(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value)
}

function paymentStatusLabel(s: PaymentStatus | string | null | undefined): string {
  if (!s) return '—'
  if (s === PaymentStatus.PENDING) return 'Pending'
  if (s === PaymentStatus.PARTIAL) return 'Partial'
  if (s === PaymentStatus.FULLY_PAID) return 'Fully paid'
  return String(s)
}

function mergeFinanceRadarPaymentCache(project: Project, body: Record<string, unknown>): Partial<Project> {
  const cost = Number(project.projectCost ?? 0)
  const adv =
    body.advanceReceived !== undefined ? Number(body.advanceReceived) : Number(project.advanceReceived ?? 0)
  const q1 = body.payment1 !== undefined ? Number(body.payment1) : Number(project.payment1 ?? 0)
  const q2 = body.payment2 !== undefined ? Number(body.payment2) : Number(project.payment2 ?? 0)
  const q3 = body.payment3 !== undefined ? Number(body.payment3) : Number(project.payment3 ?? 0)
  const last =
    body.lastPayment !== undefined ? Number(body.lastPayment) : Number(project.lastPayment ?? 0)
  const total = adv + q1 + q2 + q3 + last
  const balanceAmount = Math.max(0, cost - total)
  let paymentStatus: PaymentStatus = PaymentStatus.PENDING
  if (total >= cost) paymentStatus = PaymentStatus.FULLY_PAID
  else if (total > 0) paymentStatus = PaymentStatus.PARTIAL

  const patch: Partial<Project> = {
    ...body,
    totalAmountReceived: total,
    balanceAmount,
    paymentStatus,
  } as Partial<Project>
  return patch
}

type ToastState = { text: string; shownAt: number } | null
type QueuedToastState = { text: string; shownAt: number } | null

const QK = 'finance-quick-drawer-project' as const

export default function FinanceQuickDrawer({
  isOpen,
  projectId,
  readOnly,
  onClose,
}: {
  isOpen: boolean
  projectId: string | null
  /** Management: view payment summary only; no remarks or payment updates from Zenith. */
  readOnly: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<ToastState>(null)
  const [queuedToast, setQueuedToast] = useState<QueuedToastState>(null)
  const drawerToastStyle = useZenithDrawerToastStyle()
  const drawerToastStackedStyle = useZenithDrawerToastStyle({ stacked: true })
  const [error, setError] = useState<string | null>(null)

  const [noteText, setNoteText] = useState('')
  const [paymentAmountInput, setPaymentAmountInput] = useState('')
  const [paymentDateInput, setPaymentDateInput] = useState('')
  const [stalePaymentDateConfirm, setStalePaymentDateConfirm] = useState<string | null>(null)
  const [showPaymentReminder, setShowPaymentReminder] = useState(false)
  const [narrowViewport, setNarrowViewport] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const openedAtRef = useRef(0)

  const canEdit =
    !readOnly && (user?.role === UserRole.FINANCE || user?.role === UserRole.ADMIN)

  const { data: project, isLoading } = useQuery({
    queryKey: [QK, projectId],
    queryFn: async () => {
      if (!projectId) throw new Error('Missing project id')
      const res = await axiosInstance.get(`/api/projects/${projectId}`)
      return res.data as Project
    },
    enabled: isOpen && !!projectId,
    retry: 1,
  })

  useEffect(() => {
    if (!isOpen) return
    setError(null)
    setSaving(false)
    setToast(null)
    setNoteText('')
    setPaymentAmountInput('')
    setPaymentDateInput('')
    setShowPaymentReminder(false)
  }, [isOpen, projectId])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 1023px)')
    const sync = () => setNarrowViewport(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    if (!isOpen) {
      clearZenithDrawerBodyLock()
      return
    }
    openedAtRef.current = Date.now()
    document.body.classList.add('zenith-drawer-open')
    window.dispatchEvent(new CustomEvent(ZENITH_FLOATING_DISMISS_EVENT))
    const focusFrame = window.requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true })
    })
    return () => {
      window.cancelAnimationFrame(focusFrame)
      clearZenithDrawerBodyLock()
    }
  }, [isOpen])

  const wasOpenRef = useRef(false)
  useEffect(() => {
    wasOpenRef.current = isOpen
  }, [isOpen])

  const closeAndClear = useCallback(() => {
    onClose()
    setNoteText('')
    setPaymentAmountInput('')
    setPaymentDateInput('')
  }, [onClose])

  useModalEscape(isOpen, closeAndClear)

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 3000)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    if (!queuedToast) return
    const t = window.setTimeout(() => setQueuedToast(null), 3000)
    return () => window.clearTimeout(t)
  }, [queuedToast])

  const stageLabel = project ? (STATUS_LABELS[project.projectStatus] || String(project.projectStatus)) : ''
  const projectTitle =
    project?.customer?.firstName?.trim() ||
    project?.customer?.customerName?.trim() ||
    (isLoading ? 'Loading…' : '—')

  const enteredPayment = parseFloat(String(paymentAmountInput).replace(/,/g, ''))
  const hasPaymentAmount = Number.isFinite(enteredPayment) && enteredPayment > 0
  const paymentDateMissing = hasPaymentAmount && !paymentDateInput.trim()
  const paymentDateMax = paymentCollectionDateInputMax()

  const patchProjectCache = useCallback(
    (id: string, patch: Partial<Project>) => {
      queryClient.setQueryData([QK, id], (prev: Project | undefined) =>
        prev ? { ...prev, ...patch } : prev,
      )
    },
    [queryClient],
  )

  const invalidateAfterSave = async (id: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['zenith'] }),
      queryClient.invalidateQueries({ queryKey: ['zenith-focus'] }),
      queryClient.invalidateQueries({ queryKey: ['projects'] }),
      queryClient.invalidateQueries({ queryKey: ['project', id] }),
      queryClient.invalidateQueries({ queryKey: ['remarks', id] }),
      queryClient.invalidateQueries({ queryKey: [QK, id] }),
    ])
  }

  const putProjectWithOfflineQueue = async (
    id: string,
    body: Record<string, unknown>,
    actionType: SyncActionType,
  ): Promise<'queued' | 'ok'> => {
    const result = await safePutProject(id, body, actionType)
    if (result.queued) return 'queued'
    await invalidateAfterSave(id)
    return 'ok'
  }

  const runToast = (text: string) => setToast({ text, shownAt: Date.now() })
  const runQueuedToast = (text = '✓ Saved — will sync when back online') =>
    setQueuedToast({ text, shownAt: Date.now() })

  const saveRecordedPayment = useCallback(async () => {
    if (!project || !hasPaymentAmount || !paymentDateInput.trim()) return
    if (isFuturePaymentCollectionDate(paymentDateInput)) {
      showToast.error('Payment date cannot be in the future.')
      return
    }
    const add = enteredPayment
    const iso = new Date(paymentDateInput).toISOString()
    const body = buildFinanceRadarPaymentBody(project, add, iso)
    setSaving(true)
    setError(null)
    try {
      const r = await putProjectWithOfflineQueue(project.id, body, 'UPDATE_PAYMENT')
      if (r === 'queued') {
        patchProjectCache(project.id, {
          ...mergeFinanceRadarPaymentCache(project, body),
        })
        runQueuedToast()
      } else {
        runToast('✓ Payment updated')
      }
      setPaymentAmountInput('')
      setPaymentDateInput('')
    } catch (e: unknown) {
      setError(getFriendlyApiErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }, [
    enteredPayment,
    hasPaymentAmount,
    patchProjectCache,
    paymentDateInput,
    project,
  ])

  const requestSaveRecordedPayment = useCallback(() => {
    if (!project || !hasPaymentAmount || !paymentDateInput.trim()) return
    if (isFuturePaymentCollectionDate(paymentDateInput)) {
      showToast.error('Payment date cannot be in the future.')
      return
    }
    if (isPaymentCollectionDateOlderThanOneMonth(paymentDateInput)) {
      setStalePaymentDateConfirm(
        buildStalePaymentDateConfirmMessage([
          `Payment date: ${formatPaymentCollectionDateLabel(paymentDateInput)}`,
        ]),
      )
      return
    }
    void saveRecordedPayment()
  }, [hasPaymentAmount, paymentDateInput, project, saveRecordedPayment])

  return (
    <ZenithDrawerPortal>
      <AnimatePresence onExitComplete={clearZenithDrawerBodyLock}>
        {isOpen ? (
          <>
      <motion.div
        key="zenith-fin-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: narrowViewport ? 0.18 : 0.25, ease: 'easeOut' }}
        className="fixed inset-0 z-[6000] zenith-quick-drawer-backdrop backdrop-blur-none lg:backdrop-blur-sm"
        onClick={() => {
          if (Date.now() - openedAtRef.current < 400) return
          onClose()
        }}
      />

      <motion.div
        ref={panelRef}
        key="zenith-fin-panel"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={zenithDrawerMotion(true).transition}
        className={ZENITH_DRAWER_PANEL_CLASS}
        style={{
          fontFamily: 'DM Sans, sans-serif',
          paddingBottom: 'max(56px, env(safe-area-inset-bottom, 0px))',
          paddingRight: 'env(safe-area-inset-right, 0px)',
          ...(narrowViewport ? { willChange: 'transform' as const } : {}),
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Payment quick view"
        tabIndex={-1}
      >
        <div className="zenith-quick-drawer-header min-h-16 px-5 py-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 pr-1">
              <ZenithDrawerProjectTitle
                title={projectTitle}
                salespersonName={project?.salesperson?.name}
              />
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className={zenithDrawerStagePillClass(stageLabel)}>
                  {stageLabel || '—'}
                </span>
                {project ? (
                  <HealthBadge project={projectDetailToHealthProject(project)} tooltipZIndex={12000} />
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className={ZENITH_DRAWER_CLOSE_BTN_CLASS}
              aria-label="Close"
            >
              ×
            </button>
          </div>
        </div>

        <div
          className="flex-1 flex flex-col min-h-0 overflow-hidden p-5"
          style={{ scrollbarWidth: 'thin' }}
        >
          <AnimatePresence mode="wait">
            {projectId ? (
              <motion.div
                key={`finance-drawer-${projectId}`}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.2 }}
                className="flex-1 overflow-y-auto -mx-1 px-1 min-h-0"
              >
                {error ? (
                  <div className="mb-4 rounded-xl border border-[color:var(--accent-red-border)] bg-[color:var(--accent-red-muted)] px-4 py-3 text-sm text-[color:var(--text-primary)]">
                    {error}
                  </div>
                ) : null}

                {readOnly ? (
                  <div className="mb-4 rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-input)] px-3 py-2.5 text-[12px] text-[color:var(--text-muted)]">
                    Read-only for your role — use{' '}
                    <span className="text-[color:var(--text-secondary)]">Open full project</span> to work
                    the record on the project page.
                  </div>
                ) : null}

                <ZenithDrawerProgressive
                  sections={[
                    {
                      id: 'summary',
                      title: 'Summary',
                      defaultOpen: !canEdit,
                      children: (
                        <>
                          <div className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-input)] px-3 py-3 space-y-2.5">
                            <div className="flex justify-between gap-3 text-[13px]">
                              <span className="text-[color:var(--text-muted)]">Payment status</span>
                              <span className="text-[color:var(--text-primary)] font-medium text-right">
                                {paymentStatusLabel(project?.paymentStatus)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-3 text-[13px]">
                              <span className="text-[color:var(--text-muted)]">Project value</span>
                              <span className="text-[color:var(--text-primary)] font-medium tabular-nums text-right">
                                {formatINR(project?.projectCost ?? null)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-3 text-[13px]">
                              <span className="text-[color:var(--text-muted)]">System capacity</span>
                              <span className="text-[color:var(--text-primary)] font-medium tabular-nums text-right">
                                {formatZenithSystemCapacityKw(project?.systemCapacity, 'notSet')}
                              </span>
                            </div>
                            <div className="flex justify-between gap-3 text-[13px]">
                              <span className="text-[color:var(--text-muted)]">Total amount received</span>
                              <span className="text-[color:var(--text-primary)] font-medium tabular-nums text-right">
                                {formatINR(project?.totalAmountReceived ?? null)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-3 text-[13px]">
                              <span className="text-[color:var(--text-muted)]">Balance pending</span>
                              <span className="text-[color:var(--accent-gold)] font-semibold tabular-nums text-right">
                                {formatINR(project?.balanceAmount ?? null)}
                              </span>
                            </div>
                          </div>
                          {project && projectAllowsPaymentReminder(project) ? (
                            <div className="mt-3">
                              <button
                                type="button"
                                onClick={() => setShowPaymentReminder(true)}
                                className="inline-flex min-h-[40px] w-full touch-manipulation items-center justify-center gap-2 rounded-xl border border-[color:var(--accent-teal-border)] bg-[color:var(--accent-teal-muted)] px-3 py-2 text-sm font-semibold text-[color:var(--accent-teal)] transition-colors hover:opacity-95"
                              >
                                Draft payment reminder
                              </button>
                              <p className="mt-1.5 text-[12px] text-[color:var(--text-muted)]">
                                Editable WhatsApp/email draft. Rayenna does not send it for you.
                              </p>
                            </div>
                          ) : null}
                        </>
                      ),
                    },
                    {
                      id: 'act',
                      title: 'Act',
                      defaultOpen: Boolean(canEdit && project && project.projectStatus !== ProjectStatus.LOST),
                      children:
                        canEdit && project && project.projectStatus !== ProjectStatus.LOST ? (
                          <>
                            <div className="mb-4">
                              <div className="zenith-drawer-section-label">Record payment</div>
                              <label className="block text-[12px] text-[color:var(--text-secondary)] mb-1">
                                Payment amount (₹)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={paymentAmountInput}
                                onChange={(e) => setPaymentAmountInput(e.target.value)}
                                placeholder="Amount received"
                                className="w-full rounded-xl bg-[color:var(--bg-input)] border border-[color:var(--border-input)] px-3 py-3 text-[15px] text-[color:var(--text-primary)] placeholder:text-[color:var(--text-placeholder)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent-teal-muted)] focus:border-[color:var(--accent-teal)]"
                              />
                              <label className="block text-[12px] text-[color:var(--text-secondary)] mt-3 mb-1">
                                Payment date
                              </label>
                              <input
                                type="date"
                                max={paymentDateMax}
                                value={paymentDateInput}
                                onChange={(e) => setPaymentDateInput(e.target.value)}
                                className="zenith-quick-drawer-date w-full rounded-xl bg-[color:var(--bg-input)] border border-[color:var(--border-input)] px-3 py-3 text-[14px] text-[color:var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent-teal-muted)] focus:border-[color:var(--accent-teal)]"
                              />
                              {paymentDateMissing ? (
                                <p className="mt-1.5 text-[12px] text-[color:var(--accent-red)]">
                                  Payment date is required when amount is entered.
                                </p>
                              ) : null}
                              <button
                                type="button"
                                disabled={
                                  saving ||
                                  !project ||
                                  !hasPaymentAmount ||
                                  paymentDateMissing ||
                                  !paymentDateInput.trim()
                                }
                                onClick={requestSaveRecordedPayment}
                                className="mt-3 w-full rounded-xl bg-[color:var(--accent-teal)] text-[color:var(--text-inverse)] text-[14px] font-semibold py-3 transition-all disabled:opacity-60 hover:brightness-110"
                              >
                                {saving ? 'Saving…' : 'Update payment'}
                              </button>
                              <p className="mt-2 text-[12px] text-[color:var(--text-muted)] leading-snug">
                                Pending → Advance Received. Partial → Payment 1, then 2, then 3. Totals follow the
                                project form rules.
                              </p>
                            </div>
                            <div>
                              <div className="zenith-drawer-section-label">Log activity</div>
                              <textarea
                                id="finance-drawer-remark-textarea"
                                value={noteText}
                                onChange={(e) => setNoteText(e.target.value.slice(0, 500))}
                                rows={3}
                                placeholder="Payment follow-up, receipt reference, customer commitment…"
                                className="w-full rounded-xl bg-[color:var(--bg-input)] border border-[color:var(--border-input)] px-3 py-3 text-[14px] text-[color:var(--text-primary)] placeholder:text-[color:var(--text-placeholder)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent-teal-muted)] focus:border-[color:var(--accent-teal)]"
                                style={{ resize: 'vertical', minHeight: 80 }}
                              />
                              <div className="mt-1 text-right text-[12px] text-[color:var(--text-muted)]">
                                {noteText.length}/500 characters
                              </div>
                              <button
                                type="button"
                                disabled={saving || !noteText.trim()}
                                onClick={async () => {
                                  if (!project) return
                                  const text = noteText.trim()
                                  if (!text) return
                                  setSaving(true)
                                  setError(null)
                                  try {
                                    const r = await safePostProjectRemark(project.id, text)
                                    setNoteText('')
                                    if (r.queued) {
                                      runQueuedToast()
                                    } else {
                                      await invalidateAfterSave(project.id)
                                      runToast('✓ Activity logged')
                                    }
                                  } catch (e: unknown) {
                                    setError(getFriendlyApiErrorMessage(e))
                                  } finally {
                                    setSaving(false)
                                  }
                                }}
                                className="mt-2 w-full rounded-xl border border-[color:var(--border-strong)] bg-transparent px-4 py-2.5 text-[14px] text-[color:var(--text-primary)] hover:border-[color:var(--accent-teal-border)] hover:text-[color:var(--accent-teal)] hover:bg-[color:var(--accent-teal-muted)] transition-colors disabled:opacity-60"
                              >
                                {saving ? 'Saving…' : 'Log activity'}
                              </button>
                            </div>
                          </>
                        ) : (
                          <p className="text-[13px] text-[color:var(--text-muted)]">
                            No payment actions available for this project.
                          </p>
                        ),
                    },
                    {
                      id: 'history',
                      title: 'History',
                      defaultOpen: false,
                      children: projectId ? (
                        <ZenithDrawerRemarksPanel projectId={projectId} enabled={isOpen && !!projectId} />
                      ) : (
                        <p className="text-[13px] text-[color:var(--text-muted)]">No history yet.</p>
                      ),
                    },
                  ]}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <div
          className="zenith-quick-drawer-footer h-14 px-5 flex items-center justify-between"
          style={{ height: 'auto', minHeight: 56 }}
        >
          <button
            type="button"
            className="text-[13px] font-semibold text-[color:var(--text-secondary)] hover:text-[color:var(--accent-teal)] transition-colors disabled:opacity-40"
            disabled={!projectId}
            onClick={() => {
              if (projectId) navigate(`/projects/${projectId}`)
              onClose()
            }}
          >
            Open full project →
          </button>
          <button
            type="button"
            className="rounded-xl border border-[color:var(--border-strong)] bg-transparent px-4 py-1.5 text-[13px] text-[color:var(--text-primary)] hover:border-[color:var(--accent-teal-border)] hover:text-[color:var(--accent-teal)] hover:bg-[color:var(--accent-teal-muted)] transition-colors"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </motion.div>
          </>
        ) : null}
      </AnimatePresence>

      {toast ? (
        <div
          style={{
            ...drawerToastStyle,
            background: 'var(--accent-teal-muted)',
            border: '1px solid var(--accent-teal-border)',
            borderRadius: 10,
            padding: '10px 20px',
            color: 'var(--accent-teal)',
            fontFamily: 'DM Sans, sans-serif',
            fontSize: 14,
          }}
          role="status"
          aria-live="polite"
        >
          {toast.text}
        </div>
      ) : null}

      {queuedToast ? (
        <div
          style={{
            ...drawerToastStackedStyle,
            background: 'var(--accent-gold-muted)',
            border: '1px solid var(--accent-gold-border)',
            borderRadius: 10,
            padding: '10px 20px',
            color: 'var(--accent-gold)',
            fontFamily: 'DM Sans, sans-serif',
            fontSize: 14,
          }}
          role="status"
          aria-live="polite"
        >
          {queuedToast.text}
        </div>
      ) : null}

      <ErrorModal
        open={!!stalePaymentDateConfirm}
        onClose={() => setStalePaymentDateConfirm(null)}
        type="warning"
        surface="zenith"
        message={stalePaymentDateConfirm ?? ''}
        actions={[
          {
            label: 'Go back',
            variant: 'ghost',
            onClick: () => setStalePaymentDateConfirm(null),
          },
          {
            label: 'Yes, save date',
            variant: 'primary',
            onClick: () => {
              setStalePaymentDateConfirm(null)
              void saveRecordedPayment()
            },
          },
        ]}
      />

      {showPaymentReminder && project ? (
        <ReminderModal
          project={projectToReminderTemplate(project)}
          onClose={() => {
            setShowPaymentReminder(false)
            void queryClient.invalidateQueries({ queryKey: ['remarks', project.id] })
            void queryClient.invalidateQueries({ queryKey: [QK, project.id] })
          }}
        />
      ) : null}
    </ZenithDrawerPortal>
  )
}
