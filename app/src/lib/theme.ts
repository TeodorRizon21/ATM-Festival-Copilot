// Festival Buddy design tokens.
// Mood inspired by Romanian seaside festival apps (pure black, one neon accent, condensed uppercase
// headings, pill chips). No third-party logos, names, photos or fonts are used.
export const C = {
  bg: '#050505',
  surface: '#0C0D0C',
  card: '#121412',
  cardHi: '#1A1C1A',
  border: '#FFFFFF17',
  borderHi: '#FFFFFF2E',
  text: '#FFFFFF',
  dim: '#FFFFFFA8',
  faint: '#FFFFFF66',

  accent: '#39FF88', // actions, LIVE, MUST
  accentInk: '#021108',
  ai: '#E24CF8', // everything the AI copilot says or does
  squad: '#C1A5FC', // squad, regroup
  pink: '#FFA0D1',
  gold: '#FFC94D', // rewards, points

  low: '#39FF88',
  mid: '#FFC94D',
  high: '#FF453A',
  must: '#39FF88',
  nice: '#BCE7FF',
};

export const F = {
  display: 'Anton_400Regular', // condensed, always uppercase
  body: 'Inter_400Regular',
  medium: 'Inter_600SemiBold',
  bold: 'Inter_800ExtraBold',
  black: 'Inter_900Black',
};

export const R = { sm: 10, md: 18, lg: 26, pill: 999 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

export const crowdColor = (lvl: 'low' | 'mid' | 'high') => C[lvl];
