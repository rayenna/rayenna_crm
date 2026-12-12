import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import * as Sentry from '@sentry/node';
// Prisma and route modules are loaded after listen() so /health can respond within Render's 5s timeout

import { scrubSentryEvent } from './utils/sentryScrub';
import { toPublicErrorMessage } from './utils/publicApiError';

dotenv.config();

// Sentry (optional – only when SENTRY_DSN is set)
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.1,
    beforeSend(event) {
      scrubSentryEvent(event as unknown as Record<string, unknown>);
      return event;
    },
  });
}

// Validate required environment variables at startup (fast; no I/O)
if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET is not set");
}
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set");
}
if (process.env.NODE_ENV === 'production' && !process.env.FRONTEND_URL) {
  console.warn("FRONTEND_URL is not set in production – password reset emails may use the wrong link. Set FRONTEND_URL to your frontend base URL.");
}

const app = express();
app.set('trust proxy', 1);

// Security headers (X-Content-Type-Options, frameguard, etc.). CSP off for JSON API; CORP allows credentialed SPA on another origin.
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// CORS origin check (defined early so health routes can use it)
const allowedOrigins = [
  'http://localhost:5173', // Local Vite dev server (CRM)
  'http://localhost:5174', // Proposal Engine dev
  'http://localhost:5175', // Solar Hub consumer app dev
  'http://localhost:3000', // Local backend (if needed)
  'https://rayenna-crm-kappa.vercel.app', // Vercel (legacy)
  'https://rayennacrm.vercel.app', // Vercel production frontend
  'https://rayenna-crm-frontend.onrender.com', // Render static frontend
  'https://rayenna-proposal-engine.onrender.com', // Proposal Engine frontend
  'https://rayenna-solar-hub.onrender.com', // Solar Hub consumer PWA
  process.env.FRONTEND_URL, // Production frontend from env (if different)
  process.env.CONSUMER_HUB_FRONTEND_URL, // Solar Hub URL override (optional)
].filter(Boolean) as string[];

const normalizeOrigin = (o: string) => o?.replace(/\/$/, '') ?? '';

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  const n = normalizeOrigin(origin);
  if (allowedOrigins.map(normalizeOrigin).includes(n)) return true;
  const extra = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => normalizeOrigin(s.trim()))
    .filter(Boolean);
  if (extra.includes(n)) return true;
  if (process.env.NODE_ENV === 'development') {
    try {
      const u = new URL(origin);
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
      // LAN phones/tablets hitting Vite over Wi‑Fi (e.g. Solar Hub iOS PWA testing)
      if (
        /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(u.hostname) ||
        u.hostname.endsWith('.local')
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }
  try {
    const u = new URL(origin);
    if (u.hostname.endsWith('.vercel.app')) return true;
  } catch {
    // ignore invalid origin
  }
  return false;
}

function setCorsHeaders(req: express.Request, res: express.Response): void {
  const origin = req.headers.origin as string | undefined;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Credentials', 'true');
}

// Flipped true after Prisma + /api/* routes finish mounting (see listen callback below).
let routesLoaded = false;

// Health check FIRST — before heavy middleware, for Render deploy health checks (5s timeout).
// Must set CORS here because these routes run before the CORS middleware.
// `/health` stays always-200 so Render's platform probe passes while the process boots.
// `/api/health` is for Hub/CRM clients and only reports awake after auth routes are mounted
// (otherwise wake UI would sign in too early and get 503 → bounced back to login).
app.get('/health', (req, res) => {
  setCorsHeaders(req, res);
  res.status(200).json({ status: 'awake', timestamp: new Date().toISOString() });
});
app.get('/api/health', (req, res) => {
  setCorsHeaders(req, res);
  if (!routesLoaded) {
    return res.status(503).set('Retry-After', '5').json({
      status: 'starting',
      timestamp: new Date().toISOString(),
    });
  }
  return res.status(200).json({ status: 'awake', timestamp: new Date().toISOString() });
});

// Middleware (lightweight; no DB or heavy imports)

const corsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    console.warn('CORS: origin not allowed:', origin);
    callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Content-Type', 'X-Total-Count'],
};

