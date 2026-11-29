import { OurProcessBlock } from '../ProposalDocumentBlocks';
import { BRAND_KIT, PRO_GOLD, PRO_NAVY } from '../proposalSkin';

/** Slim brochure ribbon — full-bleed landscape was dominating the Process section. */
const PROCESS_PHOTO_HEIGHT_PX = 96;

/**
 * Professional Process: slim landscape strip + navy copy band in flow.
 * No absolute overlay — PDF was splitting the banner and dumping journey
 * text into the middle of the step cards.
 */
export function ProfessionalProcessBlock() {
  return (
    <div data-proposal-skin="professional">
      <figure
        className="pro-process-banner m-0 mb-5 overflow-hidden rounded-2xl border"
        style={{ borderColor: 'rgba(10,20,69,0.12)' }}
        data-pro-photo-unit="process"
      >
        <img
          data-pro-photo="process"
          src={BRAND_KIT.processPhoto}
          alt=""
          aria-hidden
          className="block w-full object-cover"
          style={{
            height: PROCESS_PHOTO_HEIGHT_PX,
            maxHeight: PROCESS_PHOTO_HEIGHT_PX,
            objectPosition: 'center 68%',
          }}
        />
        <figcaption
          className="pro-process-caption px-5 sm:px-6 py-3 sm:py-3.5 text-white"
          style={{ backgroundColor: PRO_NAVY }}
        >
          <p
            className="text-[10px] font-bold uppercase tracking-[0.2em] mb-1"
            style={{ color: PRO_GOLD }}
          >
            The Rayenna journey
          </p>
          <p className="text-base sm:text-lg font-extrabold leading-snug max-w-xl">
            From consultation to commissioning — clear steps, local team.
          </p>
        </figcaption>
      </figure>
      <OurProcessBlock />
    </div>
  );
}
