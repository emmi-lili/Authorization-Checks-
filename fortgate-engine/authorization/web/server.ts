/**
 * Fortgate ID — demo web server.
 *
 * Serves a small single-page UI that walks through the KYC authorization flow
 * step by step (OFAC → black/gray list → PEP → ZK anchor on Midnight) so it can
 * be shown live in a demo.
 *
 * The endpoints call the SAME engine services used by the CLI (`index.ts`), so
 * what you see in the browser is the real check logic, not a reimplementation.
 *
 * Run:
 *   npm run web                 # http://localhost:4000 (simulated chain)
 *   MIDNIGHT_REAL=1 npm run web # anchor against a real Midnight node
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import express from 'express';

import {
  deriveOverallStatus,
  runListCheck,
  runOFACCheck,
  runPEPCheck,
} from '../services/authorization-checker.js';
import { anchorAuthorizationProof, getDevnetConfig } from '../services/midnight-connector.js';
import type {
  AuthorizationResult,
  ListCheckResult,
  OFACResult,
  PEPResult,
  UserInput,
} from '../types/authorization.types.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4000);

const app = express();
app.use(express.json());
app.use(express.static(path.join(currentDir, 'public')));

/** Validate the minimal UserInput shape coming from the browser. */
function parseUser(body: unknown): UserInput {
  const data = (body ?? {}) as Record<string, unknown>;
  const required: (keyof UserInput)[] = [
    'userId',
    'fullName',
    'nationality',
    'idNumber',
    'birthDate',
  ];
  for (const key of required) {
    if (typeof data[key] !== 'string' || (data[key] as string).trim() === '') {
      throw new Error(`Campo faltante o inválido: ${key}`);
    }
  }
  return data as unknown as UserInput;
}

function asyncRoute(
  handler: (req: express.Request, res: express.Response) => Promise<void>,
): express.RequestHandler {
  return (req, res) => {
    handler(req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      res.status(400).json({ error: message });
    });
  };
}

// Preset demo identities, each crafted to trigger a specific outcome.
const PRESETS = [
  {
    id: 'approved',
    label: 'Cliente legítimo',
    expected: 'PASS',
    user: {
      userId: 'kyc-7f3a9c12',
      fullName: 'Jane Aroha Mitchell',
      nationality: 'NZ',
      idNumber: 'LL553311Z',
      birthDate: '1991-04-22',
    },
  },
  {
    id: 'ofac',
    label: 'Coincidencia OFAC',
    expected: 'FAIL',
    user: {
      userId: 'kyc-ofac-01',
      fullName: 'Ivan Petrov Volkov',
      nationality: 'RU',
      idNumber: 'RU88123456',
      birthDate: '1979-11-03',
    },
  },
  {
    id: 'blacklist',
    label: 'En lista negra',
    expected: 'FAIL',
    user: {
      userId: 'kyc-bl-01',
      fullName: 'Marcus Drayton Cole',
      nationality: 'US',
      idNumber: 'X1234567A',
      birthDate: '1985-07-14',
    },
  },
  {
    id: 'pep',
    label: 'Persona Expuesta (PEP)',
    expected: 'REVIEW',
    user: {
      userId: 'kyc-pep-01',
      fullName: 'Gabriel Fontaine Dubois',
      nationality: 'FR',
      idNumber: 'FR55009988',
      birthDate: '1968-02-19',
    },
  },
  {
    id: 'graylist',
    label: 'En lista gris',
    expected: 'REVIEW',
    user: {
      userId: 'kyc-gl-01',
      fullName: 'Oscar Mendoza Pena',
      nationality: 'MX',
      idNumber: 'GL110022L',
      birthDate: '1990-09-30',
    },
  },
];

app.get('/api/presets', (_req, res) => {
  res.json(PRESETS);
});

app.get('/api/mode', (_req, res) => {
  const config = getDevnetConfig();
  res.json({ simulate: config.simulate, node: config.node });
});

app.post(
  '/api/ofac',
  asyncRoute(async (req, res) => {
    const result: OFACResult = await runOFACCheck(parseUser(req.body));
    res.json(result);
  }),
);

app.post(
  '/api/list',
  asyncRoute(async (req, res) => {
    const result: ListCheckResult = await runListCheck(parseUser(req.body));
    res.json(result);
  }),
);

app.post(
  '/api/pep',
  asyncRoute(async (req, res) => {
    const result: PEPResult = await runPEPCheck(parseUser(req.body));
    res.json(result);
  }),
);

// Aggregates the three checks and anchors the ZK proof on Midnight.
app.post(
  '/api/anchor',
  asyncRoute(async (req, res) => {
    const body = (req.body ?? {}) as {
      user?: unknown;
      ofac?: OFACResult;
      listCheck?: ListCheckResult;
      pep?: PEPResult;
    };
    const user = parseUser(body.user);
    if (!body.ofac || !body.listCheck || !body.pep) {
      throw new Error('Faltan resultados de checks (ofac/listCheck/pep).');
    }

    const overallStatus = deriveOverallStatus(body.ofac, body.listCheck, body.pep);
    const checkResult: AuthorizationResult = {
      userId: user.userId,
      timestamp: new Date().toISOString(),
      overallStatus,
      ofac: body.ofac,
      listCheck: body.listCheck,
      pep: body.pep,
    };

    const anchored = await anchorAuthorizationProof(checkResult, getDevnetConfig());
    res.json(anchored);
  }),
);

app.listen(PORT, () => {
  const config = getDevnetConfig();
  const mode = config.simulate ? 'SIMULADO (sin red)' : `REAL (${config.node})`;
  console.log(`\n  Fortgate ID — demo KYC`);
  console.log(`  Modo de anclaje: ${mode}`);
  console.log(`  Abre:  http://localhost:${PORT}\n`);
});
