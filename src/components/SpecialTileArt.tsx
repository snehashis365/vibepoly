import type { SpaceKind } from '../game/types';

interface SpecialTileArtProps {
  kind: SpaceKind;
  spaceIndex?: number;
  size?: number;
  className?: string;
}

/**
 * Playful cartoon SVG illustrations for special corners, tax tiles, and card decks.
 * Used across the 2D board, Deed modal, Card modal, and Casino mini-game.
 */
export function SpecialTileArt({ kind, spaceIndex, size = 44, className = '' }: SpecialTileArtProps) {
  const s = { width: size, height: size };

  if (kind === 'payday') {
    return (
      <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
        <defs>
          <radialGradient id="payGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="100%" stopColor="#DCFCE7" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="48" cy="48" r="44" fill="url(#payGlow)" />
        {/* Back banknotes */}
        <g transform="rotate(-14 44 50)">
          <rect x="14" y="34" width="56" height="30" rx="5" fill="#15803D" stroke="#052E16" strokeWidth="2.5" />
          <rect x="19" y="39" width="46" height="20" rx="3" fill="#22C55E" />
        </g>
        {/* Front banknote bundle */}
        <g transform="rotate(8 50 52)">
          <rect x="18" y="36" width="58" height="32" rx="6" fill="#16A34A" stroke="#052E16" strokeWidth="2.5" />
          <rect x="23" y="41" width="48" height="22" rx="3" fill="#4ADE80" />
          <rect x="41" y="36" width="12" height="32" fill="#FDE047" stroke="#854D0E" strokeWidth="2" />
          <text x="47" y="58" textAnchor="middle" fontSize="18" fontWeight="900" fill="#713F12">₹</text>
        </g>
        {/* Floating gold rupee coins */}
        <circle cx="24" cy="24" r="10" fill="#FACC15" stroke="#854D0E" strokeWidth="2.5" />
        <text x="24" y="29" textAnchor="middle" fontSize="13" fontWeight="900" fill="#713F12">₹</text>
        <circle cx="72" cy="22" r="11" fill="#FDE047" stroke="#854D0E" strokeWidth="2.5" />
        <text x="72" y="27" textAnchor="middle" fontSize="14" fontWeight="900" fill="#713F12">₹</text>
        <circle cx="76" cy="72" r="8" fill="#FACC15" stroke="#854D0E" strokeWidth="2" />
        <text x="76" y="76" textAnchor="middle" fontSize="10" fontWeight="900" fill="#713F12">₹</text>
      </svg>
    );
  }

  if (kind === 'audit') {
    return (
      <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
        {/* Just visiting L-walkway */}
        <rect x="6" y="6" width="84" height="84" rx="12" fill="#FEF3C7" stroke="#B45309" strokeWidth="3" />
        {/* Inner Jail cell */}
        <rect x="26" y="10" width="60" height="58" rx="6" fill="#475569" stroke="#0F172A" strokeWidth="3" />
        {/* Little cheeky prisoner peeking */}
        <circle cx="56" cy="38" r="13" fill="#FCD34D" stroke="#0F172A" strokeWidth="2" />
        <circle cx="51" cy="36" r="2.2" fill="#0F172A" />
        <circle cx="61" cy="36" r="2.2" fill="#0F172A" />
        <path d="M51 44 Q56 41 61 44" fill="none" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
        <rect x="44" y="49" width="24" height="17" rx="4" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2" />
        <rect x="44" y="54" width="24" height="4" fill="#0F172A" />
        <rect x="44" y="61" width="24" height="4" fill="#0F172A" />
        {/* Iron cell bars */}
        <g stroke="#CBD5E1" strokeWidth="4.5" strokeLinecap="round">
          <line x1="36" y1="12" x2="36" y2="66" />
          <line x1="49" y1="12" x2="49" y2="66" />
          <line x1="62" y1="12" x2="62" y2="66" />
          <line x1="75" y1="12" x2="75" y2="66" />
        </g>
        <rect x="26" y="31" width="60" height="5" fill="#94A3B8" stroke="#0F172A" strokeWidth="1.5" />
        {/* Visiting strip labels */}
        <text x="52" y="81" textAnchor="middle" fontSize="9.5" fontWeight="900" fill="#92400E" letterSpacing="0.5">
          JUST VISITING
        </text>
      </svg>
    );
  }

  if (kind === 'cashback') {
    return (
      <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
        <rect x="6" y="6" width="84" height="84" rx="14" fill="#3B0764" stroke="#FACC15" strokeWidth="3.5" />
        {/* Playing card behind */}
        <g transform="rotate(-14 34 46)">
          <rect x="18" y="20" width="34" height="48" rx="6" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.5" />
          <text x="35" y="42" textAnchor="middle" fontSize="18" fontWeight="900" fill="#DC2626">♥</text>
          <text x="35" y="59" textAnchor="middle" fontSize="13" fontWeight="900" fill="#DC2626">A</text>
        </g>
        {/* Bright lucky red die */}
        <g transform="rotate(12 58 46)">
          <rect x="38" y="26" width="40" height="40" rx="9" fill="#EF4444" stroke="#FEF08A" strokeWidth="2.5" />
          <circle cx="48" cy="36" r="3.5" fill="#FFFFFF" />
          <circle cx="68" cy="36" r="3.5" fill="#FFFFFF" />
          <circle cx="58" cy="46" r="3.5" fill="#FFFFFF" />
          <circle cx="48" cy="56" r="3.5" fill="#FFFFFF" />
          <circle cx="68" cy="56" r="3.5" fill="#FFFFFF" />
        </g>
        {/* Poker chip */}
        <circle cx="30" cy="70" r="14" fill="#10B981" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="6 3" />
        <circle cx="30" cy="70" r="7" fill="#047857" />
        <text x="30" y="74" textAnchor="middle" fontSize="9" fontWeight="900" fill="#FEF08A">₹</text>
        {/* Sparkles */}
        <path d="M74 16 L77 23 L84 26 L77 29 L74 36 L71 29 L64 26 L71 23 Z" fill="#FDE047" />
      </svg>
    );
  }

  if (kind === 'go_to_audit') {
    return (
      <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
        <circle cx="48" cy="48" r="42" fill="#DBEAFE" stroke="#1D4ED8" strokeWidth="3.5" />
        {/* Policeman shoulders */}
        <path d="M22 86 C24 64 72 64 74 86 Z" fill="#1E3A8A" stroke="#0F172A" strokeWidth="2.5" />
        {/* Gold badge */}
        <polygon points="36,72 40,70 44,72 43,78 40,81 37,78" fill="#FACC15" stroke="#854D0E" strokeWidth="1.5" />
        {/* Head */}
        <circle cx="48" cy="46" r="18" fill="#FDBA74" stroke="#0F172A" strokeWidth="2.5" />
        {/* Classic police cap */}
        <path d="M28 36 L48 18 L68 36 Z" fill="#1E40AF" stroke="#0F172A" strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="27" y="34" width="42" height="7" rx="3" fill="#0F172A" />
        <circle cx="48" cy="28" r="4.5" fill="#FACC15" stroke="#854D0E" strokeWidth="1.5" />
        {/* Determined eyes & mustache */}
        <path d="M39 42 L44 44" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M57 42 L52 44" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="42" cy="47" r="2.2" fill="#0F172A" />
        <circle cx="54" cy="47" r="2.2" fill="#0F172A" />
        <path d="M37 55 Q43 50 48 54 Q53 50 59 55 Q54 60 48 56 Q42 60 37 55 Z" fill="#451A03" />
        {/* Cartoon whistle */}
        <circle cx="67" cy="60" r="6" fill="#E2E8F0" stroke="#0F172A" strokeWidth="2" />
        <rect x="57" y="54" width="8" height="4" rx="1" fill="#CBD5E1" stroke="#0F172A" strokeWidth="1.5" />
        {/* Red alert siren dot */}
        <circle cx="22" cy="24" r="6" fill="#EF4444" stroke="#FFFFFF" strokeWidth="2" />
      </svg>
    );
  }

  if (kind === 'tax') {
    if (spaceIndex === 38) {
      // Bling Tax: sparkling diamond + crown + rupee coins
      return (
        <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
          <rect x="8" y="8" width="80" height="80" rx="16" fill="#F3E8FF" stroke="#9333EA" strokeWidth="3.5" />
          {/* Crown */}
          <path d="M24 38 L30 18 L48 32 L66 18 L72 38 Z" fill="#FACC15" stroke="#854D0E" strokeWidth="2.5" strokeLinejoin="round" />
          {/* Big diamond */}
          <polygon points="48,80 20,52 32,40 64,40 76,52" fill="#38BDF8" stroke="#0C4A6E" strokeWidth="2.5" strokeLinejoin="round" />
          <polygon points="48,80 35,52 61,52" fill="#7DD3FC" />
          <line x1="20" y1="52" x2="76" y2="52" stroke="#0C4A6E" strokeWidth="2" />
          <circle cx="74" cy="24" r="4" fill="#A855F7" />
        </svg>
      );
    }
    // Taxman Raid (space 4): shocked piggy bank + rupee notes escaping + magnifying glass
    return (
      <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
        <rect x="8" y="8" width="80" height="80" rx="16" fill="#FEE2E2" stroke="#DC2626" strokeWidth="3.5" />
        {/* Piggy bank */}
        <ellipse cx="46" cy="54" rx="25" ry="20" fill="#F472B6" stroke="#831843" strokeWidth="2.5" />
        <ellipse cx="22" cy="54" rx="7" ry="6" fill="#F9A8D4" stroke="#831843" strokeWidth="2" />
        <circle cx="34" cy="48" r="2.8" fill="#0F172A" />
        <rect x="38" y="37" width="16" height="4" rx="2" fill="#831843" />
        {/* Flying ₹ note out the slot */}
        <g transform="rotate(-18 52 24)">
          <rect x="38" y="16" width="28" height="16" rx="3" fill="#22C55E" stroke="#14532D" strokeWidth="2" />
          <text x="52" y="29" textAnchor="middle" fontSize="12" fontWeight="900" fill="#FEF08A">₹</text>
        </g>
        {/* Magnifying glass */}
        <circle cx="68" cy="60" r="13" fill="#BAE6FD" fillOpacity="0.6" stroke="#1E293B" strokeWidth="3" />
        <line x1="77" y1="69" x2="86" y2="78" stroke="#1E293B" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'bank_statement') {
    // SMS Alert! ringing cartoon phone + ₹ alert bubble + confetti
    return (
      <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
        <rect x="8" y="8" width="80" height="80" rx="16" fill="#DBEAFE" stroke="#2563EB" strokeWidth="3.5" />
        {/* Phone */}
        <rect x="24" y="20" width="38" height="60" rx="8" fill="#1E293B" stroke="#0F172A" strokeWidth="2.5" />
        <rect x="29" y="27" width="28" height="42" rx="4" fill="#EFF6FF" />
        <circle cx="43" cy="74" r="2.5" fill="#94A3B8" />
        {/* Alert speech bubble popping out */}
        <rect x="36" y="20" width="48" height="30" rx="10" fill="#22C55E" stroke="#14532D" strokeWidth="2.5" />
        <polygon points="44,49 38,58 54,49" fill="#22C55E" stroke="#14532D" strokeWidth="2" />
        <text x="60" y="40" textAnchor="middle" fontSize="14" fontWeight="900" fill="#FFFFFF">₹ PING!</text>
        {/* Confetti dots */}
        <circle cx="20" cy="24" r="4" fill="#F59E0B" />
        <circle cx="80" cy="64" r="4.5" fill="#EC4899" />
        <circle cx="74" cy="76" r="3.5" fill="#8B5CF6" />
      </svg>
    );
  }

  // Market News: vibrant orange megaphone + rising arrow
  return (
    <svg viewBox="0 0 96 96" style={s} className={`shrink-0 ${className}`} aria-hidden>
      <rect x="8" y="8" width="80" height="80" rx="16" fill="#FFEDD5" stroke="#EA580C" strokeWidth="3.5" />
      <path d="M18 68 L38 48 L52 58 L74 30" fill="none" stroke="#16A34A" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <polygon points="78,24 62,28 74,40" fill="#16A34A" />
      <circle cx="28" cy="30" r="10" fill="#F97316" stroke="#7C2D12" strokeWidth="2.5" />
      <text x="28" y="35" textAnchor="middle" fontSize="13" fontWeight="900" fill="#FFFFFF">!</text>
    </svg>
  );
}
