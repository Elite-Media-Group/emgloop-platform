// Register Property Repository -- the operator act that records which GitHub repository a registered website
// property's source lives in (Owned Media, 2026-12-14).
//
// WHY AN OPERATOR ACT. Mapping a property to a repository decides which source an AI review reads and where an
// approved change is proposed. A request path must never be able to point one organization's property at a
// repository, so the mapping is recorded here, by a person, for a named organization, and only VERIFIED later
// in-app by an Owner or Admin -- where GitHub itself must confirm the App installation belongs to the repository's
// owner and can read it. A repository or an installation another organization holds is refused, never moved.
//
// It contacts no provider and holds no GitHub credential. Recording (or replacing) a mapping always leaves it
// REGISTERED: a different repository is a different authority and needs verification again.
//
// USAGE
//   npm run register:property-repository -- --organization <slug> --key <property-key> \
//     --repository <owner>/<name> --installation-id <digits> [--base-branch main] [--dry-run]
//
//   DATABASE_URL   the DIRECT (non-pooled) endpoint. Never printed.

import type { SourceRepositoryRegistration } from '@emgloop/database';

export interface RepositoryRegistrar {
  findProperty(organizationId: string, key: string): Promise<{ id: string; key: string } | null>;
  heldElsewhere(organizationId: string, r: SourceRepositoryRegistration): Promise<string[]>;
  problems(r: SourceRepositoryRegistration): string[];
  register(organizationId: string, propertyId: string, r: SourceRepositoryRegistration): Promise<{ outcome: 'REGISTERED' | 'UNCHANGED'; id: string } | { outcome: 'REFUSED'; problems: string[] }>;
}

export interface RunDeps {
  readonly organizations: { findBySlug(slug: string): Promise<{ id: string; slug: string; status: string } | null> };
  readonly registrar: RepositoryRegistrar;
  readonly log: (line: string) => void;
}

export interface RunRequest {
  readonly organization: string;
  readonly key: string;
  readonly repository: string;
  readonly installationId: string;
  readonly baseBranch: string;
  readonly dryRun: boolean;
}

const line = (o: Record<string, unknown>) => JSON.stringify(o);

export function parseArgs(argv: readonly string[]): RunRequest {
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1]! : '';
  };
  return { organization: get('--organization'), key: get('--key'), repository: get('--repository'), installationId: get('--installation-id'), baseBranch: get('--base-branch') || 'main', dryRun: argv.includes('--dry-run') };
}

export async function runRegisterPropertyRepository(req: RunRequest, deps: RunDeps): Promise<{ outcome: 'WOULD_REGISTER' | 'REGISTERED' | 'UNCHANGED' | 'REFUSED' | 'FAILED_PRECONDITION'; problems: string[] }> {
  const [owner = '', name = '', extra] = req.repository.split('/');
  const registration: SourceRepositoryRegistration = { owner, name, installationId: req.installationId, baseBranch: req.baseBranch };
  const shape = [...(extra !== undefined ? ['REPOSITORY_SHAPE'] : []), ...deps.registrar.problems(registration)];
  if (shape.length) {
    deps.log(line({ event: 'REFUSED', problems: shape }));
    return { outcome: 'REFUSED', problems: shape };
  }
  const org = await deps.organizations.findBySlug(req.organization);
  if (!org || ['SUSPENDED', 'CANCELED'].includes(org.status)) {
    deps.log(line({ event: 'PRECONDITION_FAILED', reason: org ? 'ORGANIZATION_NOT_ACTIVE' : 'ORGANIZATION_NOT_FOUND' }));
    return { outcome: 'FAILED_PRECONDITION', problems: [org ? 'ORGANIZATION_NOT_ACTIVE' : 'ORGANIZATION_NOT_FOUND'] };
  }
  const property = await deps.registrar.findProperty(org.id, req.key);
  if (!property) {
    deps.log(line({ event: 'REFUSED', problems: ['PROPERTY_NOT_FOUND'] }));
    return { outcome: 'REFUSED', problems: ['PROPERTY_NOT_FOUND'] };
  }
  const held = await deps.registrar.heldElsewhere(org.id, registration);
  if (held.length) {
    deps.log(line({ event: 'REFUSED', problems: held }));
    return { outcome: 'REFUSED', problems: held };
  }
  if (req.dryRun) {
    deps.log(line({ event: 'DRY_RUN', property: property.key, repository: `${owner}/${name}`, baseBranch: req.baseBranch, result: 'WOULD_REGISTER', state: 'REGISTERED (verify in Owned Media)' }));
    return { outcome: 'WOULD_REGISTER', problems: [] };
  }
  const result = await deps.registrar.register(org.id, property.id, registration);
  deps.log(line({ event: 'RESULT', property: property.key, repository: `${owner}/${name}`, outcome: result.outcome, ...(result.outcome === 'REFUSED' ? { problems: result.problems } : {}) }));
  return result.outcome === 'REFUSED' ? { outcome: 'REFUSED', problems: result.problems } : { outcome: result.outcome, problems: [] };
}

async function main(): Promise<number> {
  const log = (l: string) => process.stdout.write(l + '\n');
  if (!process.env.DATABASE_URL?.trim()) {
    log(line({ event: 'PRECONDITION_FAILED', reason: 'missing environment', missing: 'DATABASE_URL' }));
    return 2;
  }
  const { prisma, OwnedMediaRepository, WebPropertyRepository, sourceRepositoryRegistrationProblems } = await import('@emgloop/database');
  try {
    const repo = new OwnedMediaRepository(prisma);
    const properties = new WebPropertyRepository(prisma);
    const result = await runRegisterPropertyRepository(parseArgs(process.argv.slice(2)), {
      organizations: { findBySlug: (slug) => prisma.organization.findUnique({ where: { slug }, select: { id: true, slug: true, status: true } }) },
      registrar: {
        findProperty: async (orgId, key) => {
          const p = await properties.findForOrganization(orgId, key);
          return p ? { id: p.id, key: p.key } : null;
        },
        heldElsewhere: (orgId, r) => repo.repositoryHeldElsewhere(orgId, r),
        problems: sourceRepositoryRegistrationProblems,
        register: (orgId, propertyId, r) => repo.registerSourceRepository(orgId, propertyId, r, null),
      },
      log,
    });
    return result.outcome === 'REFUSED' || result.outcome === 'FAILED_PRECONDITION' ? 1 : 0;
  } finally {
    await prisma.$disconnect();
  }
}

const ENTRY_POINT = /[\\/]register-property-repository\.ts$/;
if (process.argv[1] && ENTRY_POINT.test(process.argv[1])) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      process.stdout.write(line({ event: 'RUN_FAILED', reason: 'UNEXPECTED' }) + '\n');
      process.exitCode = 1;
    },
  );
}
