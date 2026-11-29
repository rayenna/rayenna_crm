import { EditableText, OverriddenDiv } from '../ProposalDocumentBlocks';
import { OUR_SERVICES, WHAT_WE_OFFER_INTRO } from '../proposalCopy';
import {
  systemTypeDiagramAlt,
  systemTypeDiagramSrc,
  systemTypeHeadingTerm,
} from '../systemTypeLabel';
import { PRO_GOLD, PRO_NAVY } from '../proposalSkin';
import { ProfessionalHeading } from './ProfessionalHeading';

/**
 * Professional What We Offer — same intro/services/diagram keys as Classic;
 * navy/gold service cards instead of cyan.
 */
export function ProfessionalWhatWeOfferBlock({
  systemType,
}: {
  systemType?: string | null;
}) {
  const diagramSrc = systemTypeDiagramSrc(systemType);

  return (
    <div className="mb-0 pdf-section" data-proposal-skin="professional">
      <ProfessionalHeading title="What We Offer" icon="✨" />

      <div className="flex flex-col lg:flex-row gap-6 mb-6">
        <div className="flex-1 min-w-0">
          <OverriddenDiv
            sectionKey="what-we-offer-intro"
            className="text-sm text-secondary-700 leading-relaxed mb-4 whitespace-pre-line"
          >
            {WHAT_WE_OFFER_INTRO}
          </OverriddenDiv>
        </div>
        <div className="lg:w-[42%] flex-shrink-0 flex items-center justify-center">
          <img
            data-docx-image="diagram"
            data-system-type-diagram={systemTypeHeadingTerm(systemType)}
            src={diagramSrc}
            alt={systemTypeDiagramAlt(systemType)}
            className="max-w-full h-auto rounded-lg bg-transparent"
            style={{ maxHeight: '240px', width: 'auto', objectFit: 'contain', display: 'block' }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
        {OUR_SERVICES.map((s, i) => (
          <div
            key={s.title}
            className="pro-offer-card rounded-xl border p-4 flex flex-col gap-2"
            style={{
              borderColor: 'rgba(10,20,69,0.12)',
              borderLeft: `3px solid ${PRO_GOLD}`,
              background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xl flex-shrink-0">{s.icon}</span>
              <EditableText
                sectionKey={`offer-service-${i}-title`}
                as="span"
                className="text-sm font-extrabold uppercase tracking-wide min-w-0"
                style={{ color: PRO_NAVY }}
              >
                {s.title}
              </EditableText>
            </div>
            <EditableText
              sectionKey={`offer-service-${i}-desc`}
              as="p"
              className="text-xs text-secondary-600 leading-relaxed"
            >
              {s.desc}
            </EditableText>
          </div>
        ))}
      </div>
    </div>
  );
}
