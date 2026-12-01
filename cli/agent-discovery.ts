import { CliError, validateOrigin } from './auth';

export const walletSessionGrant = 'urn:walletgate:oauth:grant-type:wallet-session';
export const agentTokenPath = '/api/auth/oauth2/token';

export async function verifyAgentProvider(input: string): Promise<string> {
  let origin: string;
  try {
    origin = validateOrigin(input);
  } catch {
    throw new CliError('Configure a trusted HTTPS WalletGate origin, or an explicit HTTP loopback test origin.', 2);
  }
  if (origin.startsWith('https:') && process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new CliError('WalletGate discovery requires TLS certificate verification.', 3);
  }

  try {
    const issuer = origin + '/api/auth';
    const response = await fetch(issuer + '/.well-known/openid-configuration', {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { accept: 'application/json' },
    });
    if (!response.ok || !response.body) throw new Error();
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 64 * 1024) {
        void reader.cancel().catch(() => {});
        throw new Error();
      }
      chunks.push(value);
    }
    const metadata = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (metadata.issuer !== issuer ||
        metadata.token_endpoint !== origin + agentTokenPath ||
        metadata.revocation_endpoint !== issuer + '/oauth2/revoke' ||
        !Array.isArray(metadata.grant_types_supported) ||
        !metadata.grant_types_supported.includes(walletSessionGrant)) throw new Error();
    return issuer;
  } catch {
    throw new CliError('WalletGate compatibility check failed. Check TLS, discovery endpoint bindings, and the enabled wallet-session agent profile.', 3);
  }
}
