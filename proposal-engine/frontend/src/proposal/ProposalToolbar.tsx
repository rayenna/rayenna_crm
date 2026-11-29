import {
  toolbarBtn,
  toolbarBtnCancel,
  toolbarBtnEdit,
  toolbarBtnExportDocx,
  toolbarBtnExportPdf,
  toolbarBtnExportPpt,
  toolbarBtnNavy,
  toolbarBtnPrimary,
  toolbarBtnRegenerate,
  toolbarBtnShare,
} from '../components/ui/chrome';

import type { ProposalSkin } from './proposalSkin';

export type ProposalExportKind = 'pdf' | 'docx' | 'ppt';
export type ProposalSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface ProposalToolbarProps {
  canWrite: boolean;
  isEditing: boolean;
  saveStatus: ProposalSaveStatus;
  exporting: ProposalExportKind | null;
  busy?: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onExportPdf: () => void;
  onExportDocx: () => void;
  onExportPpt: () => void;
  onShare?: () => void;
  onRegenerate: () => void;
  onSave: () => void;
  onSaveAndClose: () => void;
  /** Classic (default) vs Professional brochure skin — Preview / PDF / Share. */
  proposalSkin?: ProposalSkin;
  onProposalSkinChange?: (skin: ProposalSkin) => void;
}

function Spinner({ light }: { light?: boolean }) {
  return (
    <span
      className={`w-3 h-3 border-2 rounded-full animate-spin ${
        light ? 'border-white/30 border-t-white' : 'border-slate-300 border-t-slate-700'
      }`}
    />
  );
}

type ActionVariant =
  | 'edit'
  | 'cancel'
  | 'share'
  | 'regenerate'
  | 'primary'
  | 'navy'
  | 'success'
  | 'danger'
  | 'export-pdf'
  | 'export-docx'
  | 'export-ppt';

function Action({
  label,
  title,
  onClick,
  disabled,
  busy,
  variant = 'cancel',
  /** Keep focus in contentEditable so click does not blur/wipe before Save reads the DOM. */
  preserveEditorFocus,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: ActionVariant;
  preserveEditorFocus?: boolean;
}) {
  const cls =
    variant === 'edit'
      ? toolbarBtnEdit
      : variant === 'cancel'
        ? toolbarBtnCancel
        : variant === 'share'
          ? toolbarBtnShare
          : variant === 'regenerate'
            ? toolbarBtnRegenerate
            : variant === 'primary'
              ? toolbarBtnPrimary
              : variant === 'navy'
                ? toolbarBtnNavy
                : variant === 'success'
                  ? `${toolbarBtn} bg-emerald-600 hover:bg-emerald-700 text-white border border-transparent shadow-sm`
                  : variant === 'danger'
                    ? `${toolbarBtn} bg-red-600 hover:bg-red-700 text-white border border-transparent shadow-sm`
                    : variant === 'export-pdf'
                      ? toolbarBtnExportPdf
                      : variant === 'export-docx'
                        ? toolbarBtnExportDocx
                        : variant === 'export-ppt'
                          ? toolbarBtnExportPpt
                          : toolbarBtnCancel;
  const spinnerLight =
    variant === 'edit' ||
    variant === 'share' ||
    variant === 'regenerate' ||
    variant === 'primary' ||
    variant === 'navy' ||
    variant === 'success' ||
    variant === 'danger' ||
    variant === 'export-pdf' ||
    variant === 'export-docx' ||
    variant === 'export-ppt';
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseDown={preserveEditorFocus ? (e) => e.preventDefault() : undefined}
      disabled={disabled}
      title={title}
      className={cls}
    >
      {busy ? <Spinner light={spinnerLight} /> : null}
      {label}
    </button>
  );
}

/**
 * Single compact action bar used at the top and bottom of the Proposal page.
 * Same buttons, same order, same chrome on every breakpoint.
 */
