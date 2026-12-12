import { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { pageBanner, pageShell } from '../components/ui/chrome';
import {
  getActiveCustomer,
  getCustomer,
  upsertCustomer,
  saveAllArtifacts,
  clearProposalArtifact,
  getWipKeysForCurrentUser,
} from '../lib/customerStore';
import { fetchProjectWithArtifacts } from '../lib/api/projectDetail';
import {
  hydrateArtifactsForPreflight,
  hydrateProposalIfNeeded,
} from '../lib/hydrateWorkArtifacts';
import type {
  CostingArtifact,
  BomArtifact,
  RoiArtifact,
  ProposalArtifact,
  ProposalCustomSectionBeforeBoq,
} from '../lib/customerStore';
import {
  getCurrentUserRole,
  createProposalShare,
  fetchManualRoofLayout,
  type AiRoofLayoutResponse,
} from '../lib/apiClient';
import { saveProjectArtifacts, PIPELINE_MARK_SYNCED } from '../lib/projectSavePipeline';
import { AlertCard } from '../components/AlertCard';
import { normalizeCustomSectionsBeforeBoq, stripPeManagedSectionsFromDocHtml } from '../lib/proposalCustomSections';
import {
  CustomSectionsBeforeBoq,
  type CustomSectionsBeforeBoqHandle,
} from '../components/CustomSectionsBeforeBoq';
import { restoreProposalDocumentFields } from '../lib/proposalDocumentPersist';
import { exportToPdf } from '../proposal/exportPdf';
import { exportToPpt } from '../proposal/exportPpt';
import { ProposalToolbar, type ProposalExportKind } from '../proposal/ProposalToolbar';
import {
  writeStoredProposalSkin,
  attachSkinToProposalView,
  resolveProposalSkin,
  type ProposalSkin,
  PRO_NAVY,
} from '../proposal/proposalSkin';
import {
  attachCompanyContextToProposalView,
  getCompanyContextSync,
  hydrateCompanyContextFromSnapshot,
  loadCompanyContext,
} from '../lib/companyContext';
import {
  ProfessionalCoverBlock,
  ProfessionalAboutBlock,
  ProfessionalProcessBlock,
  ProfessionalExecutiveSummaryBlock,
  ProfessionalWhatWeOfferBlock,
  ProfessionalFinancialBlock,
  ProfessionalClosingBlock,
} from '../proposal/professional';
import { ActiveCustomerBanner } from '../components/ActiveCustomerBanner';
import {
  extractMergedProposalTextOverrides,
  snapshotProposalEditableDom,
} from '../proposal/proposalEditableHtml';
import {
  buildProposal,
  collectProposalAssembly,
  rehydrateProposalData,
  cloneProposalForStorage,
  parseStoredProposalView,
  readWipStorage,
  withProposalSystemSizeKw,
  rewriteCapacityInOverrides,
} from '../proposal/proposalAssembly';
import { execSummary, SUBSIDY_DISCLAIMER_TEXT, TERMS_AND_CONDITIONS, SERVICE_DETAILS, KEY_POINTS, PROPOSAL_EXCLUSIONS } from '../proposal/proposalCopy';
import type { CustomerDetails, ProposalData, ROIResult } from '../proposal/types';
import { rewriteSystemTypeInOverrides } from '../proposal/systemTypeLabel';
import {
  defaultIncludedOptionalSections,
  isOptionalSectionIncluded,
  normalizeIncludedOptionalSections,
  type OptionalProposalSectionId,
} from '../proposal/optionalSections';
import {
  defaultSectionOrder,
  moveSection,
  normalizeSectionOrder,
  REORDERABLE_SECTIONS,
  type ReorderableSectionId,
  type SectionOrder,
} from '../proposal/sectionOrder';
import { sectionBreaksBeforePage } from '../proposal/pdfPageBreaks';
import {
  ProposalTextOverridesContext,
  ProposalEditingContext,
  Divider,
  ProposalCoverBlock,
  ExecutiveSummaryBlock,
  AboutRayennaBlock,
  WhatWeOfferBlock,
  FinancialBenefitsBlock,
  EnvironmentalImpactBlock,
  RoofLayoutBlock,
  OurProcessBlock,
  ScopeOfWorkBlock,
  TechnicalDetailsBlock,
  BOMGroupedTable,
  CommercialsBlock,
  PaymentMilestonesBlock,
  ResponsibilityMatrixBlock,
  OfferValidityBlock,
  WarrantyTableBlock,
  DeliveryTermsBlock,
  ListBlock,
  AccountDetailsBlock,
  SectionBlock,
  ClosingNoteBlock,
  CustomerForm,
  exportToDocx,
} from '../proposal/ProposalDocumentBlocks';
import { ProposalShareModal } from '../proposal/ProposalShareModal';
import {
  PreFlightModal,
  type PreflightActionLabel,
} from '../components/preflight/PreFlightModal';
import { buildPreflightContext } from '../lib/preflight/buildPreflightContext';
import { runProposalPreflight } from '../lib/preflight/runProposalPreflight';
import { applyPreflightFixes } from '../lib/preflight/applyPreflightFixes';
import type { PreflightAutoFixId, PreflightFinding, SystemSizeSource } from '../lib/preflight/types';
import {
  deriveSystemSizeKw,
  sheetGrandTotal,
  sheetTotalGst,
  type Category,
  type LineItem,
} from '../lib/costingConstants';
import {
  fetchRoofLayoutForCrmProject,
  probeRoofLayoutAvailability,
  roofLayoutAvailabilityMessage,
  type RoofLayoutAvailability,
} from '../proposal/roofLayoutForProposal';

type PreflightPendingAction =
  | {
      kind: 'generate';
      customer: CustomerDetails;
      options: { includeRoofLayout: boolean; systemSizeKwOverride?: number | null };
    }
  | { kind: 'share'; systemSizeKwOverride?: number | null }
  | {
      kind: 'export';
      exportKind: ProposalExportKind;
      systemSizeKwOverride?: number | null;
    };

function preflightLabelFor(pending: PreflightPendingAction): PreflightActionLabel {
  if (pending.kind === 'generate') return 'Generate';
  if (pending.kind === 'share') return 'Share';
  if (pending.exportKind === 'pdf') return 'PDF';
  if (pending.exportKind === 'docx') return 'DOCX';
  return 'PPT';
}

function withPreflightSizeOverride(
  pending: PreflightPendingAction,
  override: number | null | undefined,
): PreflightPendingAction {
  if (pending.kind === 'generate') {
    return {
      ...pending,
      options: { ...pending.options, systemSizeKwOverride: override ?? undefined },
    };
  }
  return { ...pending, systemSizeKwOverride: override ?? undefined };
}
/** Snapshot when user clicks Regenerate — proposal artifact is cleared but UI content is kept. */
type RegeneratePreserve = {
  customSections: ProposalCustomSectionBeforeBoq[];
  bomComments: Record<string, string>;
  editedHtml?: string;
  textOverrides?: Record<string, string | undefined>;
  includedOptionalSections?: Record<string, boolean>;
  sectionOrder?: string[];
};

export default function ProposalPreview() {
  const navigate = useNavigate();
  const [proposal, setProposal]               = useState<ProposalData | null>(null);
  /** Live CRM system type for the envelope heading. Undefined until the open project is known. */
  const [crmSystemType, setCrmSystemType]     = useState<string | null | undefined>(
    () => getActiveCustomer()?.master.systemType,
  );
  const [exporting, setExporting]             = useState<ProposalExportKind | null>(null);
  const [savedToCustomer, setSavedToCustomer] = useState<string | null>(null);
  const [bomComments, setBomComments]         = useState<Record<string, string>>({});
  const [bomCollapsed, setBomCollapsed]       = useState<Record<string, boolean>>({});
  const [bomAllCollapsed, setBomAllCollapsed] = useState(true);
  const [isEditing, setIsEditing]             = useState(false);
  const [docRevision, setDocRevision]         = useState(0);
  const editSnapshotRef = useRef<{
    bomComments: Record<string, string>;
    customSections: ProposalCustomSectionBeforeBoq[];
    textOverrides: Record<string, string | undefined>;
    includedOptionalSections: Record<OptionalProposalSectionId, boolean>;
    sectionOrder: SectionOrder;
  } | null>(null);
  const [saveStatus, setSaveStatus]           = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [syncError, setSyncError]             = useState<string | null>(null);
  const [includeRoofLayout, setIncludeRoofLayout] = useState(false);
  const [roofLayout, setRoofLayout]               = useState<AiRoofLayoutResponse | null>(null);
  const [roofLayoutLoading, setRoofLayoutLoading] = useState(false);
  const [roofLayoutError, setRoofLayoutError]     = useState<string | null>(null);
  const [includedOptionalSections, setIncludedOptionalSections] = useState(
    () => defaultIncludedOptionalSections(),
  );
  const [sectionOrder, setSectionOrder] = useState<SectionOrder>(() => defaultSectionOrder());
  const printRef                              = useRef<HTMLDivElement>(null);
  // Ref to the contentEditable document body div so we can read its innerHTML on save
  /** Split so nested rich editors (custom sections) are not inside a parent contentEditable — paste/images break otherwise. */
  const docBodyTopRef                         = useRef<HTMLDivElement>(null);
  const docBodyBottomRef                      = useRef<HTMLDivElement>(null);
  /** Incremental capture while editing — survives contentEditable DOM resets on re-render. */
  const liveOverridesRef = useRef<Record<string, string | undefined>>({});
  /** Bumped on successful Save so in-flight hydrates cannot clobber fresher edits. */
  const proposalSaveEpochRef = useRef(0);
  const isEditingRef = useRef(false);

  const [shareModalOpen, setShareModalOpen]         = useState(false);
  const [shareLink, setShareLink]                   = useState<string | null>(null);
  const [shareCreating, setShareCreating]           = useState(false);
  const [shareError, setShareError]                = useState<string | null>(null);
  const [shareUsePassword, setShareUsePassword]     = useState(false);
  const [sharePassword, setSharePassword]          = useState('');
  const [shareUseCustomValidity, setShareUseCustomValidity] = useState(false);
  const [shareExpiryDate, setShareExpiryDate]      = useState('');
  const [shareLinkCopied, setShareLinkCopied]      = useState(false);
  /** Classic is the default view; Professional only after explicit toggle (or saved on project). */
  const [proposalSkin, setProposalSkin] = useState<ProposalSkin>('classic');

  const handleProposalSkinChange = useCallback((skin: ProposalSkin) => {
    setProposalSkin(skin);
    writeStoredProposalSkin(skin);
    shareHtmlCacheRef.current = null;
  }, []);
  const [displayTextOverrides, setDisplayTextOverrides] = useState<Record<string, string | undefined>>({});
  const [customSectionsBeforeBoq, setCustomSectionsBeforeBoq] = useState<ProposalCustomSectionBeforeBoq[]>([]);
  const customSectionsRef = useRef<CustomSectionsBeforeBoqHandle>(null);
  const regeneratePreserveRef = useRef<RegeneratePreserve | null>(null);
  const [roofLayoutToggleBusy, setRoofLayoutToggleBusy] = useState(false);
  const [roofLayoutAvailability, setRoofLayoutAvailability] =
    useState<RoofLayoutAvailability>('idle');

  const [preflightOpen, setPreflightOpen] = useState(false);
  const [preflightFindings, setPreflightFindings] = useState<PreflightFinding[]>([]);
  const [preflightSelectedIds, setPreflightSelectedIds] = useState<Set<string>>(new Set());
  const [preflightActionLabel, setPreflightActionLabel] = useState<PreflightActionLabel>('Generate');
  const [preflightApplying, setPreflightApplying] = useState(false);
  const [preflightSystemSizeSource, setPreflightSystemSizeSource] =
    useState<SystemSizeSource>('crm');
  const preflightPendingRef = useRef<PreflightPendingAction | null>(null);
  /** Capacity chosen in pre-flight for this generate/share run. */
  const preflightSizeOverrideRef = useRef<number | null>(null);
  const shareHtmlCacheRef = useRef<{ at: number; html: string } | null>(null);

  const role = getCurrentUserRole();
  const canWrite = role != null && ['ADMIN', 'SALES'].includes(String(role).toUpperCase());

  useEffect(() => {
    if (!canWrite && isEditing) setIsEditing(false);
  }, [canWrite, isEditing]);

  // Reset BOM collapse state whenever a new BOM is loaded
  useEffect(() => {
    setBomCollapsed({});
    setBomAllCollapsed(true);
  }, [proposal?.bom]);

  // Track the active customer ID so CustomerForm remounts when the customer changes.
  // This guarantees the form fields always reflect the correct customer.
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(
    () => getActiveCustomer()?.id ?? null,
  );

  // Poll for active customer changes (covers navigating away and back, or switching
  // customer in another tab). Runs every time the page gains focus.
  useEffect(() => {
    const sync = () => {
      const id = getActiveCustomer()?.id ?? null;
      setActiveCustomerId(id);
      // We intentionally do NOT clear an already-rendered proposal on focus.
      // This keeps the proposal open even when the user switches browser tabs.
    };
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
  }, []);

  // Restore generated proposal + BOQ notes + saved text overrides when opening this page or switching customers.
  // Company Details master — used by closing note, account block, letterheads, exports.
  useEffect(() => {
    void loadCompanyContext();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const epochAtStart = proposalSaveEpochRef.current;
    const clearProposalUi = () => {
      setProposal(null);
      setDisplayTextOverrides({});
      setBomComments({});
      setCustomSectionsBeforeBoq([]);
      setIncludedOptionalSections(defaultIncludedOptionalSections());
      setSectionOrder(defaultSectionOrder());
      setProposalSkin('classic');
      writeStoredProposalSkin('classic');
    };

    void (async () => {
      let ac = getActiveCustomer();
      if (!ac) {
        if (!cancelled) clearProposalUi();
        return;
      }
      if (ac.master.crmProjectId) {
        // Always refresh full proposal from server — Dashboard light GET must not win.
        // Abort persist if Save completed (or Edit started) while GET was in flight —
        // otherwise hydrate can write a stale server blob over the just-saved document.
        ac = await hydrateProposalIfNeeded(ac, {
          force: true,
          skipPersistIf: () =>
            proposalSaveEpochRef.current !== epochAtStart || isEditingRef.current,
        });
      }
      if (cancelled) return;
      // Save completed while hydrate was in flight — trust local store, do not paint stale GET.
      if (proposalSaveEpochRef.current !== epochAtStart || isEditingRef.current) {
        ac = getActiveCustomer() ?? ac;
      }
      const saved = ac.proposal;
      if (!saved?.refNumber?.trim() || !saved.generatedAt?.trim()) {
        clearProposalUi();
        return;
      }

      const latest = getActiveCustomer() ?? ac;
      const fromView = parseStoredProposalView(saved.proposalView);
      if (saved.proposalView && typeof saved.proposalView === 'object') {
        const snap = (saved.proposalView as Record<string, unknown>).companyContext;
        if (snap) {
          hydrateCompanyContextFromSnapshot(snap);
          // Older snapshots only had a masked number — proposals need the full
          // account for payment; refresh from Company Details when missing.
          if (!getCompanyContextSync().bankAccountNumber) {
            void loadCompanyContext(true);
          }
        }
      }
      if (fromView) {
        setProposal({
          ...fromView,
          systemType: latest.master.systemType ?? fromView.systemType ?? null,
        });
      } else {
        const asm = collectProposalAssembly(latest);
        if (!asm) {
          clearProposalUi();
          return;
        }
        setProposal(
          rehydrateProposalData(
            { refNumber: saved.refNumber, generatedAt: saved.generatedAt },
            asm.customer,
            asm.sheet,
            asm.bom,
            asm.roi,
            asm.roiAutofill,
            asm.meta,
          ),
        );
      }

      if (isEditingRef.current) return;
      // Full document restore: body HTML → overrides, plus BOM notes + custom sections.
      // Rewrite plant phrases so a previously saved “On-Grid” scope-intro follows live CRM type.
      const doc = restoreProposalDocumentFields(saved);
      const liveType = latest.master.systemType ?? fromView?.systemType ?? null;
      const textOverrides = rewriteSystemTypeInOverrides(doc.textOverrides, liveType);
      setBomComments(doc.bomComments);
      setDisplayTextOverrides(textOverrides);
      liveOverridesRef.current = { ...textOverrides };
      setCustomSectionsBeforeBoq(doc.customSectionsBeforeBoq);
      setIsEditing(false);
      setIncludeRoofLayout(!!saved.includeRoofLayout);
      setIncludedOptionalSections(
        normalizeIncludedOptionalSections(saved.includedOptionalSections),
      );
      setSectionOrder(normalizeSectionOrder(saved.sectionOrder));
      const skin = resolveProposalSkin({
        artifactSkin: saved.proposalSkin,
        proposalView: saved.proposalView,
      });
      setProposalSkin(skin);
      writeStoredProposalSkin(skin);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeCustomerId]);

  // Envelope heading uses the live CRM Project system type (Sales & Commercial),
  // including proposals generated before that field was stored on the snapshot.
  useEffect(() => {
    const ac = getActiveCustomer();
    const projectId = ac?.master.crmProjectId?.trim();
    if (!ac || !projectId) {
      setCrmSystemType(ac?.master.systemType ?? null);
      return;
    }
    setCrmSystemType(ac.master.systemType ?? null);
    let cancelled = false;
    void fetchProjectWithArtifacts(projectId)
      .then((detail) => {
        if (cancelled) return;
        const raw = detail.project.systemType;
        const systemType = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
        setCrmSystemType(systemType);
        const current = getCustomer(ac.id);
        if (!current || current.master.crmProjectId?.trim() !== projectId) return;
        if ((current.master.systemType ?? null) !== systemType) {
          upsertCustomer({
            ...current,
            master: { ...current.master, systemType: systemType ?? undefined },
          });
        }
        setProposal((prev) =>
          prev && (prev.systemType ?? null) !== systemType ? { ...prev, systemType } : prev,
        );
        // Saved scope-intro / financial-hero may still say On-Grid from older generates.
        setDisplayTextOverrides((prev) => rewriteSystemTypeInOverrides(prev, systemType));
        liveOverridesRef.current = rewriteSystemTypeInOverrides(
          liveOverridesRef.current,
          systemType,
        );
        shareHtmlCacheRef.current = null;
        setDocRevision((n) => n + 1);
      })
      .catch(() => {
        /* Keep the system type already on the open customer record. */
      });
    return () => {
      cancelled = true;
    };
  }, [activeCustomerId]);

  // Restore roof layout inclusion state when reopening a saved customer/proposal.
  // Also try to load the latest saved roof layout from backend for this CRM project so the
  // user doesn't need to regenerate and adjust polygon every time.
  useEffect(() => {
    const ac = getActiveCustomer();
    const savedInclude = !!ac?.proposal?.includeRoofLayout;
    const savedLayout = ac?.proposal?.roofLayout ?? null;
    setIncludeRoofLayout(savedInclude);
    setRoofLayout(savedLayout as any);
    setRoofLayoutError(null);

    const crmProjectId = ac?.master?.crmProjectId;
    if (!crmProjectId) return;

    // If include is on (or we have a saved layout), fetch the latest manual layout (if any).
    // This ensures the section remains available even if localStorage was cleared or the user changed devices.
    if (!savedInclude && !savedLayout) return;

    let cancelled = false;
    setRoofLayoutLoading(true);
    void (async () => {
      try {
        const manual = await fetchManualRoofLayout(crmProjectId);
        if (cancelled) return;
        if (manual && typeof (manual as any).layout_image_url === 'string' && String((manual as any).layout_image_url).trim()) {
          const next: AiRoofLayoutResponse = {
            roof_area_m2: Number.isFinite(Number((manual as any).roof_area_m2)) ? Number((manual as any).roof_area_m2) : 0,
            usable_area_m2: Number.isFinite(Number((manual as any).usable_area_m2)) ? Number((manual as any).usable_area_m2) : 0,
            panel_count: Number.isFinite(Number((manual as any).panel_count)) ? Number((manual as any).panel_count) : 0,
            layout_image_url: String((manual as any).layout_image_url),
            source: (manual as any).source ?? 'MANUAL',
          };
          if ((manual as any).layout_image_3d_url != null && String((manual as any).layout_image_3d_url).trim()) {
            next.layout_image_3d_url = String((manual as any).layout_image_3d_url);
          }
          if (typeof (manual as any).prefer_3d_for_proposal === 'boolean') {
            next.prefer_3d_for_proposal = (manual as any).prefer_3d_for_proposal;
          }
          setRoofLayout(next);
          // Persist the latest payload to local workspace so it’s instant next time.
          if (ac?.id && ac.proposal) {
            saveAllArtifacts(ac.id, null, null, null, {
              ...ac.proposal,
              includeRoofLayout: true,
              roofLayout: next,
            });
          }
        }
        setRoofLayoutLoading(false);
      } catch {
        if (!cancelled) {
          setRoofLayoutLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeCustomerId]);

  // Tell the user whether a saved AI Roof Layout exists before they toggle the section on.
  useEffect(() => {
    if (!proposal) {
      setRoofLayoutAvailability('idle');
      return;
    }

    let cancelled = false;

    const runProbe = () => {
      const ac = getActiveCustomer();
      setRoofLayoutAvailability('checking');
      void (async () => {
        const { availability, layout } = await probeRoofLayoutAvailability(ac);
        if (cancelled) return;
        setRoofLayoutAvailability(availability);
        if (availability === 'ready' && layout) {
          setRoofLayout((prev) => prev ?? layout);
        }
      })();
    };

    runProbe();
    const onFocus = () => runProbe();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [activeCustomerId, proposal?.refNumber]);

  // Saved inline edits: textOverrides + ProposalTextOverridesContext (not full editedHtml) so BOQ stays interactive.

  // ── Save comments to active customer record ──
  const persistComments = (comments: Record<string, string>) => {
    const ac = getActiveCustomer();
    if (ac && ac.proposal) {
      saveAllArtifacts(ac.id, null, null, null, {
        ...ac.proposal,
        bomComments: comments,
      });
    }
  };

  const captureLiveTextOverrides = (): Record<string, string | undefined> => {
    const snap = snapshotProposalEditableDom(docBodyTopRef.current, docBodyBottomRef.current);
    const fromLiveRef = liveOverridesRef.current;
    const prevSaved = getActiveCustomer()?.proposal?.textOverrides ?? {};
    // Live DOM is source of truth at capture time — never let stale React state win.
    return {
      ...prevSaved,
      ...displayTextOverrides,
      ...fromLiveRef,
      ...snap.textOverrides,
    };
  };

  // ── Unified save: comments + inline edits + textOverrides + all 4 artifacts ──
  const handleSave = async () => {
    if (!canWrite) return;
    if (!proposal) return;

    // CRITICAL: snapshot the ENTIRE document before any setState.
    // Body HTML first (before custom-section flush can schedule a re-render),
    // then flush custom editors, then BOM notes from React state.
    const bomCommentsSnapshot = { ...bomComments };
    const domSnap = snapshotProposalEditableDom(docBodyTopRef.current, docBodyBottomRef.current);
    const cleanedHtml = stripPeManagedSectionsFromDocHtml(domSnap.html);
    const editedHtml = cleanedHtml.trim() === '' ? undefined : cleanedHtml;
    // DOM snapshot last: displayTextOverrides is often still pre-edit stock copy.
    const textOverrides: Record<string, string | undefined> = {
      ...(getActiveCustomer()?.proposal?.textOverrides ?? {}),
      ...displayTextOverrides,
      ...liveOverridesRef.current,
      ...domSnap.textOverrides,
    };
    const textOverridesMaybeEmpty =
      Object.keys(textOverrides).length > 0 ? textOverrides : undefined;
    const customSectionsSnapshot = normalizeCustomSectionsBeforeBoq(
      customSectionsRef.current?.flush() ?? customSectionsBeforeBoq,
    );
    const includeRoofSnap = includeRoofLayout;
    const roofLayoutSnap = roofLayout;
    liveOverridesRef.current = { ...(textOverridesMaybeEmpty ?? {}) };

    // Do not write displayTextOverrides yet — while isEditing, tagged nodes are
    // frozen to the edit-start seed; updating overrides would make React paint
    // that seed over the live DOM. Snapshot vars above are the save payload.
    setSaveStatus('saving');
    setSyncError(null);

    // Persist BOM comments
    persistComments(bomCommentsSnapshot);

    const activeCustomer = getActiveCustomer();
    if (!activeCustomer) {
      setSyncError('No active project — open a customer before saving.');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 4000);
      return;
    }

    const sheet = proposal.sheet;
    const bom = proposal.bom;
    const roi: ROIResult | null = readWipStorage(getWipKeysForCurrentUser().roiResult);
    const now = new Date().toISOString();

    const costingArtifact: CostingArtifact | null = sheet
      ? {
          sheetName: sheet.name,
          savedAt: sheet.savedAt,
          items: sheet.items,
          showGst: sheet.showGst,
          marginPercent: sheet.marginPercent,
          grandTotal: sheet.grandTotal,
          totalGst: sheet.totalGst ?? 0,
          systemSizeKw: sheet.systemSizeKw,
        }
      : null;

    const bomArtifact: BomArtifact | null = bom.length > 0 ? { savedAt: now, rows: bom } : null;
    const roiArtifact: RoiArtifact | null = roi ? { savedAt: now, result: roi as any } : null;

    const proposalArtifact: ProposalArtifact = {
      refNumber: proposal.refNumber,
      generatedAt: proposal.generatedAt,
      summary: execSummary(proposal).slice(0, 200),
      bomComments: bomCommentsSnapshot,
      editedHtml,
      textOverrides: textOverridesMaybeEmpty,
      customSectionsBeforeBoq: customSectionsSnapshot,
      includedOptionalSections: { ...includedOptionalSections },
      sectionOrder: [...sectionOrder],
      proposalSkin,
      proposalView: attachCompanyContextToProposalView(
        attachSkinToProposalView(cloneProposalForStorage(proposal), proposalSkin),
      ),
      includeRoofLayout: includeRoofSnap,
      roofLayout: includeRoofSnap ? (roofLayoutSnap ?? null) : null,
    };

    const result = await saveProjectArtifacts(
      activeCustomer.id,
      {
        costing: costingArtifact,
        bom: bomArtifact,
        roi: roiArtifact,
        proposal: proposalArtifact,
      },
      { syncKinds: ['proposal'], ...PIPELINE_MARK_SYNCED },
    );

    if (!result.ok) {
      setSyncError(result.errorMessage ?? 'Server sync failed');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 4000);
      return;
    }

    // Invalidate any in-flight page hydrate so it cannot paint pre-save server data.
    proposalSaveEpochRef.current += 1;
    editSnapshotRef.current = null;
    isEditingRef.current = false;
    flushSync(() => {
      setDisplayTextOverrides(textOverridesMaybeEmpty ?? {});
      setBomComments(bomCommentsSnapshot);
      setCustomSectionsBeforeBoq(customSectionsSnapshot);
      setDocRevision((n) => n + 1);
      setIsEditing(false);
    });
    setSavedToCustomer(activeCustomer.master.name);
    setSaveStatus('saved');
    setTimeout(() => setSaveStatus('idle'), 3000);
  };

  const handleStartEdit = () => {
    if (!canWrite) return;
    editSnapshotRef.current = {
      bomComments: { ...bomComments },
      customSections: JSON.parse(
        JSON.stringify(normalizeCustomSectionsBeforeBoq(customSectionsBeforeBoq)),
      ) as ProposalCustomSectionBeforeBoq[],
      textOverrides: { ...displayTextOverrides },
      includedOptionalSections: { ...includedOptionalSections },
      sectionOrder: [...sectionOrder],
    };
    liveOverridesRef.current = { ...displayTextOverrides };
    isEditingRef.current = true;
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    if (saveStatus === 'saving') return;
    const snap = editSnapshotRef.current;
    if (snap) {
      setBomComments({ ...snap.bomComments });
      setCustomSectionsBeforeBoq(
        JSON.parse(JSON.stringify(snap.customSections)) as ProposalCustomSectionBeforeBoq[],
      );
      setDisplayTextOverrides({ ...snap.textOverrides });
      liveOverridesRef.current = { ...snap.textOverrides };
      setIncludedOptionalSections({ ...snap.includedOptionalSections });
      setSectionOrder([...snap.sectionOrder]);
    } else {
      liveOverridesRef.current = {};
    }
    editSnapshotRef.current = null;
    isEditingRef.current = false;
    setDocRevision((n) => n + 1);
    setIsEditing(false);
  };

  const handleResetSections = () => {
    setIncludedOptionalSections(defaultIncludedOptionalSections());
    setSectionOrder(defaultSectionOrder());
  };

  const handleEditableInput = () => {
    const live = extractMergedProposalTextOverrides(
      docBodyTopRef.current,
      docBodyBottomRef.current,
    );
    if (Object.keys(live).length === 0) return;
    // Ref only — never setState here. Updating displayTextOverrides while editing
    // re-renders tagged nodes and React puts the pre-edit copy back into the DOM.
    liveOverridesRef.current = { ...liveOverridesRef.current, ...live };
  };

  const handleSaveAndClose = async () => {
    if (!canWrite || !proposal) return;
    await handleSave();
    // Give a small delay so the saved banner / state can update, then go back to Dashboard
    setTimeout(() => {
      navigate('/');
    }, 400);
  };

  const persistRoofLayoutOnArtifact = async (
    include: boolean,
    layout: AiRoofLayoutResponse | null,
  ) => {
    const ac = getActiveCustomer();
    if (!ac?.proposal) return;
    const nextArtifact: ProposalArtifact = {
      ...ac.proposal,
      includeRoofLayout: include,
      roofLayout: include ? layout : null,
    };
    const result = await saveProjectArtifacts(
      ac.id,
      { proposal: nextArtifact },
      { syncKinds: ['proposal'], ...PIPELINE_MARK_SYNCED },
    );
    if (!result.ok) {
      setSyncError(result.errorMessage ?? 'Server sync failed');
    }
  };

  const handleIncludeRoofLayoutChange = async (checked: boolean) => {
    if (!canWrite || !proposal) return;
    if (!checked) {
      setIncludeRoofLayout(false);
      setRoofLayout(null);
      setRoofLayoutError(null);
      await persistRoofLayoutOnArtifact(false, null);
      return;
    }

    const ac = getActiveCustomer();
    if (!ac) return;

    setRoofLayoutToggleBusy(true);
    setRoofLayoutLoading(true);
    setRoofLayoutError(null);
    const { layout, error, status } = await fetchRoofLayoutForCrmProject(ac, {
      allowAutoGenerate: false,
    });
    setRoofLayoutLoading(false);
    setRoofLayoutToggleBusy(false);

    if (!layout) {
      setIncludeRoofLayout(false);
      setRoofLayout(null);
      const avail: RoofLayoutAvailability =
        status === 'no_crm_project' ? 'no_crm_project' : 'not_saved_yet';
      setRoofLayoutAvailability(avail);
      setRoofLayoutError(
        error ??
          roofLayoutAvailabilityMessage(avail, { forToggleAttempt: true }) ??
          'AI Roof Layout has not been saved for this project yet.',
      );
      return;
    }

    setIncludeRoofLayout(true);
    setRoofLayout(layout);
    setRoofLayoutError(null);
    setRoofLayoutAvailability('ready');
    await persistRoofLayoutOnArtifact(true, layout);
  };

  const resolveSizeOverrideFromChoice = (): number | null => {
    const choiceFinding = preflightFindings.find(
      (f) => f.id === 'system_size_mismatch' && f.sizeChoice,
    );
    if (!choiceFinding?.sizeChoice) return preflightSizeOverrideRef.current;
    return preflightSystemSizeSource === 'crm'
      ? choiceFinding.sizeChoice.crmKw
      : choiceFinding.sizeChoice.lifecycleKw;
  };

  /**
   * Push a pre-flight capacity choice into the live proposal document (all five capacity mentions)
   * and persist proposalView so PDF/DOCX/PPT/share/read-back use the chosen kW.
   */
  const applySystemSizeOverrideToLiveProposal = async (
    kw: number | null | undefined,
  ): Promise<ProposalData | null> => {
    if (kw == null || !(kw > 0) || !Number.isFinite(kw)) return proposal;

    let next: ProposalData | null = null;
    let fromKw = 0;
    flushSync(() => {
      setProposal((prev) => {
        if (!prev) return prev;
        fromKw =
          (prev.roi?.inputs.systemSizeKw ?? 0) > 0
            ? Number(prev.roi!.inputs.systemSizeKw)
            : Number(prev.systemSizeKw) || Number(prev.roiAutofill?.systemSizeKw) || 0;
        next = withProposalSystemSizeKw(prev, kw);
        return next;
      });
      if (fromKw > 0 && Math.abs(fromKw - kw) > 0.0001) {
        setDisplayTextOverrides((prev) => rewriteCapacityInOverrides(prev, fromKw, kw));
      }
      setDocRevision((n) => n + 1);
    });

    if (!next) return proposal;
    shareHtmlCacheRef.current = null;

    const activeCustomer = getActiveCustomer();
    if (activeCustomer?.proposal) {
      const existingOverrides = {
        ...(activeCustomer.proposal.textOverrides ?? {}),
        ...captureLiveTextOverrides(),
      };
      const textOverrides =
        fromKw > 0 && Math.abs(fromKw - kw) > 0.0001
          ? rewriteCapacityInOverrides(existingOverrides, fromKw, kw)
          : existingOverrides;
      liveOverridesRef.current = { ...textOverrides };
      setDisplayTextOverrides({ ...textOverrides });
      const proposalArtifact: ProposalArtifact = {
        ...activeCustomer.proposal,
        summary: execSummary(next).slice(0, 200),
        textOverrides: Object.keys(textOverrides).length > 0 ? textOverrides : undefined,
        proposalSkin,
        proposalView: attachCompanyContextToProposalView(
          attachSkinToProposalView(cloneProposalForStorage(next), proposalSkin),
        ),
      };
      const result = await saveProjectArtifacts(
        activeCustomer.id,
        { proposal: proposalArtifact },
        { syncKinds: ['proposal'], ...PIPELINE_MARK_SYNCED },
      );
      if (!result.ok) {
        setSyncError(result.errorMessage ?? 'Server sync failed while updating proposal capacity');
      }
    }

    // Two frames so PDF / share DOM capture sees the flushed React tree.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    return next;
  };

  const runPendingPreflightAction = async (pending: PreflightPendingAction) => {
    const override =
      pending.kind === 'generate'
        ? pending.options.systemSizeKwOverride ?? preflightSizeOverrideRef.current
        : pending.systemSizeKwOverride ?? preflightSizeOverrideRef.current;
    preflightPendingRef.current = null;
    setPreflightOpen(false);
    setPreflightFindings([]);
    setPreflightSystemSizeSource('crm');
    if (pending.kind === 'generate') {
      await executeGenerate(pending.customer, {
        ...pending.options,
        systemSizeKwOverride: override,
      });
      preflightSizeOverrideRef.current = null;
      return;
    }
    // Capacity choice must hit every export path: PDF (DOM), DOCX/PPT (data), Share link (DOM).
    const patched = await applySystemSizeOverrideToLiveProposal(override);
    if (pending.kind === 'export') {
      await executeExport(pending.exportKind, patched);
      preflightSizeOverrideRef.current = null;
      return;
    }
    shareHtmlCacheRef.current = null;
    await executeCreateShare();
    preflightSizeOverrideRef.current = null;
  };

  const requestPreflightThenRun = async (pending: PreflightPendingAction) => {
    let ac = getActiveCustomer();
    if (ac) {
      ac = await hydrateArtifactsForPreflight(ac);
    }
    const includeRoof =
      pending.kind === 'generate'
        ? pending.options.includeRoofLayout
        : includeRoofLayout || !!ac?.proposal?.includeRoofLayout;
    const ctx = buildPreflightContext(ac, {
      includeRoofLayout: includeRoof,
      proposalSnapshot:
        pending.kind === 'generate'
          ? null
          : proposal
            ? { sheet: proposal.sheet, bom: proposal.bom, roi: proposal.roi }
            : null,
    });
    if (!ctx) {
      await runPendingPreflightAction(pending);
      return;
    }
    const result = runProposalPreflight({
      ...ctx,
      suppressSizeMismatch: preflightSizeOverrideRef.current != null,
    });
    if (result.findings.length === 0) {
      await runPendingPreflightAction(pending);
      return;
    }
    preflightPendingRef.current = pending;
    setPreflightFindings(result.findings);
    setPreflightSelectedIds(new Set(result.findings.map((f) => f.id)));
    setPreflightSystemSizeSource('crm');
    setPreflightActionLabel(preflightLabelFor(pending));
    setPreflightOpen(true);
  };

  const handleGenerate = async (
    _customer: CustomerDetails,
    options: { includeRoofLayout: boolean },
  ) => {
    preflightSizeOverrideRef.current = null;
    await requestPreflightThenRun({
      kind: 'generate',
      customer: _customer,
      options,
    });
  };

  const executeGenerate = async (
    _customer: CustomerDetails,
    options: { includeRoofLayout: boolean; systemSizeKwOverride?: number | null },
  ) => {
    const activeCustomer = getActiveCustomer();
    const asm = collectProposalAssembly(activeCustomer);
    if (!asm) return;

    const { customer, sheet, bom, roi, roiAutofill, meta } = asm;
    const sizeOverride =
      options.systemSizeKwOverride != null && options.systemSizeKwOverride > 0
        ? options.systemSizeKwOverride
        : null;

    // Align ROI document capacity with CRM / explicit override (CRM wins over stale costing decimals)
    let roiForProposal = roi;
    const crmWhole =
      meta?.crmSystemSizeKw != null &&
      Number.isFinite(meta.crmSystemSizeKw) &&
      meta.crmSystemSizeKw > 0
        ? Math.round(meta.crmSystemSizeKw)
        : null;
    const alignedKw =
      sizeOverride != null && sizeOverride > 0
        ? sizeOverride
        : crmWhole != null && crmWhole > 0
          ? crmWhole
          : null;
    if (alignedKw != null && roi) {
      const current = Number(roi.inputs?.systemSizeKw);
      if (!Number.isFinite(current) || Math.abs(current - alignedKw) > 0.001) {
        roiForProposal = {
          ...roi,
          inputs: { ...roi.inputs, systemSizeKw: alignedKw },
        };
      }
    }

    const p = buildProposal(customer, sheet, bom, roiForProposal, roiAutofill, meta, {
      systemSizeKwOverride: sizeOverride ?? (crmWhole != null && crmWhole > 0 ? crmWhole : null),
    });
    setProposal(p);
    setDisplayTextOverrides({});
    setIncludeRoofLayout(options.includeRoofLayout);
    setRoofLayout(null);
    setRoofLayoutError(null);
    setRoofLayoutLoading(false);
    setActiveCustomerId(activeCustomer?.id ?? null);

    // ── Restore saved comments from customer record only ──
    // Never fall back to global localStorage — it may contain a different customer's comments.
    const preserved = regeneratePreserveRef.current;
    regeneratePreserveRef.current = null;

    const savedComments: Record<string, string> =
      preserved?.bomComments ??
      activeCustomer?.proposal?.bomComments ??
      {};
    setBomComments(savedComments);

    const sectionsIncluded = normalizeIncludedOptionalSections(
      preserved?.includedOptionalSections ??
        activeCustomer?.proposal?.includedOptionalSections ??
        includedOptionalSections,
    );
    setIncludedOptionalSections(sectionsIncluded);
    const orderNormalized = normalizeSectionOrder(
      preserved?.sectionOrder ??
        activeCustomer?.proposal?.sectionOrder ??
        sectionOrder,
    );
    setSectionOrder(orderNormalized);

    // ── Persist all 4 artifacts to active customer, preserving custom sections / edits when regenerating ──
    if (activeCustomer) {
      setSyncError(null);
      const now = new Date().toISOString();

      const costingArtifact: CostingArtifact | null = sheet ? {
        sheetName:     sheet.name,
        savedAt:       sheet.savedAt,
        items:         sheet.items,
        showGst:       sheet.showGst,
        marginPercent: sheet.marginPercent,
        grandTotal:    sheet.grandTotal,
        totalGst:      sheet.totalGst ?? 0,
        systemSizeKw:  sheet.systemSizeKw,
      } : null;

      const bomArtifact: BomArtifact | null = bom.length > 0 ? {
        savedAt: now,
        rows:    bom,
      } : null;

      // roi from localStorage includes yearlyBreakdown at runtime even though
      // the local ProposalPreview type omits it; cast to satisfy customerStore type
      const roiArtifact: RoiArtifact | null = roiForProposal
        ? { savedAt: now, result: roiForProposal as any }
        : null;

      const proposalArtifact: ProposalArtifact = {
        refNumber:   p.refNumber,
        generatedAt: p.generatedAt,
        summary:     execSummary(p).slice(0, 200),
        bomComments: savedComments,
        editedHtml: preserved?.editedHtml,
        textOverrides: preserved?.textOverrides,
        customSectionsBeforeBoq: normalizeCustomSectionsBeforeBoq(
          preserved?.customSections?.length
            ? preserved.customSections
            : customSectionsBeforeBoq.length > 0
              ? customSectionsBeforeBoq
              : activeCustomer.proposal?.customSectionsBeforeBoq ?? [],
        ),
        includedOptionalSections: sectionsIncluded,
        sectionOrder: orderNormalized,
        proposalSkin,
        proposalView: attachCompanyContextToProposalView(
          attachSkinToProposalView(cloneProposalForStorage(p), proposalSkin),
        ),
        includeRoofLayout: options.includeRoofLayout,
        roofLayout: null,
      };

      const result = await saveProjectArtifacts(
        activeCustomer.id,
        {
          costing: costingArtifact,
          bom: bomArtifact,
          roi: roiArtifact,
          proposal: proposalArtifact,
        },
        PIPELINE_MARK_SYNCED,
      );

      if (!result.ok) {
        setSyncError(result.errorMessage ?? 'Server sync failed');
      }

      const sectionsForUi = proposalArtifact.customSectionsBeforeBoq ?? [];
      setCustomSectionsBeforeBoq(sectionsForUi);
      setSavedToCustomer(activeCustomer.master.name);

      if (options.includeRoofLayout) {
        setRoofLayoutLoading(true);
        setRoofLayoutError(null);
        const { layout, error, status } = await fetchRoofLayoutForCrmProject(activeCustomer, {
          allowAutoGenerate: true,
        });
        setRoofLayout(layout);
        setRoofLayoutError(error);
        setRoofLayoutLoading(false);
        if (status === 'ready') setRoofLayoutAvailability('ready');
        else if (status === 'not_saved_yet') setRoofLayoutAvailability('not_saved_yet');
        if (layout) {
          const withLayout: ProposalArtifact = { ...proposalArtifact, roofLayout: layout };
          const layoutResult = await saveProjectArtifacts(
            activeCustomer.id,
            { proposal: withLayout },
            { syncKinds: ['proposal'], ...PIPELINE_MARK_SYNCED },
          );
          if (!layoutResult.ok) {
            setSyncError(layoutResult.errorMessage ?? 'Server sync failed');
          }
        }
      }
    }
  };

  const handleRegenerate = () => {
    if (!canWrite) return;
    const ok = window.confirm(
      'Regenerate the proposal from Costing, BOM, and ROI?\n\n' +
        'The current proposal document and inline text edits will be replaced. ' +
        'Custom sections you added are kept on this page until you generate again. ' +
        'Click Save first if you need everything stored on the server.',
    );
    if (!ok) return;

    const ac = getActiveCustomer();
    if (ac?.proposal) {
      regeneratePreserveRef.current = {
        customSections: normalizeCustomSectionsBeforeBoq(
          customSectionsBeforeBoq.length > 0
            ? customSectionsBeforeBoq
            : ac.proposal.customSectionsBeforeBoq ?? [],
        ),
        bomComments: { ...(ac.proposal.bomComments ?? {}), ...bomComments },
        editedHtml: ac.proposal.editedHtml,
        textOverrides: ac.proposal.textOverrides,
        includedOptionalSections: {
          ...normalizeIncludedOptionalSections(
            ac.proposal.includedOptionalSections ?? includedOptionalSections,
          ),
        },
        sectionOrder: normalizeSectionOrder(
          ac.proposal.sectionOrder ?? sectionOrder,
        ),
      };
    }

    if (ac) clearProposalArtifact(ac.id);
    setProposal(null);
    setDisplayTextOverrides({});
    setSavedToCustomer(null);
    setBomComments(regeneratePreserveRef.current?.bomComments ?? {});
    setIncludeRoofLayout(false);
    setRoofLayout(null);
    setRoofLayoutError(null);
    setRoofLayoutLoading(false);
    setIsEditing(false);
    setSaveStatus('idle');
    setCustomSectionsBeforeBoq(regeneratePreserveRef.current?.customSections ?? []);
    setIncludedOptionalSections(
      normalizeIncludedOptionalSections(
        regeneratePreserveRef.current?.includedOptionalSections,
      ),
    );
    setSectionOrder(
      normalizeSectionOrder(regeneratePreserveRef.current?.sectionOrder),
    );
  };

  /** Live CRM Sales & Commercial system type on every document block (not only the heading). */
  const proposalForDoc = useMemo(() => {
    if (!proposal) return null;
    return {
      ...proposal,
      systemType: crmSystemType !== undefined ? crmSystemType : proposal.systemType,
    };
  }, [proposal, crmSystemType]);

  const orderedSectionIds = useMemo(
    () => normalizeSectionOrder(sectionOrder),
    [sectionOrder],
  );

  const renderRoofLayoutSection = () => {
    if (!includeRoofLayout) return null;
    return (
      <>
        <Divider />
        {roofLayout ? (
          <RoofLayoutBlock
            layout={roofLayout}
            systemSizeKw={
              proposal
                ? ((proposal.roi?.inputs.systemSizeKw ?? 0) > 0
                    ? proposal.roi!.inputs.systemSizeKw
                    : proposal.systemSizeKw || proposal.roiAutofill?.systemSizeKw || 0)
                : null
            }
          />
        ) : roofLayoutLoading ? (
          <div className="mb-0 pdf-section">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-1 rounded-full flex-shrink-0" style={{ background: '#0f766e', height: '28px' }} />
              <span className="text-lg leading-none">🛰️</span>
              <h2 className="text-base font-extrabold uppercase tracking-widest" style={{ color: '#0f766e' }}>
                Proposed Rooftop Solar Layout
              </h2>
            </div>
            <div className="rounded-xl border border-secondary-200 bg-secondary-50 px-4 py-3 text-xs text-secondary-700">
              Loading roof layout…
            </div>
          </div>
        ) : roofLayoutError ? (
          <div className="mb-0 pdf-section">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-1 rounded-full flex-shrink-0" style={{ background: '#0f766e', height: '28px' }} />
              <span className="text-lg leading-none">🛰️</span>
              <h2 className="text-base font-extrabold uppercase tracking-widest" style={{ color: '#0f766e' }}>
                Proposed Rooftop Solar Layout
              </h2>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              {roofLayoutError}
            </div>
          </div>
        ) : (
          <div className="mb-0 pdf-section">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-1 rounded-full flex-shrink-0" style={{ background: '#0f766e', height: '28px' }} />
              <span className="text-lg leading-none">🛰️</span>
              <h2 className="text-base font-extrabold uppercase tracking-widest" style={{ color: '#0f766e' }}>
                Proposed Rooftop Solar Layout
              </h2>
            </div>
            <div className="rounded-xl border border-secondary-200 bg-secondary-50 px-4 py-3 text-xs text-secondary-700">
              No roof layout found for this project yet.
            </div>
          </div>
        )}
      </>
    );
  };

  /**
   * Edit-mode chrome: optional Include checkbox + ↑/↓ next to each body section.
   * Excluded optionals stay visible (greyed) while editing so they can be re-checked;
   * after Save / outside Edit they are omitted. Toolbar is print-hide.
   */
  const wrapSectionChrome = (id: ReorderableSectionId, body: ReactNode) => {
    const meta = REORDERABLE_SECTIONS.find((s) => s.id === id);
    const optionalId = meta?.optionalId as OptionalProposalSectionId | undefined;
    const included = optionalId
      ? isOptionalSectionIncluded(optionalId, includedOptionalSections)
      : true;

    if (optionalId && !included && !isEditing) return null;

    const idx = orderedSectionIds.indexOf(id);
    const excludedVisual = Boolean(optionalId && !included && isEditing);
    const breakBeforePage = sectionBreaksBeforePage(id, proposalSkin);

    return (
      <div
        className={`pdf-section-unit${excludedVisual ? ' section-edit-excluded' : ''}`}
        data-pdf-keep="section-unit"
        data-section-id={id}
        {...(breakBeforePage ? { 'data-pdf-break-before': 'page' as const } : {})}
      >
        {isEditing && (
          /*
           * Static bar (not sticky): parent #proposal-print-root uses overflow-hidden,
           * which breaks position:sticky on iOS Safari / Chrome Android.
           * Touch targets ≥44px on phone/iPad; compact on sm+ laptops.
           * Color coding: indigo = required (always included); amber = optional (Include).
           */
          <div
            className={
              optionalId
                ? 'print-hide mb-1.5 flex flex-wrap items-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-2.5 py-2 sm:py-1.5 shadow-sm'
                : 'print-hide mb-1.5 flex flex-wrap items-center gap-2 rounded-lg border-2 border-indigo-400 bg-indigo-50 px-2.5 py-2 sm:py-1.5 shadow-sm'
            }
            title={
              optionalId
                ? 'Optional section — tick Include to keep it in the proposal, or uncheck to exclude. Use ↑ / ↓ to move this section.'
                : 'Required section — always included in the proposal. Use ↑ / ↓ to move this section. Cover and Executive Summary stay first.'
            }
          >
            {optionalId ? (
              <label className="mr-auto flex min-h-[44px] sm:min-h-0 min-w-0 max-w-[75%] cursor-pointer select-none items-center gap-2 px-1 text-sm sm:text-xs font-bold tracking-wide text-amber-950 touch-manipulation">
                <input
                  type="checkbox"
                  className="h-5 w-5 sm:h-4 sm:w-4 flex-shrink-0 rounded border-amber-500 text-amber-700 accent-amber-600 focus:ring-amber-500"
                  checked={included}
                  onChange={() => {
                    setIncludedOptionalSections((prev) => ({
                      ...prev,
                      [optionalId]: !isOptionalSectionIncluded(optionalId, prev),
                    }));
                  }}
                />
                <span className="uppercase text-amber-800">Include</span>
                <span className="min-w-0 truncate font-extrabold uppercase text-amber-950">
                  {meta?.label ?? id}
                </span>
                <span className="flex-shrink-0 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-900">
                  Optional
                </span>
              </label>
            ) : (
              <span className="mr-auto flex min-w-0 max-w-[75%] items-center gap-2 truncate px-1 text-sm sm:text-xs font-extrabold uppercase tracking-wide text-indigo-950">
                <span className="min-w-0 truncate">{meta?.label ?? id}</span>
                <span className="flex-shrink-0 rounded bg-indigo-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-900">
                  Required
                </span>
              </span>
            )}
            <div className="flex flex-shrink-0 items-center gap-1.5">
              <button
                type="button"
                className={
                  optionalId
                    ? 'inline-flex min-h-[44px] min-w-[44px] sm:min-h-9 sm:min-w-9 items-center justify-center rounded-md px-3 sm:px-2.5 py-2 sm:py-1 text-lg sm:text-base font-black bg-amber-600 text-white shadow-sm ring-1 ring-amber-700/40 touch-manipulation hover:bg-amber-500 active:bg-amber-700 disabled:bg-amber-200 disabled:text-amber-400 disabled:ring-amber-200 disabled:shadow-none'
                    : 'inline-flex min-h-[44px] min-w-[44px] sm:min-h-9 sm:min-w-9 items-center justify-center rounded-md px-3 sm:px-2.5 py-2 sm:py-1 text-lg sm:text-base font-black bg-indigo-600 text-white shadow-sm ring-1 ring-indigo-700/40 touch-manipulation hover:bg-indigo-500 active:bg-indigo-700 disabled:bg-indigo-200 disabled:text-indigo-400 disabled:ring-indigo-200 disabled:shadow-none'
                }
                disabled={idx <= 0}
                aria-label={`Move ${meta?.label ?? id} up`}
                title={`Move “${meta?.label ?? id}” up`}
                onClick={() => setSectionOrder((prev) => moveSection(prev, id, 'up'))}
              >
                ↑
              </button>
              <button
                type="button"
                className={
                  optionalId
                    ? 'inline-flex min-h-[44px] min-w-[44px] sm:min-h-9 sm:min-w-9 items-center justify-center rounded-md px-3 sm:px-2.5 py-2 sm:py-1 text-lg sm:text-base font-black bg-amber-600 text-white shadow-sm ring-1 ring-amber-700/40 touch-manipulation hover:bg-amber-500 active:bg-amber-700 disabled:bg-amber-200 disabled:text-amber-400 disabled:ring-amber-200 disabled:shadow-none'
                    : 'inline-flex min-h-[44px] min-w-[44px] sm:min-h-9 sm:min-w-9 items-center justify-center rounded-md px-3 sm:px-2.5 py-2 sm:py-1 text-lg sm:text-base font-black bg-indigo-600 text-white shadow-sm ring-1 ring-indigo-700/40 touch-manipulation hover:bg-indigo-500 active:bg-indigo-700 disabled:bg-indigo-200 disabled:text-indigo-400 disabled:ring-indigo-200 disabled:shadow-none'
                }
                disabled={idx < 0 || idx >= orderedSectionIds.length - 1}
                aria-label={`Move ${meta?.label ?? id} down`}
                title={`Move “${meta?.label ?? id}” down`}
                onClick={() => setSectionOrder((prev) => moveSection(prev, id, 'down'))}
              >
                ↓
              </button>
            </div>
          </div>
        )}
        <div
          className={
            excludedVisual
              ? 'opacity-40 pointer-events-none select-none [-webkit-user-select:none]'
              : undefined
          }
        >
          {body}
        </div>
      </div>
    );
  };

  const renderOrderedSection = (id: ReorderableSectionId) => {
    const doc = proposalForDoc ?? proposal;
    if (!doc) return null;
    /** Show optional section when included, or always while editing (greyed if excluded). */
    const showOptional = (oid: OptionalProposalSectionId) =>
      isOptionalSectionIncluded(oid, includedOptionalSections) || isEditing;

    switch (id) {
      case 'about-rayenna':
        return wrapSectionChrome(
          id,
          <>
            <Divider />
            {proposalSkin === 'professional' ? <ProfessionalAboutBlock /> : <AboutRayennaBlock />}
          </>,
        );
      case 'what-we-offer':
        return wrapSectionChrome(
          id,
          <>
            <Divider />
            {proposalSkin === 'professional' ? (
              <ProfessionalWhatWeOfferBlock systemType={doc.systemType} />
            ) : (
              <WhatWeOfferBlock systemType={doc.systemType} />
            )}
          </>,
        );
      case 'financial-benefits':
        return wrapSectionChrome(
          id,
          <>
            <Divider />
            {proposalSkin === 'professional' ? (
              <ProfessionalFinancialBlock proposal={doc} />
            ) : (
              <FinancialBenefitsBlock proposal={doc} />
            )}
          </>,
        );
      case 'environmental-impact':
        return showOptional('environmental-impact')
          ? wrapSectionChrome(id, <><Divider /><EnvironmentalImpactBlock proposal={doc} /></>)
          : null;
      case 'roof-layout': {
        const roofBody = renderRoofLayoutSection();
        return roofBody ? wrapSectionChrome(id, roofBody) : null;
      }
      case 'our-process':
        return showOptional('our-process')
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              {proposalSkin === 'professional' ? <ProfessionalProcessBlock /> : <OurProcessBlock />}
            </>,
          )
          : null;
      case 'scope-of-work':
        return wrapSectionChrome(id, <><Divider /><ScopeOfWorkBlock proposal={doc} /></>);
      case 'responsibility-matrix':
        return showOptional('responsibility-matrix')
          ? wrapSectionChrome(id, <><Divider /><ResponsibilityMatrixBlock /></>)
          : null;
      case 'custom-sections':
        return wrapSectionChrome(
          id,
          <CustomSectionsBeforeBoq
            ref={customSectionsRef}
            sections={customSectionsBeforeBoq}
            onChange={setCustomSectionsBeforeBoq}
            readOnly={!canWrite || !isEditing}
          />,
        );
      case 'technical-details':
        return showOptional('technical-details')
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              <TechnicalDetailsBlock proposal={doc} bomComments={bomComments} />
            </>,
          )
          : null;
      case 'bom':
        return doc.bom.length > 0
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              <BOMGroupedTable
                items={doc.bom}
                comments={bomComments}
                onCommentsChange={(c) => setBomComments(c)}
                collapsed={bomCollapsed}
                setCollapsed={setBomCollapsed}
                allCollapsed={bomAllCollapsed}
                setAllCollapsed={setBomAllCollapsed}
                notesEditable={canWrite && isEditing}
              />
            </>,
          )
          : null;
      case 'commercials':
        return wrapSectionChrome(id, <><Divider /><CommercialsBlock proposal={doc} /></>);
      case 'payment-milestones':
        // Visible Divider in PDF/Share too — print-hide left Commercials jammed against Payment Terms.
        return wrapSectionChrome(id, <><Divider /><PaymentMilestonesBlock /></>);
      case 'account-details':
        return wrapSectionChrome(id, <><Divider /><AccountDetailsBlock /></>);
      case 'warranty':
        return showOptional('warranty')
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              <WarrantyTableBlock proposal={doc} bomComments={bomComments} />
            </>,
          )
          : null;
      case 'delivery-terms':
        return wrapSectionChrome(id, <><Divider /><DeliveryTermsBlock /></>);
      case 'offer-validity':
        return showOptional('offer-validity')
          ? wrapSectionChrome(id, <><Divider /><OfferValidityBlock /></>)
          : null;
      case 'terms-and-conditions':
        return wrapSectionChrome(
          id,
          <>
            <Divider />
            <ListBlock title="Terms & Conditions" items={TERMS_AND_CONDITIONS} />
          </>,
        );
      case 'service-details':
        return showOptional('service-details')
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              <ListBlock title="Service Details" items={SERVICE_DETAILS} />
            </>,
          )
          : null;
      case 'key-points':
        return showOptional('key-points')
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              <ListBlock title="Key Points" items={KEY_POINTS} />
            </>,
          )
          : null;
      case 'exclusions':
        return showOptional('exclusions')
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              <ListBlock title="Exclusions" items={PROPOSAL_EXCLUSIONS} />
            </>,
          )
          : null;
      case 'closing-note':
        return wrapSectionChrome(
          id,
          <>
            <Divider />
            {proposalSkin === 'professional' ? (
              <ProfessionalClosingBlock proposal={doc} />
            ) : (
              <ClosingNoteBlock proposal={doc} />
            )}
          </>,
        );
      case 'subsidy-disclaimer':
        return showOptional('subsidy-disclaimer')
          ? wrapSectionChrome(
            id,
            <>
              <Divider />
              <SectionBlock
                title="Subsidy Disclaimer and Payment Terms"
                content={SUBSIDY_DISCLAIMER_TEXT}
              />
            </>,
          )
          : null;
      default:
        return null;
    }
  };

  const proposalForExport = () => proposalForDoc;

  const currentTextOverrides = () => {
    const merged = rewriteSystemTypeInOverrides(
      captureLiveTextOverrides(),
      crmSystemType !== undefined ? crmSystemType : proposal?.systemType,
    );
    return Object.keys(merged).length > 0 ? merged : undefined;
  };

  const executeExport = async (
    kind: ProposalExportKind,
    proposalOverride?: ProposalData | null,
  ) => {
    const base = proposalOverride ?? proposal;
    // Flush live custom-section DOM so export matches what is on screen.
    const sectionsForExport = normalizeCustomSectionsBeforeBoq(
      customSectionsRef.current?.flush() ?? customSectionsBeforeBoq,
    );
    if (sectionsForExport !== customSectionsBeforeBoq) {
      setCustomSectionsBeforeBoq(sectionsForExport);
    }
    // Flush live Edit DOM (contentEditables) into overrides so DOCX/PPT match
    // the on-screen proposal even if the user exports without clicking Save.
    const overridesForExport = currentTextOverrides();
    if (overridesForExport) {
      liveOverridesRef.current = { ...overridesForExport };
    }
    if (kind === 'pdf') {
      if (!base) return;
      void exportToPdf('proposal-print-root');
      return;
    }
    if (!base) return;
    const p = {
      ...base,
      systemType: crmSystemType !== undefined ? crmSystemType : base.systemType,
    };
    setExporting(kind);
    try {
      if (kind === 'docx') {
        await exportToDocx(
          p,
          bomComments,
          overridesForExport,
          printRef.current ?? undefined,
          includeRoofLayout ? roofLayout : null,
          sectionsForExport,
          includedOptionalSections,
          sectionOrder,
          proposalSkin,
        );
      } else {
        await exportToPpt(p, {
          bomComments,
          textOverrides: overridesForExport,
          container: printRef.current ?? undefined,
          roofLayout: includeRoofLayout ? roofLayout : null,
          customSectionsBeforeBoq: sectionsForExport,
          includedOptionalSections,
          sectionOrder,
          skin: proposalSkin,
        });
      }
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = () => {
    if (!proposal) return;
    preflightSizeOverrideRef.current = null;
    void requestPreflightThenRun({ kind: 'export', exportKind: 'pdf' });
  };

  const handleExportDocx = () => {
    if (!proposalForExport()) return;
    preflightSizeOverrideRef.current = null;
    void requestPreflightThenRun({ kind: 'export', exportKind: 'docx' });
  };

  const handleExportPpt = () => {
    if (!proposalForExport()) return;
    preflightSizeOverrideRef.current = null;
    void requestPreflightThenRun({ kind: 'export', exportKind: 'ppt' });
  };

  const handleOpenShareModal = () => {
    setShareModalOpen(true);
    setShareLink(null);
    setShareError(null);
    setShareLinkCopied(false);
    setShareUsePassword(false);
    setSharePassword('');
    setShareUseCustomValidity(false);
    setShareExpiryDate('');
  };

  const handleCreateShare = async () => {
    if (!canWrite) return;
    const activeCustomer = getActiveCustomer();
    const projectId = activeCustomer?.master?.crmProjectId;
    if (!projectId) {
      setShareError('Link this proposal to a CRM project first (open from Customers).');
      return;
    }
    preflightSizeOverrideRef.current = null;
    await requestPreflightThenRun({ kind: 'share' });
  };

  const executeCreateShare = async () => {
    if (!canWrite) return;
    const activeCustomer = getActiveCustomer();
    const projectId = activeCustomer?.master?.crmProjectId;
    if (!projectId) {
      setShareError('Link this proposal to a CRM project first (open from Customers).');
      return;
    }
    // Clone the proposal DOM so we can strip collapsed BOM sections before saving HTML
    let proposalHtml = '';
    const cache = shareHtmlCacheRef.current;
    const now = Date.now();
    if (cache && now - cache.at < 3000) {
      proposalHtml = cache.html;
    } else if (printRef.current) {
      const clone = printRef.current.cloneNode(true) as HTMLElement;
      // Remove elements marked for print/share hiding (buttons, edit-only controls)
      clone.querySelectorAll('.print-hide').forEach((n) => n.remove());
      // Drop greyed optional sections still visible mid-Edit
      clone.querySelectorAll('.section-edit-excluded').forEach((n) => n.remove());
      // Closing Note image: no residual shadow/bg (same hygiene as PDF)
      clone
        .querySelectorAll<HTMLElement>(
          '.closing-note-hero, img[data-docx-image="closing-solar"], img[data-docx-image="diagram"]',
        )
        .forEach((n) => {
          n.style.setProperty('box-shadow', 'none', 'important');
          n.style.setProperty('-webkit-box-shadow', 'none', 'important');
          n.style.setProperty('background', 'transparent', 'important');
          n.style.setProperty('background-color', 'transparent', 'important');
          n.classList.remove('shadow-sm', 'shadow', 'shadow-md', 'shadow-lg', 'shadow-xl');
        });
      // Bake cover wash into pixels for WhatsApp/Android-safe share HTML
      const { applyCompositedCoverToClone } = await import('../proposal/coverHero');
      await applyCompositedCoverToClone(clone);
      clone.querySelectorAll<HTMLElement>('[data-pdf-cover-client]').forEach((n) => {
        n.style.setProperty('background', '#0d1b3a', 'important');
        n.style.setProperty('background-color', '#0d1b3a', 'important');
      });
      // Ensure BOM notes are visible in the shared HTML (remove Tailwind's `hidden` utility on note paragraphs)
      clone.querySelectorAll<HTMLElement>('tr[data-bom-note] p').forEach((p) => {
        p.classList.remove('hidden');
      });
      proposalHtml = clone.innerHTML;
      shareHtmlCacheRef.current = { at: now, html: proposalHtml };
    }
    if (!proposalHtml.trim()) {
      setShareError('No proposal content to share.');
      return;
    }
    setShareCreating(true);
    setShareError(null);
    try {
      let expiresAt: string | undefined;
      if (shareUseCustomValidity && shareExpiryDate) {
        const d = new Date(shareExpiryDate);
        if (!Number.isNaN(d.getTime())) expiresAt = d.toISOString();
      }
      const data = await createProposalShare({
        projectId,
        proposalHtml,
        refNumber: proposal?.refNumber,
        password: shareUsePassword && sharePassword.trim() ? sharePassword.trim() : undefined,
        expiresAt,
      });
      if (!data?.token) {
        setShareError('Share created but no link was returned. Ensure the backend is deployed with the share API (VITE_API_BASE_URL must point to the CRM backend).');
        return;
      }
      const url = `${window.location.origin}/view/${data.token}`;
      setShareLink(url);
    } catch (err: unknown) {
      setShareError(err instanceof Error ? err.message : 'Failed to create share link');
    } finally {
      setShareCreating(false);
    }
  };

  const handleCopyShareLink = () => {
    if (!shareLink) return;
    navigator.clipboard.writeText(shareLink).then(() => {
      setShareLinkCopied(true);
      setTimeout(() => setShareLinkCopied(false), 2000);
    }).catch(() => {});
  };

  const handlePreflightCancel = () => {
    if (preflightApplying) return;
    preflightPendingRef.current = null;
    preflightSizeOverrideRef.current = null;
    setPreflightOpen(false);
    setPreflightFindings([]);
    setPreflightSystemSizeSource('crm');
  };

  const handlePreflightIgnore = async () => {
    const pending = preflightPendingRef.current;
    if (!pending) {
      handlePreflightCancel();
      return;
    }
    const chosen = resolveSizeOverrideFromChoice();
    if (chosen != null) preflightSizeOverrideRef.current = chosen;
    await runPendingPreflightAction(withPreflightSizeOverride(pending, chosen));
  };

  const handlePreflightToggle = (id: string) => {
    setPreflightSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePreflightSelectAll = () => {
    setPreflightSelectedIds(new Set(preflightFindings.map((f) => f.id)));
  };

  const handlePreflightSelectNone = () => {
    setPreflightSelectedIds(new Set());
  };

  const handlePreflightApplySelected = async () => {
    const pending = preflightPendingRef.current;
    const activeCustomer = getActiveCustomer();
    if (!pending || !activeCustomer) return;

    const sizeChoiceFinding = preflightFindings.find(
      (f) => f.id === 'system_size_mismatch' && f.sizeChoice,
    );
    const selectedFixIds = preflightFindings
      .filter((f) => {
        if (f.id === 'system_size_mismatch' && f.sizeChoice) return true;
        return f.autoFixable && f.autoFixId && preflightSelectedIds.has(f.id);
      })
      .map((f) => f.autoFixId!)
      .filter(Boolean) as PreflightAutoFixId[];

    if (selectedFixIds.length === 0 && !sizeChoiceFinding) return;

    setPreflightApplying(true);
    setSyncError(null);
    try {
      const asm = collectProposalAssembly(activeCustomer);
      const sheetItems = (asm?.sheet?.items ?? activeCustomer.costing?.items ?? []).map((r) => ({
        category: r.category,
        itemName: r.itemName,
        quantity: r.quantity,
        gstPercent: r.gstPercent ?? '',
        specification: 'specification' in r ? String((r as LineItem).specification ?? '') : '',
        unitCost: 'unitCost' in r ? String((r as LineItem).unitCost ?? '0') : '0',
      }));
      const roiInputs = asm?.roi?.inputs ?? activeCustomer.roi?.result?.inputs ?? null;
      const chosenKw = resolveSizeOverrideFromChoice();

      const applied = applyPreflightFixes({
        selectedFixIds,
        sheetItems,
        sheetSystemSizeKw: asm?.sheet?.systemSizeKw ?? activeCustomer.costing?.systemSizeKw ?? null,
        fallbackPanelWattage: activeCustomer.master?.panelWattage ?? null,
        systemSizeSource: preflightSystemSizeSource,
        crmSystemSizeKw: sizeChoiceFinding?.sizeChoice?.crmKw ?? activeCustomer.master?.systemSizeKw,
        lifecycleDerivedKw: sizeChoiceFinding?.sizeChoice?.lifecycleKw ?? null,
        roi: roiInputs
          ? {
              systemSizeKw: Number(roiInputs.systemSizeKw),
              tariff: Number(roiInputs.tariff),
              generationFactor: Number(roiInputs.generationFactor),
              escalationPercent: Number(roiInputs.escalationPercent ?? 5),
              projectCost: Number(roiInputs.projectCost ?? 0),
              subsidyEligible: !!roiInputs.subsidyEligible,
              subsidyAmount: roiInputs.subsidyAmount,
            }
          : null,
      });

      if (applied.proposalSystemSizeKw != null) {
        preflightSizeOverrideRef.current = applied.proposalSystemSizeKw;
      } else if (chosenKw != null) {
        preflightSizeOverrideRef.current = chosenKw;
      }

      // Push capacity onto the live proposal document immediately (cover, exec summary,
      // SYSTEM CAPACITY, financial benefits, scope/commercials) — not only ROI store.
      const livePatched = await applySystemSizeOverrideToLiveProposal(
        preflightSizeOverrideRef.current,
      );

      const now = new Date().toISOString();
      const patch: {
        costing?: CostingArtifact | null;
        roi?: RoiArtifact | null;
      } = {};

      if (applied.costingChanged) {
        const lineItems: LineItem[] = applied.sheetItems.map((r) => ({
          category: (r.category as Category) || 'others',
          itemName: r.itemName,
          specification: r.specification ?? '',
          quantity: r.quantity,
          unitCost: r.unitCost ?? '0',
          gstPercent: r.gstPercent,
        }));
        const margin =
          asm?.sheet?.marginPercent ?? activeCustomer.costing?.marginPercent ?? 15;
        const showGst = asm?.sheet?.showGst ?? activeCustomer.costing?.showGst ?? true;
        const sizeKw =
          applied.sheetSystemSizeKw != null && applied.sheetSystemSizeKw > 0
            ? applied.sheetSystemSizeKw
            : deriveSystemSizeKw(lineItems, {
                fallbackPanelWattage: activeCustomer.master?.panelWattage ?? null,
              });
        patch.costing = {
          sheetName:
            asm?.sheet?.name ??
            activeCustomer.costing?.sheetName ??
            `${activeCustomer.master.name} — Costing`,
          savedAt: now,
          items: lineItems,
          showGst,
          marginPercent: margin,
          grandTotal: sheetGrandTotal(lineItems, showGst, margin),
          totalGst: sheetTotalGst(lineItems, margin),
          systemSizeKw: sizeKw,
        };
      }

      if (applied.roiChanged && applied.roi && (asm?.roi || activeCustomer.roi?.result)) {
        const base = (asm?.roi ?? activeCustomer.roi!.result) as ROIResult;
        patch.roi = {
          savedAt: now,
          result: {
            ...base,
            inputs: {
              ...base.inputs,
              systemSizeKw: applied.roi.systemSizeKw,
              tariff: applied.roi.tariff,
              generationFactor: applied.roi.generationFactor,
              subsidyEligible: applied.roi.subsidyEligible,
              subsidyAmount: applied.roi.subsidyAmount,
            },
          } as any,
        };
      }

      if (patch.costing || patch.roi) {
        const result = await saveProjectArtifacts(
          activeCustomer.id,
          patch,
          PIPELINE_MARK_SYNCED,
        );
        if (!result.ok) {
          setSyncError(result.errorMessage ?? 'Server sync failed while applying pre-flight fixes');
        }
      }

      let latest = getActiveCustomer() ?? activeCustomer;
      latest = await hydrateArtifactsForPreflight(latest);
      const includeRoof =
        pending.kind === 'generate'
          ? pending.options.includeRoofLayout
          : includeRoofLayout || !!latest.proposal?.includeRoofLayout;
      const snapshotSource = livePatched ?? proposal;
      const ctx = buildPreflightContext(latest, {
        includeRoofLayout: includeRoof,
        proposalSnapshot:
          pending.kind === 'generate'
            ? null
            : snapshotSource
              ? {
                  sheet: snapshotSource.sheet,
                  bom: snapshotSource.bom,
                  roi: snapshotSource.roi,
                }
              : null,
      });
      const overridden = withPreflightSizeOverride(
        pending,
        preflightSizeOverrideRef.current,
      );
      if (!ctx) {
        await runPendingPreflightAction(overridden);
        return;
      }
      const next = runProposalPreflight({
        ...ctx,
        suppressSizeMismatch: preflightSizeOverrideRef.current != null,
      });
      if (next.findings.length === 0) {
        await runPendingPreflightAction(overridden);
        return;
      }
      setPreflightFindings(next.findings);
      setPreflightSelectedIds(new Set(next.findings.map((f) => f.id)));
    } finally {
      setPreflightApplying(false);
    }
  };

  const renderToolbar = () => (
    <ProposalToolbar
      canWrite={canWrite}
      isEditing={isEditing}
      saveStatus={saveStatus}
      exporting={exporting}
      onEdit={handleStartEdit}
      onCancel={handleCancelEdit}
      onExportPdf={handleExportPdf}
      onExportDocx={handleExportDocx}
      onExportPpt={handleExportPpt}
      onShare={handleOpenShareModal}
      onRegenerate={handleRegenerate}
      onSave={() => void handleSave()}
      onSaveAndClose={() => void handleSaveAndClose()}
      proposalSkin={proposalSkin}
      onProposalSkinChange={handleProposalSkinChange}
    />
  );

  return (
    <div>
      {syncError && (
        <AlertCard
          variant="warning"
          title="Saved on this device"
          message={syncError}
          className="mb-4"
        />
      )}
      <div className={`print-hide pe-proposal-page ${pageShell}`}>
        <div className={pageBanner}>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Proposal</h1>
            <p className="mt-1 text-sm text-white/85">
              {proposal ? `Ref: ${proposal.refNumber}` : 'Generate a full proposal from your Costing Sheet, BOM & ROI data'}
            </p>
          </div>
        </div>
        {proposal && (
          <div className="print-hide border-b border-slate-200 bg-white dark:border-white/10 dark:bg-[#14141C] px-4 sm:px-6 md:px-8 py-2.5">
            {renderToolbar()}
            <ActiveCustomerBanner className="mt-2.5 mb-0" />
          </div>
        )}

        <div className={`${proposal ? 'px-0 sm:px-6 md:px-8 py-3 sm:py-8' : 'px-4 sm:px-6 md:px-8 py-6 sm:py-8'}`}>
          {!proposal ? (
            // key = activeCustomerId forces a full remount whenever the active
            // customer changes, ensuring useState initialises from the new customer.
            <CustomerForm
              key={activeCustomerId ?? 'no-customer'}
              onGenerate={handleGenerate}
              canGenerate={canWrite}
            />
          ) : (
            <div
              ref={printRef}
              id="proposal-print-root"
              data-proposal-skin={proposalSkin}
              className={`bg-white rounded-none sm:rounded-2xl border shadow-sm min-w-0 max-w-full overflow-hidden print:overflow-visible transition-all ${
                isEditing
                  ? 'border-amber-300 ring-2 ring-amber-200'
                  : 'border-primary-100'
              }`}
            >
              {/* Edit mode banner */}
              {isEditing && (
                <div className="print-hide bg-amber-50 border-b border-amber-200 px-5 py-2.5 flex flex-col gap-2 text-amber-800 text-[11px] sm:text-xs font-medium">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="flex-shrink-0">✏️</span>
                      <span>
                        Edit mode — edit blue-outlined text. <strong className="text-indigo-800">Indigo</strong> bars are required sections; <strong className="text-amber-800">amber</strong> bars are optional (Include). Hover a bar for tips; use <strong>↑ / ↓</strong> to reorder. Cover and Executive Summary stay first. Click <strong>Save</strong> when done, or <strong>Cancel</strong> to leave without saving.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="flex-shrink-0 self-stretch sm:self-center min-h-[44px] sm:min-h-0 rounded-lg border border-amber-300 bg-white px-3 py-2 sm:py-1.5 text-xs sm:text-[10px] font-bold uppercase tracking-wide text-amber-900 hover:bg-amber-100 active:bg-amber-200 touch-manipulation"
                      onClick={handleResetSections}
                    >
                      Reset sections
                    </button>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-amber-700">
                    Text, include, and order changes apply to exports after Save; AI Roof Layout include and custom-section editors keep their own controls.
                  </p>
                </div>
              )}
              {/*
                Page 1 PDF wrapper (see PROPOSAL_PRINT_CSS):
                Classic — cover + contact strip, centred sheet.
                Professional — cover + contact + Executive Summary in one continuous flow.
              */}
              <div
                data-pdf-section="cover-first-page"
                data-proposal-skin={proposalSkin === 'professional' ? 'professional' : undefined}
                className="pdf-cover-first-page"
              >
                {proposalSkin === 'professional' ? (
                  <ProfessionalCoverBlock proposal={proposalForDoc ?? proposal} />
                ) : (
                  <ProposalCoverBlock proposal={proposalForDoc ?? proposal} />
                )}

                {/* Compact contact strip */}
                <div
                  data-pdf-section="contact-strip"
                  className={
                    proposalSkin === 'professional'
                      ? 'px-3 sm:px-6 md:px-8 py-2.5 border-b text-[10px] sm:text-xs flex flex-col sm:flex-row flex-wrap gap-x-3 gap-y-1 justify-between min-w-0'
                      : 'px-3 sm:px-6 md:px-8 py-2.5 border-b border-primary-100 bg-slate-50 text-[10px] sm:text-xs text-secondary-600 flex flex-col sm:flex-row flex-wrap gap-x-3 gap-y-1 justify-between min-w-0'
                  }
                  style={
                    proposalSkin === 'professional'
                      ? {
                          backgroundColor: PRO_NAVY,
                          borderColor: 'rgba(253,184,19,0.35)',
                          color: 'rgba(255,255,255,0.92)',
                        }
                      : undefined
                  }
                >
                  <span className="min-w-0 break-words">
                    {getCompanyContextSync().brandName} · {getCompanyContextSync().city} · GST{' '}
                    {getCompanyContextSync().gstin}
                  </span>
                  <span className="min-w-0 break-all sm:break-words">
                    {getCompanyContextSync().phone} · {getCompanyContextSync().email} ·{' '}
                    {getCompanyContextSync().website}
                  </span>
                </div>

                {proposalSkin === 'professional' && (
                  <div
                    data-pdf-section="pro-first-page-exec"
                    className="pro-first-page-exec px-3 sm:px-6 md:px-8 pt-6 sm:pt-7 pb-5 sm:pb-6 bg-white"
                  >
                    <ProfessionalExecutiveSummaryBlock proposal={proposalForDoc ?? proposal} />
                  </div>
                )}
              </div>

              {/* Document body: each tagged section is its own contentEditable while editing.
                  Do NOT put contentEditable on these wrappers — React + parent editing host
                  was snapping typed text back to the pre-edit copy on every Save re-render. */}
              <div className="px-3 sm:px-6 md:px-8 py-6 sm:py-8 min-w-0">
                <ProposalEditingContext.Provider value={canWrite && isEditing}>
                <ProposalTextOverridesContext.Provider key={docRevision} value={displayTextOverrides}>
                <div
                  ref={docBodyTopRef}
                  onInput={handleEditableInput}
                >
                {/* Saved-to-customer confirmation */}
                {savedToCustomer && (
                  <div className="print-hide mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-xs text-emerald-700">
                      <strong>✓ All 4 artifacts saved</strong> under <strong>{savedToCustomer}</strong> — Costing Sheet, BOM, ROI &amp; Proposal are now in the customer record.
                    </p>
                    {(() => {
                      const ac = getActiveCustomer();
                      return ac ? (
                        <Link to={`/customers/${ac.id}`} className="text-xs text-emerald-700 hover:text-emerald-900 font-semibold border border-emerald-300 hover:bg-emerald-100 px-3 py-1 rounded-lg transition-colors whitespace-nowrap">
                          View Customer →
                        </Link>
                      ) : null;
                    })()}
                  </div>
                )}

                {proposalSkin !== 'professional' && (
                  <>
                    <Divider />
                    <ExecutiveSummaryBlock proposal={proposalForDoc ?? proposal} />
                  </>
                )}
                {canWrite && (
                  <div
                    className={`print-hide mb-6 rounded-xl px-4 py-3 space-y-2 border ${
                      roofLayoutAvailability === 'ready'
                        ? 'border-teal-200 bg-teal-50'
                        : roofLayoutAvailability === 'checking'
                          ? 'border-slate-200 bg-slate-50'
                          : 'border-amber-200 bg-amber-50'
                    }`}
                  >
                    {roofLayoutAvailability === 'checking' && (
                      <p className="text-xs text-slate-600 flex items-center gap-2">
                        <span className="w-3 h-3 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin" />
                        Checking for a saved AI Roof Layout on this project…
                      </p>
                    )}
                    {roofLayoutAvailability === 'ready' && (
                      <p className="text-xs text-teal-800 font-medium flex items-start gap-2">
                        <span className="text-base leading-none">✓</span>
                        <span>{roofLayoutAvailabilityMessage('ready')}</span>
                      </p>
                    )}
                    {(roofLayoutAvailability === 'not_saved_yet' ||
                      roofLayoutAvailability === 'no_crm_project') && (
                      <p className="text-xs text-amber-900 font-medium flex items-start gap-2">
                        <span className="text-base leading-none">⚠</span>
                        <span>
                          {roofLayoutAvailabilityMessage(roofLayoutAvailability)}
                        </span>
                      </p>
                    )}
                    {roofLayoutError && includeRoofLayout && !roofLayout && !roofLayoutLoading && (
                      <p className="text-xs text-amber-900 bg-amber-100/80 border border-amber-300 rounded-lg px-3 py-2">
                        {roofLayoutError}
                      </p>
                    )}
                    <label
                      className={`flex items-start gap-2 text-xs cursor-pointer ${
                        roofLayoutAvailability === 'not_saved_yet' ||
                        roofLayoutAvailability === 'no_crm_project'
                          ? 'text-amber-900'
                          : 'text-teal-900'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-teal-400 text-teal-700 focus:ring-teal-500 disabled:opacity-50"
                        checked={includeRoofLayout}
                        disabled={
                          roofLayoutToggleBusy ||
                          roofLayoutLoading ||
                          roofLayoutAvailability === 'checking' ||
                          roofLayoutAvailability === 'no_crm_project'
                        }
                        onChange={(e) => void handleIncludeRoofLayoutChange(e.target.checked)}
                      />
                      <span>
                        <span className="font-semibold">Include AI Roof Layout in this proposal</span>
                        <span className="block text-[10px] opacity-90 mt-0.5 font-normal">
                          Requires a layout saved from AI Roof Layout (Save to Proposal). This does not regenerate the whole proposal.
                        </span>
                      </span>
                    </label>
                    <p className="text-[10px] pl-6 opacity-90">
                      <Link
                        to="/ai-layout"
                        className="font-semibold underline hover:opacity-80"
                      >
                        Open AI Roof Layout
                      </Link>
                      {roofLayoutAvailability === 'not_saved_yet'
                        ? ' → generate the map, place panels, then Save to Proposal. Return here and enable the checkbox.'
                        : roofLayoutAvailability === 'no_crm_project'
                          ? ' — available after this customer is linked to a CRM project.'
                          : ' to update the saved image before exporting PDF/DOCX.'}
                    </p>
                  </div>
                )}
                </div>
                <div
                  ref={docBodyBottomRef}
                  onInput={handleEditableInput}
                >
                  {orderedSectionIds.map((id) => (
                    <div key={id}>
                      {renderOrderedSection(id)}
                    </div>
                  ))}
                </div>
                </ProposalTextOverridesContext.Provider>
                </ProposalEditingContext.Provider>
              </div>
            </div>
          )}
        </div>
        {proposal && (
          <div className="print-hide border-t border-slate-200 bg-white dark:border-white/10 dark:bg-[#14141C] px-4 sm:px-6 md:px-8 py-2.5">
            <p className="text-[10px] sm:text-xs text-secondary-400 mb-2.5">
              Generated {new Date(proposal.generatedAt).toLocaleString('en-IN')} · {proposal.refNumber}
              {savedToCustomer && saveStatus === 'saved' && (
                <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-300">
                  Saved to {savedToCustomer}
                </span>
              )}
            </p>
            {renderToolbar()}
          </div>
        )}
      </div>

      
      <ProposalShareModal
        open={shareModalOpen}
        shareLink={shareLink}
        shareCreating={shareCreating}
        shareError={shareError}
        shareUsePassword={shareUsePassword}
        sharePassword={sharePassword}
        shareUseCustomValidity={shareUseCustomValidity}
        shareExpiryDate={shareExpiryDate}
        shareLinkCopied={shareLinkCopied}
        onClose={() => setShareModalOpen(false)}
        onUsePasswordChange={setShareUsePassword}
        onPasswordChange={setSharePassword}
        onUseCustomValidityChange={setShareUseCustomValidity}
        onExpiryDateChange={setShareExpiryDate}
        onCreateShare={handleCreateShare}
        onCopyLink={handleCopyShareLink}
      />
      <PreFlightModal
        open={preflightOpen}
        actionLabel={preflightActionLabel}
        findings={preflightFindings}
        selectedIds={preflightSelectedIds}
        systemSizeSource={preflightSystemSizeSource}
        applying={preflightApplying}
        onToggle={handlePreflightToggle}
        onSelectAll={handlePreflightSelectAll}
        onSelectNone={handlePreflightSelectNone}
        onSystemSizeSourceChange={setPreflightSystemSizeSource}
        onApplySelected={handlePreflightApplySelected}
        onIgnoreAndProceed={handlePreflightIgnore}
        onCancel={handlePreflightCancel}
      />
    </div>
  );
}
