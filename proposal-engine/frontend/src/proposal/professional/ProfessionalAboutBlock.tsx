import { AboutRayennaBlock } from '../ProposalDocumentBlocks';
import { BRAND_KIT, PRO_GOLD, PRO_NAVY, PRO_NAVY_DEEP } from '../proposalSkin';

/**
 * Professional About — mobile-first.
 * Phone/tablet: stacked copy then 4:5 portrait photo (faces fully visible).
 * lg+: side-by-side; photo stage stretches with story + Key Highlights.
 */
export function ProfessionalAboutBlock() {
  return (
    <div data-proposal-skin="professional" className="pro-about min-w-0 max-w-full">
      <div className="pro-about-row grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 lg:items-stretch min-w-0">
        <div className="pro-about-photo-col lg:col-span-4 order-2 lg:order-1 flex min-w-0 max-w-full">
          <figure
            className="pro-about-photo m-0 flex w-full max-w-full min-w-0 flex-col overflow-hidden rounded-2xl border lg:h-full"
            style={{
              borderColor: 'rgba(10,20,69,0.14)',
              background: `linear-gradient(165deg, #ffffff 0%, #f8fafc 55%, #eef2ff 100%)`,
            }}
            data-pro-photo-unit="about"
          >
            <div
              className="h-1 w-full flex-shrink-0"
              style={{ background: `linear-gradient(90deg, ${PRO_GOLD}, #f5a623 55%, transparent)` }}
              aria-hidden
            />
            {/*
              Mobile/tablet: portrait aspect frame so faces aren’t sliced by a short strip.
              lg+: flex stage + absolute fill so height matches the copy column.
            */}
            <div className="pro-about-photo-stage relative w-full max-w-full min-w-0 overflow-hidden aspect-[4/5] lg:aspect-auto lg:h-auto lg:min-h-[320px] lg:flex-1">
              <img
                data-pro-photo="about"
                src={BRAND_KIT.aboutPhoto}
                alt="Rayenna Energy team — solar professionals delivering clean energy"
                className="absolute inset-0 block h-full w-full object-cover object-[center_22%]"
              />
            </div>
            <figcaption
              className="pro-about-caption flex-shrink-0 px-3.5 sm:px-4 py-2.5 sm:py-3"
              style={{
                background: `linear-gradient(135deg, ${PRO_NAVY} 0%, ${PRO_NAVY_DEEP} 100%)`,
              }}
            >
              <div
                className="mb-1.5 h-0.5 w-8 rounded-full"
                style={{ background: `linear-gradient(90deg, ${PRO_GOLD}, transparent)` }}
                aria-hidden
              />
              <p className="text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.28em] text-white/85 mb-0.5">
                Who we are
              </p>
              <p className="text-[13px] sm:text-sm font-extrabold uppercase tracking-[0.1em] text-white leading-snug">
                People, panels, purpose
              </p>
            </figcaption>
          </figure>
        </div>

        <div className="pro-about-copy-col lg:col-span-8 order-1 lg:order-2 min-w-0 max-w-full flex flex-col">
          <div
            className="pro-about-copy-panel flex-1 min-w-0 rounded-2xl border px-3 sm:px-4 py-3 sm:py-4"
            style={{
              borderColor: 'rgba(10,20,69,0.1)',
              background:
                'linear-gradient(180deg, #ffffff 0%, #f8fafc 70%, #f1f5f9 100%), repeating-linear-gradient(0deg, transparent, transparent 11px, rgba(10,20,69,0.015) 11px, rgba(10,20,69,0.015) 12px)',
            }}
          >
            <div
              className="mb-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider"
              style={{
                background: 'linear-gradient(90deg, rgba(253,184,19,0.22), rgba(253,184,19,0.08))',
                color: PRO_NAVY,
                border: `1px solid ${PRO_GOLD}66`,
              }}
            >
              Brand story
            </div>
            <AboutRayennaBlock />
          </div>
        </div>
      </div>
    </div>
  );
}
