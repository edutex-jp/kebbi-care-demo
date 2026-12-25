// 本アプリのためのスポットイラスト（SVG）。h(..., { html }) で固定文字列として差し込む。
export const ILLUST = {
  handoff: `<svg viewBox="0 0 240 160" aria-hidden="true"><rect width="240" height="160" rx="20" fill="#E8F1EE"/>
    <circle cx="74" cy="58" r="22" fill="#F3CDB5"/><path d="M52 52c2-18 14-26 24-26 12 0 22 8 22 24-10-2-18-8-22-14-4 8-12 14-24 16z" fill="#4A3328"/>
    <path d="M36 150c2-34 18-52 38-52s36 18 38 52z" fill="#2F7A6C"/><circle cx="92" cy="104" r="5" fill="#B8561A"/>
    <path d="M110 44h86a10 10 0 0 1 10 10v34a10 10 0 0 1-10 10h-56l-16 14v-14h-14a10 10 0 0 1-10-10V54a10 10 0 0 1 10-10z" fill="#fff"/>
    <rect x="122" y="58" width="60" height="7" rx="3.5" fill="#2F7A6C"/><rect x="122" y="72" width="72" height="6" rx="3" fill="#9FBFB7"/><rect x="122" y="84" width="48" height="6" rx="3" fill="#9FBFB7"/>
    <path d="M150 122q8-8 16 0t16 0t16 0" stroke="#B8561A" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`,
  receive: `<svg viewBox="0 0 240 160" aria-hidden="true"><rect width="240" height="160" rx="20" fill="#FBEBDD"/>
    <rect x="34" y="26" width="76" height="118" rx="12" fill="#1E4A43"/><rect x="40" y="36" width="64" height="94" rx="6" fill="#fff"/>
    <rect x="48" y="46" width="40" height="6" rx="3" fill="#2F7A6C"/><rect x="48" y="58" width="48" height="5" rx="2.5" fill="#9FBFB7"/><rect x="48" y="68" width="34" height="5" rx="2.5" fill="#9FBFB7"/>
    <rect x="48" y="84" width="48" height="16" rx="8" fill="#E8F1EE"/><path d="M58 92h28" stroke="#2F7A6C" stroke-width="3" stroke-linecap="round"/>
    <circle cx="166" cy="62" r="22" fill="#F3CDB5"/><path d="M144 58c2-16 12-24 22-24 14 0 22 10 22 22-12 0-20-6-24-12-4 6-10 12-20 14z" fill="#5A3E30"/>
    <path d="M128 150c2-34 18-50 38-50s36 16 38 50z" fill="#B8561A"/><path d="M120 62q-6 10 0 20M112 56q-12 16 0 32" stroke="#2F7A6C" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`,
  tablet: `<svg viewBox="0 0 240 160" aria-hidden="true"><rect width="240" height="160" rx="20" fill="#E4EEF6"/>
    <rect x="50" y="22" width="140" height="104" rx="12" fill="#1B2422"/><rect x="58" y="30" width="124" height="88" rx="6" fill="#FFF4E6"/>
    <image href="assets/img/kebbi-guide.webp" x="76" y="30" width="88" height="88"/><rect x="100" y="130" width="40" height="8" rx="4" fill="#9FB4C4"/>
    <path d="M200 52q8 10 0 20M210 44q14 18 0 36" stroke="#B8561A" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`,
  data: `<svg viewBox="0 0 240 160" aria-hidden="true"><rect width="240" height="160" rx="20" fill="#EEF0EF"/>
    <ellipse cx="120" cy="46" rx="52" ry="16" fill="#2F7A6C"/><path d="M68 46v68c0 9 23 16 52 16s52-7 52-16V46" fill="#1E4A43"/><path d="M68 80c0 9 23 16 52 16s52-7 52-16" stroke="#7FB8A6" stroke-width="3" fill="none"/>
    <circle cx="44" cy="110" r="14" fill="#F3C9A6"/><circle cx="196" cy="110" r="14" fill="#F3C9A6"/><path d="M58 110h10M172 110h10" stroke="#B8561A" stroke-width="4" stroke-linecap="round"/>
    <rect x="96" y="58" width="48" height="6" rx="3" fill="#E8F1EE"/></svg>`,
  rppg: `<svg viewBox="0 0 240 160" aria-hidden="true"><rect width="240" height="160" rx="20" fill="#FDEDEA"/>
    <ellipse cx="120" cy="74" rx="40" ry="50" fill="none" stroke="#B8561A" stroke-width="4" stroke-dasharray="8 8"/>
    <circle cx="120" cy="72" r="28" fill="#F3CDB5"/><path d="M94 66c2-18 14-26 26-26s26 8 26 26c-14 0-22-6-26-12-4 6-12 12-26 12z" fill="#D9D2CC"/>
    <path d="M40 140h40l8-16 10 28 10-20 6 8h86" stroke="#2F7A6C" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  visit: `<svg viewBox="0 0 240 160" aria-hidden="true"><rect width="240" height="160" rx="20" fill="#E4EEF6"/>
    <path d="M0 132c40-22 70 10 110-6s70-34 130-18v32a20 20 0 0 1-20 20H20a20 20 0 0 1-20-20z" fill="#CFE3DD"/>
    <path d="M30 96l34-30 34 30v38H30z" fill="#fff"/><path d="M24 98l40-36 40 36" stroke="#B8561A" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="55" y="104" width="18" height="30" rx="3" fill="#2F7A6C"/>
    <circle cx="166" cy="62" r="17" fill="#F3CDB5"/><path d="M149 58c2-15 11-21 18-21 10 0 17 7 17 19-8-1-14-6-17-11-3 6-9 11-18 13z" fill="#4A3328"/><path d="M136 134c2-28 14-44 30-44s28 16 30 44z" fill="#2F7A6C"/>
    <rect x="180" y="98" width="28" height="24" rx="5" fill="#B8561A"/><path d="M188 98v-5a6 6 0 0 1 12 0v5" stroke="#8F3F0F" stroke-width="3" fill="none"/></svg>`,
  report: `<svg viewBox="0 0 240 160" aria-hidden="true"><rect width="240" height="160" rx="20" fill="#FBEBDD"/>
    <rect x="46" y="20" width="96" height="122" rx="10" fill="#fff"/><rect x="60" y="36" width="52" height="8" rx="4" fill="#1E4A43"/><rect x="60" y="52" width="68" height="5" rx="2.5" fill="#9FBFB7"/><rect x="60" y="62" width="60" height="5" rx="2.5" fill="#9FBFB7"/>
    <rect x="62" y="104" width="12" height="24" rx="3" fill="#B8561A"/><rect x="82" y="92" width="12" height="36" rx="3" fill="#B8561A"/><rect x="102" y="80" width="12" height="48" rx="3" fill="#2F7A6C"/>
    <circle cx="172" cy="96" r="32" fill="#1E4A43"/><path d="M157 97l11 11 20-23" stroke="#F3C9A6" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};
