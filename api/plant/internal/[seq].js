// GET /api/plant/internal/:seq (the runner, signed). Vercel functions match [...path].js for one segment only, so each
// multi-segment route has its own file with the same handler; the handler reads the original path from req.url.
export { default } from '../[...path].js';
