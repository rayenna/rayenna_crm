import type { ProposalData } from '../types';
import { OverriddenParagraph } from '../ProposalDocumentBlocks';
import { fmtINR } from '../format';
import {
  systemTypeArticle,
  systemTypeCapacityChip,
  systemTypeHeadingTerm,
} from '../systemTypeLabel';
import { PRO_GOLD, PRO_NAVY, PRO_NAVY_DEEP } from '../proposalSkin';
import { ProfessionalHeading } from './ProfessionalHeading';

/**
 * Professional Executive Summary — same edit keys / numbers as Classic;
 * restore the heading, then navy greeting + gold-accent KPI tiles.
 */
export function ProfessionalExecutiveSummaryBlock({ proposal }: { proposal: ProposalData }) {
  const sz =
    (proposal.roi?.inputs.systemSizeKw ?? 0) > 0
      ? proposal.roi!.inputs.systemSizeKw
      : proposal.systemSizeKw || proposal.roiAutofill?.systemSizeKw || 0;
  const cost = proposal.roiAutofill?.grandTotal ?? proposal.roi?.inputs.projectCost ?? 0;
  const pb = proposal.roi?.paybackYears;
  const sav = proposal.roi?.totalSavings25Years;
  const name = proposal.customer.customerName || 'Valued Customer';
  const loc = proposal.customer.location;
  const typeTerm = systemTypeHeadingTerm(proposal.systemType);

  const highlights = [
    ...(sz > 0
      ? [{ icon: '☀️', label: 'System Capacity', value: systemTypeCapacityChip(sz, proposal.systemType) }]
      : []),
    ...(cost > 0 ? [{ icon: '💼', label: 'Project Investment', value: fmtINR(cost) }] : []),
    ...(pb ? [{ icon: '⏱️', label: 'Payback Period', value: `~${pb.toFixed(1)} years` }] : []),
    ...(sav ? [{ icon: '📈', label: '25-Year Savings', value: fmtINR(sav) }] : []),
  ];

  return (
    <div className="mb-0 pdf-section" data-proposal-skin="professional">
      <div className="mb-5">
        <ProfessionalHeading title="Executive Summary" icon="📝" />
      </div>
      <div
        className="rounded-xl px-5 py-4 mb-5 border"
        style={{
          backgroundColor: PRO_NAVY,
          borderColor: 'rgba(253,184,19,0.35)',
          borderLeft: `3px solid ${PRO_GOLD}`,
        }}
        data-pdf-cover-client
      >
        <p
          className="text-[10px] font-bold uppercase tracking-[0.2em] mb-1"
          style={{ color: PRO_GOLD }}
        >
          Prepared exclusively for
        </p>
        <p className="text-white text-lg font-extrabold leading-tight">{name}</p>
        {loc ? <p className="text-white/75 text-xs mt-0.5">{loc}</p> : null}
        {(proposal.projectNumber != null || proposal.customerNumber) && (
          <p className="text-white/90 text-[11px] font-mono mt-2 break-all">
            {proposal.projectNumber != null ? `Project #${proposal.projectNumber}` : ''}
            {proposal.projectNumber != null && proposal.customerNumber ? ' · ' : ''}
            {proposal.customerNumber ? `Customer #${proposal.customerNumber}` : ''}
          </p>
        )}
      </div>

      <OverriddenParagraph sectionKey="exec-summary-p1" className="text-sm text-secondary-700 leading-relaxed mb-4">
        Rayenna Energy Private Limited is pleased to present this techno-commercial proposal for the
        design, supply, installation, and commissioning of
        {sz > 0 ? (
          <>
            {' '}
            a <span className="font-bold text-secondary-800">{sz} kW</span> {typeTerm}
          </>
        ) : (
          <>
            {' '}
            {systemTypeArticle(proposal.systemType)} {typeTerm}
          </>
        )}{' '}
        Solar Photovoltaic Power Plant at your premises
        {loc ? (
          <>
            {' '}
            in <span className="font-semibold text-secondary-800">{loc}</span>
          </>
        ) : (
          ''
        )}
        .
      </OverriddenParagraph>
      <OverriddenParagraph sectionKey="exec-summary-p2" className="text-sm text-secondary-700 leading-relaxed mb-5">
        This proposal has been prepared based on a detailed assessment of your energy requirements and
        site conditions. The proposed solar system will significantly reduce your electricity costs,
        provide energy independence, and contribute to a cleaner environment.
      </OverriddenParagraph>

      {highlights.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
          {highlights.map((h) => (
            <div
              key={h.label}
              className="pro-kpi-tile rounded-xl border px-3 py-3 flex items-start gap-2.5"
              style={{
                borderColor: 'rgba(10,20,69,0.12)',
                backgroundColor: '#f8fafc',
              }}
            >
              <span className="text-base flex-shrink-0 mt-0.5">{h.icon}</span>
              <div>
                <p
                  className="text-[10px] font-bold uppercase tracking-wide leading-tight"
                  style={{ color: PRO_NAVY }}
                >
                  {h.label}
                </p>
                <p
                  className="text-sm font-extrabold tabular-nums leading-snug mt-0.5"
                  style={{ color: PRO_NAVY_DEEP }}
                >
                  {h.value}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