export function ProposalToolbar({
  canWrite,
  isEditing,
  saveStatus,
  exporting,
  busy,
  onEdit,
  onCancel,
  onExportPdf,
  onExportDocx,
  onExportPpt,
  onShare,
  onRegenerate,
  onSave,
  onSaveAndClose,
  proposalSkin = 'classic',
  onProposalSkinChange,
}: ProposalToolbarProps) {
  const locked = busy || saveStatus === 'saving' || !!exporting;
  const saveVariant: ActionVariant =
    saveStatus === 'saved' ? 'success' : saveStatus === 'error' ? 'danger' : 'primary';
  const saveLabel =
    saveStatus === 'saving'
      ? 'Saving'
      : saveStatus === 'saved'
        ? 'Saved'
        : saveStatus === 'error'
          ? 'Sync failed'
          : 'Save';

  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      {canWrite &&
        (isEditing ? (
          <Action
            label="Cancel"
            title="Leave edit mode without saving"
            onClick={onCancel}
            disabled={saveStatus === 'saving'}
            variant="cancel"
          />
        ) : (
          <Action label="Edit" title="Edit proposal" onClick={onEdit} variant="edit" />
        ))}

      {onProposalSkinChange && (
        <div
          className="inline-flex items-center gap-1.5 min-w-0"
          title="Two proposal output looks: Classic (standard letter) or Professional (brochure). Same content — Preview, PDF, Word, PowerPoint, and Share all use the selected look. Saves with this project on Save."
        >
          <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-white/55 pl-0.5">
            Look
          </span>
          <div
            className={`inline-flex items-center rounded-xl border-2 p-0.5 transition-shadow touch-manipulation ${
              proposalSkin === 'professional'
                ? 'border-amber-400 bg-amber-50/90 dark:bg-amber-400/10 shadow-[0_0_0_3px_rgba(253,184,19,0.35),0_0_22px_rgba(253,184,19,0.55)]'
                : 'border-sky-400 bg-sky-50/90 dark:border-sky-300/80 dark:bg-sky-400/10 shadow-[0_0_0_3px_rgba(56,189,248,0.28),0_0_22px_rgba(56,189,248,0.5)]'
            }`}
            role="group"
            aria-label="Proposal output look: Classic or Professional"
          >
            <button
              type="button"
              disabled={locked}
              onClick={() => onProposalSkinChange('classic')}
              aria-pressed={proposalSkin === 'classic'}
              title="Classic — standard Rayenna proposal letter layout. Use for most customer PDFs and Word exports."
              className={`min-h-[44px] px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold uppercase tracking-wide rounded-lg transition-all touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-sky-400 ${
                proposalSkin === 'classic'
                  ? 'bg-[#0A1445] text-white shadow-md ring-1 ring-white/30'
                  : 'text-slate-600 dark:text-white/70 hover:bg-white dark:hover:bg-white/10 hover:text-[#0A1445] dark:hover:text-white'
              }`}
            >
              Classic
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => onProposalSkinChange('professional')}
              aria-pressed={proposalSkin === 'professional'}
              title="Professional — brochure-style navy/gold layout with brand photos. Same proposal data; stronger visual presentation for Preview, PDF, PPT, and Share."
              className={`min-h-[44px] px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold uppercase tracking-wide rounded-lg transition-all touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-amber-400 ${
                proposalSkin === 'professional'
                  ? 'bg-[#FDB813] text-[#0A1445] shadow-md ring-1 ring-[#0A1445]/15'
                  : 'text-slate-600 dark:text-white/70 hover:bg-white dark:hover:bg-white/10 hover:text-[#0A1445] dark:hover:text-white'
              }`}
            >
              Professional
            </button>
          </div>
        </div>
      )}

      <Action
        label="PDF"
        title="Export as PDF"
        onClick={onExportPdf}
        disabled={locked}
        busy={exporting === 'pdf'}
        variant="export-pdf"
      />
      <Action
        label="DOCX"
        title="Export as Word"
        onClick={onExportDocx}
        disabled={locked}
        busy={exporting === 'docx'}
        variant="export-docx"
      />
      <Action
        label="PPT"
        title="Export as PowerPoint"
        onClick={onExportPpt}
        disabled={locked}
        busy={exporting === 'ppt'}
        variant="export-ppt"
      />

      {canWrite && onShare && (
        <Action
          label="Share"
          title="Share as link"
          onClick={onShare}
          disabled={locked}
          variant="share"
        />
      )}

      {canWrite && (
        <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
          <Action
            label="Regenerate"
            title="Rebuild proposal from Costing, BOM, and ROI (keeps custom sections on this page)"
            onClick={onRegenerate}
            disabled={locked}
            variant="regenerate"
          />
          <Action
            label={saveLabel}
            title="Save proposal"
            onClick={onSave}
            disabled={locked}
            busy={saveStatus === 'saving'}
            variant={saveVariant}
            preserveEditorFocus
          />
          <Action
            label="Save & Close"
            title="Save and return to the project"
            onClick={onSaveAndClose}
            disabled={locked}
            variant="navy"
            preserveEditorFocus
          />
        </div>
      )}
    </div>
  );
}
