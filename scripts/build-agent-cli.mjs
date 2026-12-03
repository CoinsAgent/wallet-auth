import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, version as esbuildVersion } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = resolve(process.argv[2] ?? resolve(root, 'dist/agent-cli'));
const skill = '.agents/skills/agent-auth';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const inputs = ['cli', 'docs/AGENT_CLI_LICENSE.md', skill, 'package.json', 'package-lock.json', 'scripts/build-agent-cli.mjs'];
if (git('status', '--porcelain', '--untracked-files=all', '--', ...inputs)) {
  throw new Error('Commit the CLI build inputs before creating an artifact.');
}

const artifact = 'agent-cli.mjs';
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['cli/agent-distribution.ts'],
  outfile: resolve(out, artifact),
  platform: 'node',
  target: 'node22.22',
  format: 'esm',
  bundle: true,
  metafile: true,
  legalComments: 'inline',
  write: true,
});

const lock = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'));
const pkgNames = new Set();
const outputInputs = Object.values(metafile.outputs).flatMap(output => Object.entries(output.inputs));
for (const [input, { bytesInOutput }] of outputInputs) {
  if (!bytesInOutput) continue;
  if (input.startsWith('cli/')) continue;
  const packagePath = input.match(/^(.*?node_modules\/(?:@[^/]+\/)?[^/]+)(?=\/(?!.*node_modules\/))/)?.[1];
  if (!packagePath || !lock.packages[packagePath]?.integrity) {
    throw new Error('Unexpected source in the WalletGate CLI bundle: ' + input);
  }
  pkgNames.add(packagePath);
}

const dependencies = [];
const identifiers = new Set();
const licenses = [];
const auditPackages = {};
for (const path of [...pkgNames].sort()) {
  const { version, resolved, integrity } = lock.packages[path];
  const name = path.split('node_modules/').at(-1);
  const directory = resolve(root, path);
  const { license } = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
  if (typeof license !== 'string') throw new Error('Missing third-party license metadata for ' + name);
  const identifier = name + '@' + version;
  if (identifiers.has(identifier)) continue;
  identifiers.add(identifier);
  const licenseNames = (await readdir(directory)).filter(name => /^(license|copying|notice)(\.|$)/i.test(name)).sort();
  if (!licenseNames.length) throw new Error('Missing third-party license for ' + name);
  dependencies.push({ name, version, license, integrity, resolved });
  if (auditPackages['node_modules/' + name]) throw new Error('Audit package has multiple bundled versions: ' + name);
  auditPackages['node_modules/' + name] = { version, resolved, integrity };
  for (const file of licenseNames) {
    licenses.push('# ' + name + '@' + version + ' / ' + file + '\n\n' +
      await readFile(resolve(directory, file), 'utf8'));
  }
}

await writeFile(resolve(out, 'third-party.txt'), licenses.join('\n\n'));
await cp(resolve(root, 'docs/AGENT_CLI_LICENSE.md'), resolve(out, 'LICENSE'));
for (const file of ['SKILL.md', 'references/workflow.md']) {
  const destination = resolve(out, 'skill', file);
  await mkdir(dirname(destination), { recursive: true });
  await cp(resolve(root, skill, file), destination);
}
const auditLock = {
  name: 'walletgate-agent-bundled-dependencies',
  version: '0.0.0',
  lockfileVersion: 3,
  requires: true,
  packages: {
    '': {
      name: 'walletgate-agent-bundled-dependencies',
      version: '0.0.0',
      dependencies: Object.fromEntries(dependencies.map(({ name, version }) => [name, version])),
    },
    ...auditPackages,
  },
};
await writeFile(resolve(out, 'audit-lock.json'), JSON.stringify(auditLock, null, 2) + '\n');

const files = {};
for (const file of [artifact, 'third-party.txt', 'LICENSE', 'audit-lock.json', 'skill/SKILL.md', 'skill/references/workflow.md']) {
  files[file] = createHash('sha256').update(await readFile(resolve(out, file))).digest('hex');
}
const manifest = {
  schema: 1,
  repository: 'https://github.com/CoinsAgent/wallet-auth',
  commit: git('rev-parse', 'HEAD'),
  sourceTree: git('rev-parse', 'HEAD^{tree}'),
  esbuild: esbuildVersion,
  license: 'MIT',
  dependencies,
  files,
};
await writeFile(resolve(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Built WalletGate CLI artifact for ' + manifest.commit);
