import { PRO_GOLD, PRO_NAVY } from '../proposalSkin';

/** Shared navy + gold section heading for Professional skin. */
export function ProfessionalHeading({
  title,
  icon,
}: {
  title: string;
  icon?: string;
}) {
  return (
    <div
      className="flex items-center gap-3 mb-4 pdf-section-heading"
      data-pdf-keep="section-heading"
    >
      <div
        className="w-1 rounded-full flex-shrink-0"
        style={{ background: PRO_GOLD, height: '28px' }}
        aria-hidden
      />
      {icon ? (
        <span className="text-lg leading-none" aria-hidden>
          {icon}
        </span>
      ) : null}
      <h2
        className="text-base font-extrabold uppercase tracking-widest"
        style={{ color: PRO_NAVY }}
      >
        {title}
      </h2>
    </div>
  );
}
