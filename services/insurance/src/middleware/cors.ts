import cors from 'cors';

const ALLOWED_ORIGINS = [
  'https://fintekpro.com',
  'https://www.fintekpro.com',
  'https://admin.fintekpro.com',
  'https://partner.fintekpro.com',
  'https://taxlegal.fintekpro.com',
  'https://ca.fintekpro.com',
  'https://ins.fintekpro.com',
];

const RING_FENCED_EXTERNAL_ORIGINS = new Set([
  'https://uprank.fintekpro.com',
  'https://academy.fintekpro.com',
]);

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (RING_FENCED_EXTERNAL_ORIGINS.has(origin.toLowerCase())) {
      return callback(new Error(`CORS: origin ${origin} is outside FintekPro compliance perimeter`));
    }
    const isFintekPro = origin.endsWith('.fintekpro.com') || ALLOWED_ORIGINS.includes(origin);
    const isLocalhost = /^https?:\/\/localhost(:\d+)?$/.test(origin);
    const isReplit = origin.includes('.replit.dev') || origin.includes('.worf.replit.dev');
    if (isFintekPro || isLocalhost || isReplit) {
      callback(null, true);
    } else {
      callback(new Error(`CORS: origin ${origin} not allowed`));
    }
  },
  credentials: true,
});
