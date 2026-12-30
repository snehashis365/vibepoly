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
        <defs>
          <linearGradient id="jailCellBg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
          <linearGradient id="jailBar" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#64748B" />
            <stop offset="45%" stopColor="#F1F5F9" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
        </defs>
        {/* Amber Just Visiting walkway */}
        <rect x="4" y="4" width="88" height="88" rx="14" fill="#FEF3C7" stroke="#B45309" strokeWidth="3.5" />
        {/* Side vertical JUST text */}
        <text
          x="13"
          y="40"
          textAnchor="middle"
          fontSize="7"
          fontWeight="900"
          fill="#92400E"
          letterSpacing="1"
          transform="rotate(-90 13 40)"
        >
          JUST
        </text>
        {/* Dark brick cell */}
        <rect x="23" y="9" width="64" height="58" rx="7" fill="url(#jailCellBg)" stroke="#0F172A" strokeWidth="3" />
        {/* Subtle stone brick lines */}
        <g stroke="#475569" strokeWidth="1.2" opacity="0.65">
          <line x1="25" y1="22" x2="85" y2="22" />
          <line x1="25" y1="36" x2="85" y2="36" />
          <line x1="25" y1="50" x2="85" y2="50" />
          <line x1="40" y1="10" x2="40" y2="22" />
          <line x1="66" y1="10" x2="66" y2="22" />
          <line x1="53" y1="22" x2="53" y2="36" />
          <line x1="36" y1="36" x2="36" y2="50" />
          <line x1="70" y1="36" x2="70" y2="50" />
        </g>
        {/* Overhead cell spotlight glow */}
        <ellipse cx="55" cy="22" rx="22" ry="11" fill="#FEF08A" opacity="0.16" />
        {/* Striped prisoner behind bars */}
        <path d="M39 65 C39 50 71 50 71 65 Z" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2" />
        <rect x="41" y="54" width="28" height="3.5" fill="#1E293B" />
        <rect x="40" y="60" width="30" height="3.5" fill="#1E293B" />
        {/* Prisoner face + cap */}
        <circle cx="55" cy="39" r="13.5" fill="#FCD34D" stroke="#0F172A" strokeWidth="2.2" />
        <path d="M42 35 Q55 24 68 35 Z" fill="#1E293B" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="44" y="29" width="22" height="2.8" rx="1" fill="#F8FAFC" />
        {/* Expressive eyebrows, wide eyes & cheeky grin */}
        <path d="M46 36 L52 37.5" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
        <path d="M64 36 L58 37.5" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
        <circle cx="49.5" cy="40.5" r="3" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1" />
        <circle cx="60.5" cy="40.5" r="3" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1" />
        <circle cx="50.5" cy="40.5" r="1.4" fill="#0F172A" />
        <circle cx="61.5" cy="40.5" r="1.4" fill="#0F172A" />
        <path d="M49 46.5 Q55 51 61 46" fill="none" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
        {/* Metallic chrome steel bars */}
        {[33, 44, 55, 66, 77].map((bx) => (
          <g key={bx}>
            <rect x={bx - 2.6} y="10" width="5.2" height="56" rx="1.5" fill="url(#jailBar)" stroke="#0F172A" strokeWidth="1.3" />
          </g>
        ))}
        {/* Horizontal bolted crossbeam */}
        <rect x="24" y="27" width="62" height="5.5" rx="1" fill="#94A3B8" stroke="#0F172A" strokeWidth="1.4" />
        <circle cx="29" cy="29.8" r="1.3" fill="#0F172A" />
        <circle cx="81" cy="29.8" r="1.3" fill="#0F172A" />
        {/* Prisoner stubby hands gripping two bars */}
        <circle cx="44" cy="46" r="4.2" fill="#FCD34D" stroke="#0F172A" strokeWidth="1.6" />
        <circle cx="66" cy="46" r="4.2" fill="#FCD34D" stroke="#0F172A" strokeWidth="1.6" />
        {/* Brass padlock on corner */}
        <path d="M74 52 C74 47 82 47 82 52" fill="none" stroke="#CBD5E1" strokeWidth="2.4" />
        <rect x="72" y="52" width="12" height="10" rx="2.5" fill="#F59E0B" stroke="#78350F" strokeWidth="1.6" />
        <circle cx="78" cy="56.5" r="1.5" fill="#451A03" />
        {/* Crisp IN JAIL red badge */}
        <rect x="33" y="53" width="37" height="12" rx="3" fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.2" />
        <text x="51.5" y="61.5" textAnchor="middle" fontSize="7.4" fontWeight="900" fill="#FFFFFF" letterSpacing="0.4">
          IN JAIL
        </text>
        {/* Bottom Visiting label */}
        <text x="54" y="81" textAnchor="middle" fontSize="8.8" fontWeight="900" fill="#92400E" letterSpacing="0.6">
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
        <defs>
          <radialGradient id="sirenRed" cx="20%" cy="22%" r="55%">
            <stop offset="0%" stopColor="#FCA5A5" />
            <stop offset="100%" stopColor="#EFF6FF" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sirenBlue" cx="82%" cy="22%" r="55%">
            <stop offset="0%" stopColor="#93C5FD" />
            <stop offset="100%" stopColor="#EFF6FF" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect x="4" y="4" width="88" height="88" rx="14" fill="#EFF6FF" stroke="#1E3A8A" strokeWidth="3.5" />
        <rect x="6" y="6" width="84" height="84" rx="12" fill="url(#sirenRed)" />
        <rect x="6" y="6" width="84" height="84" rx="12" fill="url(#sirenBlue)" />
        {/* Flashing siren orbs */}
        <circle cx="18" cy="20" r="6.5" fill="#EF4444" stroke="#FFFFFF" strokeWidth="2" />
        <circle cx="78" cy="20" r="6.5" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2" />
        {/* Subtle comic action rays */}
        <g stroke="#1E3A8A" strokeWidth="1.5" strokeLinecap="round" opacity="0.25">
          <line x1="48" y1="9" x2="48" y2="16" />
          <line x1="30" y1="12" x2="34" y2="19" />
          <line x1="66" y1="12" x2="62" y2="19" />
        </g>
        {/* Officer uniform shoulders & tie */}
        <path d="M18 82 C20 57 76 57 78 82 Z" fill="#1E3A8A" stroke="#0F172A" strokeWidth="2.5" />
        {/* Shoulder epaulets */}
        <rect x="22" y="62" width="11" height="4.5" rx="2" fill="#FACC15" stroke="#854D0E" strokeWidth="1.2" />
        <rect x="63" y="62" width="11" height="4.5" rx="2" fill="#FACC15" stroke="#854D0E" strokeWidth="1.2" />
        {/* White collar & red tie */}
        <polygon points="41,60 48,68 55,60" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.4" />
        <polygon points="46,66 50,66 51.5,79 48,82 44.5,79" fill="#DC2626" stroke="#7F1D1D" strokeWidth="1.1" />
        {/* Gold 5-point badge */}
        <polygon points="34,69 36,72 39.5,72.5 37,75 37.5,78.5 34,76.8 30.5,78.5 31,75 28.5,72.5 32,72" fill="#FACC15" stroke="#854D0E" strokeWidth="1.1" />
        {/* Dangling silver handcuffs on left */}
        <g stroke="#475569" strokeWidth="2.4" fill="none">
          <circle cx="19" cy="60" r="6" />
          <circle cx="15" cy="70" r="5" />
          <line x1="19" y1="54" x2="19" y2="49" stroke="#0F172A" strokeWidth="2" />
        </g>
        {/* Neck & head */}
        <rect x="42" y="54" width="12" height="9" rx="3" fill="#FDBA74" stroke="#0F172A" strokeWidth="2" />
        <circle cx="48" cy="43" r="16.5" fill="#FDBA74" stroke="#0F172A" strokeWidth="2.5" />
        {/* Ears */}
        <circle cx="31" cy="44" r="3.8" fill="#FDBA74" stroke="#0F172A" strokeWidth="2" />
        <circle cx="65" cy="44" r="3.8" fill="#FDBA74" stroke="#0F172A" strokeWidth="2" />
        {/* Peaked police cap with glossy visor */}
        <path d="M27 33 C30 16 66 16 69 33 Z" fill="#1D4ED8" stroke="#0F172A" strokeWidth="2.4" strokeLinejoin="round" />
        <rect x="27" y="29" width="42" height="5" rx="1.5" fill="#FACC15" stroke="#854D0E" strokeWidth="1.1" />
        <path d="M28 33 Q48 39 68 33 L67 36 Q48 42 29 36 Z" fill="#0F172A" />
        <circle cx="48" cy="24" r="4.8" fill="#FACC15" stroke="#854D0E" strokeWidth="1.4" />
        <circle cx="48" cy="24" r="1.8" fill="#1E3A8A" />
        {/* Stern cartoon brows, bright eyes & rosy cheeks */}
        <path d="M36 40 L44 42.5" stroke="#0F172A" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M60 40 L52 42.5" stroke="#0F172A" strokeWidth="2.6" strokeLinecap="round" />
        <ellipse cx="41" cy="45.5" rx="3.2" ry="3.4" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.1" />
        <ellipse cx="55" cy="45.5" rx="3.2" ry="3.4" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.1" />
        <circle cx="41.5" cy="45.5" r="1.6" fill="#0F172A" />
        <circle cx="55.5" cy="45.5" r="1.6" fill="#0F172A" />
        <circle cx="36" cy="50" r="2.6" fill="#F87171" opacity="0.45" />
        <circle cx="60" cy="50" r="2.6" fill="#F87171" opacity="0.45" />
        {/* Iconic curled handlebar mustache */}
        <path
          d="M32 51 Q39 46 48 51 Q57 46 64 51 Q66 56 60 56 Q54 57 48 53 Q42 57 36 56 Q30 56 32 51 Z"
          fill="#29150A"
          stroke="#0F172A"
          strokeWidth="1.2"
        />
        {/* White-gloved hand & shiny whistle */}
        <circle cx="71" cy="56" r="5.5" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2" />
        <circle cx="76" cy="50" r="5" fill="#E2E8F0" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="66" y="47" width="8" height="3.8" rx="1" fill="#CBD5E1" stroke="#0F172A" strokeWidth="1.3" />
        {/* Whistle sound puffs */}
        <path d="M81 42 Q85 45 81 48" fill="none" stroke="#DC2626" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M84 39 Q90 45 84 51" fill="none" stroke="#DC2626" strokeWidth="1.6" strokeLinecap="round" />
        {/* Crisp GO TO JAIL ribbon */}
        <rect x="14" y="75" width="68" height="13" rx="4" fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.4" />
        <text x="48" y="84" textAnchor="middle" fontSize="8.2" fontWeight="900" fill="#FFFFFF" letterSpacing="0.5">
          GO TO JAIL
        </text>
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
