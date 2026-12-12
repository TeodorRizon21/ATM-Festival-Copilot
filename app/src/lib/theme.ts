// Festival Buddy design tokens: dark, one neon accent, traffic-light crowd states.
export const C = {
  bg: '#05070A',
  card: '#11141A',
  cardHi: '#171B23',
  border: '#1F2430',
  text: '#F2F5F7',
  dim: '#8A93A3',
  accent: '#39FF88',
  accentInk: '#03140A',
  low: '#39FF88',
  mid: '#FFC531',
  high: '#FF4D5E',
  must: '#39FF88',
  nice: '#4DB8FF',
};

export const R = { sm: 10, md: 16, lg: 24, pill: 999 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

export const crowdColor = (lvl: 'low' | 'mid' | 'high') => C[lvl];
