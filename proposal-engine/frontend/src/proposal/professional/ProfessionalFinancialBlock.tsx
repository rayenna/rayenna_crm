import type { ProposalData } from '../types';
import { FinancialBenefitsBlock } from '../ProposalDocumentBlocks';

/**
 * Professional Financial — same ROI numbers / edit keys as Classic;
 * navy + gold KPI chrome via `.pro-financial` CSS (Preview + PDF).
 */
export function ProfessionalFinancialBlock({ proposal }: { proposal: ProposalData }) {
  return (
    <div data-proposal-skin="professional" className="pro-financial">
      <FinancialBenefitsBlock proposal={proposal} />
    </div>
  );
}