app.use((req, res, next) => {
  if (req.method !== 'OPTIONS') return next();
  const origin = req.headers.origin as string | undefined;
  if (!isOriginAllowed(origin)) {
    return res.status(403).end();
  }
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Max-Age', '86400');
  return res.status(204).end();
});

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Proposal Engine sync sends large proposal payloads (editedHtml) and roof layout saves can include base64 images.
// Allow a higher limit to avoid 413 on legitimate operations.
function jsonBodyLimit(reqPath: string): string {
  if (reqPath.startsWith('/api/proposal-engine') || reqPath.startsWith('/api/roof')) {
    return '25mb';
  }
  return '1mb';
}

app.use((req, res, next) => {
  express.json({ limit: jsonBodyLimit(req.path) })(req, res, next);
});
app.use((req, res, next) => {
  express.urlencoded({ extended: true, limit: jsonBodyLimit(req.path) })(req, res, next);
});

// Compress responses when client sends Accept-Encoding: gzip (reduces payload size for dashboard, project list, etc.)
app.use(compression());

const uploadsPath = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadsPath)) {
  fs.mkdirSync(uploadsPath, { recursive: true });
}

// Layout image files live on disk but are NOT public static — served only via
// authenticated / HMAC-signed routes (see routes/generatedLayouts.ts).
const generatedLayoutsDir = path.join(process.cwd(), 'generated_layouts');
if (!fs.existsSync(generatedLayoutsDir)) {
  fs.mkdirSync(generatedLayoutsDir, { recursive: true });
}

// API router: routes are mounted here after listen (see below)
const apiRouter = express.Router();
app.use('/api', apiRouter);

// Until routes are loaded, non-health requests get 503 so clients can retry. After load, next().
app.use((req, res, next) => {
  if (routesLoaded) return next();
  res.status(503).set('Retry-After', '15').json({
    error: 'Service starting up',
    retryAfter: 15,
  });
});

// Error handling middleware (never send raw Prisma / stack traces to clients)
app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (process.env.SENTRY_DSN) {
    Sentry.captureException(err);
  }
  console.error(err);
  const status =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;
  res.status(status).json({
    error: toPublicErrorMessage(err),
    ...(process.env.NODE_ENV === 'development' && err instanceof Error && { details: err.message }),
  });
});

const PORT = process.env.PORT || 3000;

