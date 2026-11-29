import type { ProposalData } from '../types';
import { ClosingNoteBlock } from '../ProposalDocumentBlocks';

/**
 * Professional Closing — same letter / edit keys / solar image as Classic;
 * navy + gold heading chrome via `.pro-closing` CSS (Preview + PDF).
 */
export function ProfessionalClosingBlock({ proposal }: { proposal: ProposalData }) {
  return (
    <div data-proposal-skin="professional" className="pro-closing">
      <ClosingNoteBlock proposal={proposal} />
    </div>
  );
}
