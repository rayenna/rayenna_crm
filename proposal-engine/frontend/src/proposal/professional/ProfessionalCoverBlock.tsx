import type { ProposalData } from '../types';
import { proposalForHeading } from '../systemTypeLabel';
import { BRAND_KIT, PRO_GOLD, PRO_NAVY, PRO_NAVY_DEEP } from '../proposalSkin';

function displayCapacityKw(p: ProposalData): number {
  if ((p.roi?.inputs.systemSizeKw ?? 0) > 0) return Number(p.roi!.inputs.systemSizeKw);
  if ((p.systemSizeKw ?? 0) > 0) return Number(p.systemSizeKw);
  if ((p.roiAutofill?.systemSizeKw ?? 0) > 0) return Number(p.roiAutofill!.systemSizeKw);
  return 0;
}

/**
 * Professional cover — mobile-first.
 * Phone: stacked copy + static in-flow photo (no absolute — prevents overflow bleed).
 * md+: side-by-side; photo fills a stretched frame.
 * Print: fixed frame height in PROPOSAL_PRINT_CSS.
 */
export function ProfessionalCoverBlock({ proposal }: { proposal: ProposalData }) {
  const sizeKw = proposal.systemSizeKw || displayCapacityKw(proposal);
  const dateStr = new Date(proposal.generatedAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const heading = proposalForHeading(sizeKw, proposal.systemType);

  return (
    <div
      className="pro-cover relative mb-0 pdf-section pdf-cover-page overflow-hidden border-b max-w-full"
      data-pdf-section="cover"
      data-proposal-skin="professional"
      style={{
        borderColor: 'rgba(253,184,19,0.35)',
        background: `linear-gradient(155deg, ${PRO_NAVY} 0%, #0c1854 48%, ${PRO_NAVY_DEEP} 100%)`,
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.12] print:opacity-[0.08]"
        aria-hidden
        style={{
          backgroundImage:
            'radial-gradient(ellipse 70% 50% at 12% 0%, rgba(253,184,19,0.35), transparent 55%), repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0 1px, transparent 1px 10px)',
        }}
      />

      <div className="pro-cover-row relative z-10 flex flex-col md:flex-row md:items-stretch min-w-0 max-w-full">
        <div
          className="pro-cover-copy relative z-10 flex-1 min-w-0 max-w-full px-4 sm:px-6 md:px-7 py-5 sm:py-7 md:py-8 text-white"
          style={{
            background: `linear-gradient(180deg, rgba(10,20,69,0.15) 0%, rgba(7,14,46,0.45) 100%)`,
          }}
        >
          <div
            className="mb-4 h-0.5 w-12 rounded-full"
            style={{ background: `linear-gradient(90deg, ${PRO_GOLD}, transparent)` }}
            aria-hidden
          />

          <div className="flex items-center gap-3 min-w-0 mb-4">
            <div className="bg-white rounded-xl p-2 flex-shrink-0 leading-none">
              <img
                data-docx-image="logo"
                src="/rayenna_logo.jpg"
                alt="Rayenna Energy"
                className="h-12 sm:h-14 w-auto object-contain"
                style={{ maxWidth: '140px' }}
              />
            </div>
            <div className="min-w-0">
              <p className="font-extrabold text-sm sm:text-base tracking-tight leading-snug">
                Rayenna Energy Private Limited
              </p>
              <p className="text-white/90 text-[10px] mt-0.5 leading-snug">
                The Responsible Energy Company
              </p>
              <p className="text-white/80 text-[10px] leading-snug break-all">www.rayennaenergy.com</p>
              <p className="text-white/80 text-[10px] leading-snug">+91 7907 369 304</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 max-w-xl">
            <div className="min-w-0 text-left">
              <p
                className="text-[10px] uppercase tracking-[0.18em] font-bold mb-1"
                style={{ color: PRO_GOLD }}
              >
                Reference
              </p>
              <p className="font-mono text-xs sm:text-sm font-semibold break-all leading-snug">
                {proposal.refNumber}
              </p>
            </div>
            <div className="min-w-0 text-left">
              <p
                className="text-[10px] uppercase tracking-[0.18em] font-bold mb-1"
                style={{ color: PRO_GOLD }}
              >
                Date
              </p>
              <p className="text-sm font-medium leading-snug">{dateStr}</p>
            </div>
          </div>

          <p
            className="text-xs font-bold uppercase tracking-[0.22em] mb-2"
            style={{ color: PRO_GOLD }}
          >
            Solar proposal
          </p>
          <h2 className="text-xl sm:text-2xl md:text-[1.7rem] font-extrabold leading-tight mb-4 break-words">
            {heading}
          </h2>

          {/* Mobile: client full-width, then kW; sm+: row */}
          <div className="flex flex-col xs:flex-col sm:flex-row sm:items-stretch gap-3">
            <div
              data-pdf-cover-client
              className="flex-1 min-w-0 max-w-full rounded-xl border px-3.5 py-3"
              style={{
                background: `linear-gradient(145deg, ${PRO_NAVY_DEEP} 0%, #0a1445 100%)`,
                borderColor: 'rgba(255,255,255,0.35)',
                borderLeft: `3px solid ${PRO_GOLD}`,
              }}
            >
              <p
                className="text-[10px] font-bold uppercase tracking-widest mb-1"
                style={{ color: PRO_GOLD }}
              >
                Client
              </p>
              <p className="font-extrabold text-base sm:text-xl leading-snug text-white break-words">
                {proposal.customer.customerName || 'Valued Customer'}
              </p>
              {proposal.customer.location && (
                <p className="text-white text-sm mt-1.5 leading-snug break-words">
                  {proposal.customer.location}
                </p>
              )}
              {(proposal.projectNumber != null || proposal.customerNumber) && (
                <p className="text-white/90 text-[11px] font-mono mt-2 break-all">
                  {proposal.projectNumber != null ? `Project #${proposal.projectNumber}` : ''}
                  {proposal.projectNumber != null && proposal.customerNumber ? ' · ' : ''}
                  {proposal.customerNumber ? `Customer #${proposal.customerNumber}` : ''}
                </p>
              )}
            </div>

            {sizeKw > 0 && (
              <div
                className="flex-shrink-0 w-[4.75rem] h-[4.75rem] sm:w-24 sm:h-24 rounded-full flex flex-col items-center justify-center border-[3px] self-center"
                style={{
                  borderColor: PRO_GOLD,
                  background: `radial-gradient(circle at 32% 28%, #ffe08a 0%, ${PRO_GOLD} 42%, #d97706 100%)`,
                }}
              >
                <span
                  className="text-xl sm:text-[1.65rem] font-black leading-none tabular-nums"
                  style={{ color: PRO_NAVY }}
                >
                  {Number.isInteger(sizeKw) ? sizeKw : sizeKw.toFixed(1)}
                </span>
                <span
                  className="text-[10px] font-extrabold uppercase tracking-wider mt-0.5"
                  style={{ color: PRO_NAVY }}
                >
                  kW
                </span>
              </div>
            )}
          </div>
        </div>

        {/*
          Mobile: in-flow static photo (fixed height) — absolute fill bleeds past the card on iOS.
          md+: stretch with absolute fill inside the frame.
        */}
        <div className="pro-cover-art w-full md:w-[38%] lg:w-[40%] flex-shrink-0 min-w-0 max-w-full box-border px-4 pb-4 pt-1 md:p-4 md:pl-2 md:self-stretch md:flex">
          <div
            className="pro-cover-art-frame relative w-full max-w-full min-w-0 overflow-hidden rounded-xl border h-[190px] sm:h-[210px] md:h-auto md:min-h-0 md:flex-1 md:self-stretch"
            style={{
              borderColor: 'rgba(253,184,19,0.45)',
              background: PRO_NAVY_DEEP,
            }}
          >
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-1 z-[1]"
              style={{ background: `linear-gradient(90deg, transparent, ${PRO_GOLD}, transparent)` }}
              aria-hidden
            />
            <img
              data-docx-image="cover-hero"
              data-pro-photo="cover"
              src={BRAND_KIT.coverPhoto}
              alt=""
              aria-hidden
              className="pro-cover-photo block w-full max-w-full h-full object-cover object-[center_30%] md:absolute md:inset-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
