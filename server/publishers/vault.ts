import crypto from 'crypto';
import type { PublishingPlatform } from '../../src/types.ts';
import { PublishingError } from './types.ts';

export const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);

export function getPublishingVaultKey(requestedVersion?: string): {
  key: Buffer;
  keyVersion: 'v1-env' | 'v1-session';
  usesPersistentSecret: boolean;
} {
  const configured = (
    process.env.PUBLISHING_CREDENTIAL_SECRET ||
    process.env.WORDPRESS_CREDENTIAL_SECRET ||
    ''
  ).trim();

  if (configured.length >= 16) {
    if (requestedVersion === 'v1-session') {
      throw new PublishingError(
        'Your saved publishing credentials used a temporary session key before the persistent secret was configured. Please re-enter your API credential in Publishing Settings.',
        409
      );
    }
    return {
      key: crypto.createHash('sha256').update(configured, 'utf8').digest(),
      keyVersion: 'v1-env',
      usesPersistentSecret: true,
    };
  }

  if (requestedVersion === 'v1-env') {
    throw new PublishingError(
      'WORDPRESS_CREDENTIAL_SECRET (or PUBLISHING_CREDENTIAL_SECRET) is missing on the server, so previously encrypted credentials cannot be decrypted. Configure it in Settings > Secrets or reconnect your platform.',
      409
    );
  }

  return {
    key: EPHEMERAL_SESSION_SECRET,
    keyVersion: 'v1-session',
    usesPersistentSecret: false,
  };
}

export interface EncryptedIntegrationEnvelope {
  platform: PublishingPlatform;
  siteUrl: string;
  siteHost: string;
  accountLabel: string;
  wpUsername?: string;
  encryptedSecret: string;
  encryptedPassword?: string;
  iv: string;
  authTag: string;
  keyVersion: 'v1-env' | 'v1-session';
  usesPersistentSecret: boolean;
}

export function encryptIntegrationSecret(params: {
  userId: string;
  platform: PublishingPlatform;
  siteUrl: string;
  siteHost: string;
  accountLabel: string;
  secret: string;
}): EncryptedIntegrationEnvelope {
  const { key, keyVersion, usesPersistentSecret } = getPublishingVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const aad =
    params.platform === 'wordpress'
      ? `${params.userId}:${params.siteHost}:wordpress-v1`
      : `${params.userId}:${params.siteHost}:${params.platform}-v1`;
  cipher.setAAD(Buffer.from(aad, 'utf8'));

  const encrypted = Buffer.concat([cipher.update(params.secret, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const encryptedBase64 = encrypted.toString('base64');

  const envelope: EncryptedIntegrationEnvelope = {
    platform: params.platform,
    siteUrl: params.siteUrl,
    siteHost: params.siteHost,
    accountLabel: params.accountLabel,
    encryptedSecret: encryptedBase64,
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion,
    usesPersistentSecret,
  };

  if (params.platform === 'wordpress') {
    envelope.wpUsername = params.accountLabel;
    envelope.encryptedPassword = encryptedBase64;
  }

  return envelope;
}

export function decryptIntegrationSecret(params: {
  userId: string;
  platform: PublishingPlatform;
  siteHost: string;
  encryptedSecret: string;
  iv: string;
  authTag: string;
  keyVersion: string;
}): string {
  const { key } = getPublishingVaultKey(params.keyVersion);
  const iv = Buffer.from(params.iv, 'base64');
  const authTag = Buffer.from(params.authTag, 'base64');
  const ciphertext = Buffer.from(params.encryptedSecret, 'base64');

  const tryDecrypt = (aad: string): string => {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    if (!plaintext) {
      throw new Error('Empty plaintext');
    }
    return plaintext;
  };

  const primaryAad =
    params.platform === 'wordpress'
      ? `${params.userId}:${params.siteHost}:wordpress-v1`
      : `${params.userId}:${params.siteHost}:${params.platform}-v1`;

  try {
    return tryDecrypt(primaryAad);
  } catch {
    if (params.platform === 'wordpress') {
      try {
        return tryDecrypt(`${params.userId}:${params.siteHost}:wordpress-v1`);
      } catch {
        // Fall through to unified error below
      }
    }
    throw new PublishingError(
      'Unable to decrypt your saved platform credential. Please re-enter it in Publishing Settings.',
      409
    );
  }
}