// Listen immediately so /health responds within Render's 5s health check timeout.
// Then load Prisma and routes asynchronously.
const server = app.listen(PORT, async () => {
  console.log(`Server running on port ${PORT}`);
  try {
    const prisma = (await import('./prisma')).default;
    (global as any).__prisma = prisma;

    // ─────────────────────────────────────────────────────────────────────────────
    // PE Shared Proposal cleanup (C1): prevent DB bloat from expired share links.
    // Runs once at startup and then periodically.
    // ─────────────────────────────────────────────────────────────────────────────
    const PE_SHARE_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // every 6 hours
    const PE_SHARE_EXPIRED_BUFFER_MS = 10 * 60 * 1000; // only delete shares expired >10 minutes ago

    const purgeExpiredPESharedProposals = async () => {
      try {
        const threshold = new Date(Date.now() - PE_SHARE_EXPIRED_BUFFER_MS);
        const r = await prisma.pESharedProposal.deleteMany({
          where: { expiresAt: { lt: threshold } },
        });
        if (r.count > 0) {
          console.log(`[cleanup] Deleted ${r.count} expired PE shared proposals (expiresAt < ${threshold.toISOString()})`);
        }
      } catch (e) {
        console.warn('[cleanup] Failed to purge expired PE shared proposals:', (e as Error)?.message ?? e);
      }
    };

    void purgeExpiredPESharedProposals();
    setInterval(() => {
      void purgeExpiredPESharedProposals();
    }, PE_SHARE_CLEANUP_INTERVAL_MS).unref?.();

    const SOLIS_INGEST_INTERVAL_MS = 6 * 60 * 60 * 1000;
    const runSolisIngest = async () => {
      try {
        const { ingestAllMappedSolisPlants } = await import('./services/solisEnergyIngest');
        const summary = await ingestAllMappedSolisPlants();
        if (!summary.skipped) {
          console.log(
            `[solis] ingest plants=${summary.plants} months=${summary.monthsWritten} failed=${summary.failed}`,
          );
        }
      } catch (e) {
        console.warn('[solis] ingest failed:', (e as Error)?.message ?? e);
      }
    };
    setTimeout(() => {
      void runSolisIngest();
    }, 120_000).unref?.();
    setInterval(() => {
      void runSolisIngest();
    }, SOLIS_INGEST_INTERVAL_MS).unref?.();

    const runDeyeIngest = async () => {
      try {
        const { ingestAllMappedDeyePlants } = await import('./services/deyeEnergyIngest');
        const summary = await ingestAllMappedDeyePlants();
        if (!summary.skipped) {
          console.log(
            `[deye] ingest plants=${summary.plants} months=${summary.monthsWritten} failed=${summary.failed}`,
          );
        }
      } catch (e) {
        console.warn('[deye] ingest failed:', (e as Error)?.message ?? e);
      }
    };
    setTimeout(() => {
      void runDeyeIngest();
    }, 180_000).unref?.();
    setInterval(() => {
      void runDeyeIngest();
    }, SOLIS_INGEST_INTERVAL_MS).unref?.();

    const runSunwaysIngest = async () => {
      try {
        const { ingestAllMappedSunwaysPlants } = await import('./services/sunwaysEnergyIngest');
        const summary = await ingestAllMappedSunwaysPlants();
        if (!summary.skipped) {
          console.log(
            `[sunways] ingest plants=${summary.plants} months=${summary.monthsWritten} failed=${summary.failed}`,
          );
        }
      } catch (e) {
        console.warn('[sunways] ingest failed:', (e as Error)?.message ?? e);
      }
    };
    setTimeout(() => {
      void runSunwaysIngest();
    }, 240_000).unref?.();
    setInterval(() => {
      void runSunwaysIngest();
    }, SOLIS_INGEST_INTERVAL_MS).unref?.();

    const authRoutes = (await import('./routes/auth')).default;
    const projectRoutes = (await import('./routes/projects')).default;
    const documentRoutes = (await import('./routes/documents')).default;
    const dashboardRoutes = (await import('./routes/dashboard')).default;
    const dashboardEnhancedRoutes = (await import('./routes/dashboard-enhanced')).default;
    const wordCloudRoutes = (await import('./routes/wordcloud')).default;
    const tallyRoutes = (await import('./routes/tally')).default;
    const userRoutes = (await import('./routes/users')).default;
    const customerRoutes = (await import('./routes/customers')).default;
    const leadRoutes = (await import('./routes/leads')).default;
    const siteSurveyRoutes = (await import('./routes/siteSurveys')).default;
    const proposalRoutes = (await import('./routes/proposals')).default;
    const installationRoutes = (await import('./routes/installations')).default;
    const invoiceRoutes = (await import('./routes/invoices')).default;
    const amcRoutes = (await import('./routes/amc')).default;
    const serviceTicketRoutes = (await import('./routes/serviceTickets')).default;
    const supportTicketsRoutes = (await import('./routes/supportTickets')).default;
    const salesTeamPerformanceRoutes = (await import('./routes/salesTeamPerformance')).default;
    const reportsRoutes = (await import('./routes/reports')).default;
    const chartBuilderRoutes = (await import('./routes/chartBuilder')).default;
    const remarksRoutes = (await import('./routes/remarks')).default;
    const adminAuditRoutes = (await import('./routes/adminAudit')).default;
    const solarHubAdminRoutes = (await import('./routes/solarHubAdmin')).default;
    const proposalEngineRoutes = (await import('./routes/proposalEngine')).default;
    const solarNewsRoutes       = (await import('./routes/solarNews')).default;
    const roofLayoutRoutes     = (await import('./routes/roofLayout')).default;
    const generatedLayoutsRoutes = (await import('./routes/generatedLayouts')).default;
    const companyDetailsRoutes = (await import('./routes/companyDetails')).default;
    const myDayRoutes          = (await import('./routes/myDay')).default;
    const consumerAuthRoutes   = (await import('./routes/consumerAuth')).default;
    const consumerEnergyRoutes = (await import('./routes/consumerEnergy')).default;
    const consumerMaintainRoutes = (await import('./routes/consumerMaintain')).default;
    const consumerSupportRoutes  = (await import('./routes/consumerSupport')).default;
    const consumerHelpRoutes     = (await import('./routes/consumerHelp')).default;
    const consumerProfileRoutes  = (await import('./routes/consumerProfile')).default;
    const consumerHomeRoutes     = (await import('./routes/consumerHome')).default;
    const consumerChatRoutes     = (await import('./routes/consumerChat')).default;
    const consumerPushRoutes     = (await import('./routes/consumerPush')).default;

    apiRouter.use('/auth', authRoutes);
    apiRouter.use('/projects', projectRoutes);
    apiRouter.use('/documents', documentRoutes);
    apiRouter.use('/dashboard', dashboardRoutes);
    apiRouter.use('/dashboard-enhanced', dashboardEnhancedRoutes);
    apiRouter.use('/dashboard', wordCloudRoutes);
    apiRouter.use('/tally', tallyRoutes);
    apiRouter.use('/users', userRoutes);
    apiRouter.use('/customers', customerRoutes);
    apiRouter.use('/leads', leadRoutes);
    apiRouter.use('/site-surveys', siteSurveyRoutes);
    apiRouter.use('/proposals', proposalRoutes);
    apiRouter.use('/installations', installationRoutes);
    apiRouter.use('/invoices', invoiceRoutes);
    apiRouter.use('/amc', amcRoutes);
    apiRouter.use('/service-tickets', serviceTicketRoutes);
    apiRouter.use('/support-tickets', supportTicketsRoutes);
    apiRouter.use('/sales-team-performance', salesTeamPerformanceRoutes);
    apiRouter.use('/reports', reportsRoutes);
    apiRouter.use('/reports/chart-builder', chartBuilderRoutes);
    apiRouter.use('/remarks', remarksRoutes);
    apiRouter.use('/company-details', companyDetailsRoutes);
    apiRouter.use('/admin/audit', adminAuditRoutes);
    apiRouter.use('/admin/solar-hub', solarHubAdminRoutes);
    apiRouter.use('/proposal-engine', proposalEngineRoutes);
    apiRouter.use('/solar-news', solarNewsRoutes);
    apiRouter.use('/roof', roofLayoutRoutes);
    apiRouter.use('/generated_layouts', generatedLayoutsRoutes);
    // Legacy non-/api path used by some absolute links
    app.use('/generated_layouts', generatedLayoutsRoutes);
    apiRouter.use('/my-day', myDayRoutes);
    apiRouter.use('/consumer/auth', consumerAuthRoutes);
    apiRouter.use('/consumer/energy', consumerEnergyRoutes);
    apiRouter.use('/consumer', consumerMaintainRoutes);
    apiRouter.use('/consumer', consumerSupportRoutes);
    apiRouter.use('/consumer', consumerChatRoutes);
    apiRouter.use('/consumer', consumerPushRoutes);
    apiRouter.use('/consumer', consumerHelpRoutes);
    apiRouter.use('/consumer', consumerProfileRoutes);
    apiRouter.use('/consumer', consumerHomeRoutes);

    routesLoaded = true;
    console.log('API routes ready');
  } catch (err) {
    console.error('Failed to load API routes:', err);
    process.exit(1);
  }
});

// Handle port already in use error gracefully
server.on('error', (err: any) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ Port ${PORT} is already in use!\n`);
    console.error('Please either:');
    console.error(`  1. Kill the process using port ${PORT}:`);
    console.error(`     macOS/Linux:  lsof -ti :${PORT} | xargs kill -9`);
    console.error(`     Windows:      netstat -ano | findstr :${PORT}`);
    console.error(`                   taskkill /PID <PID_NUMBER> /F`);
    console.error(`  2. Windows only: powershell -ExecutionPolicy Bypass -File kill-port-3000.ps1`);
    console.error(`  3. Or use another port: PORT=3001 npm run dev   (Windows: set PORT=3001 && npm run dev)\n`);
    process.exit(1);
  } else {
    console.error('Server error:', err);
    process.exit(1);
  }
});

// Graceful shutdown (prisma is set when routes load)
process.on('beforeExit', async () => {
  const prisma = (global as any).__prisma;
  if (prisma) await prisma.$disconnect();
});

export default app;
