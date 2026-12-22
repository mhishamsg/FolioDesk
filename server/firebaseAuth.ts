import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface AuthenticatedFirebaseUser {
  uid: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      firebaseUser?: AuthenticatedFirebaseUser;
    }
  }
}

let cachedAdminApp: App | null = null;

function getFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    const projectId = raw.projectId?.trim();
    if (!projectId || projectId === 'remixed-project-id') return null;
    return projectId;
  } catch {
    return null;
  }
}

function getFirebaseAdminApp(): App {
  if (cachedAdminApp) return cachedAdminApp;
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing or not initialized.');
  }
  cachedAdminApp = getApps().length ? getApp() : initializeApp({ projectId });
  return cachedAdminApp;
}

export async function requireFirebaseAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization ?? '';
    const spaceIdx = authHeader.indexOf(' ');
    const scheme = spaceIdx === -1 ? '' : authHeader.slice(0, spaceIdx);
    const token = spaceIdx === -1 ? '' : authHeader.slice(spaceIdx + 1).trim();
    if (scheme.toLowerCase() !== 'bearer' || !token) {
      res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
      return;
    }

    const adminApp = getFirebaseAdminApp();
    // verifyIdToken(token) without checkRevoked requires no IAM permissions and works on Starter Tier.
    const decoded = await getAuth(adminApp).verifyIdToken(token);

    if (!decoded.uid || decoded.email_verified !== true) {
      res.status(403).json({
        error: 'Verified Google account required to access this workspace.',
      });
      return;
    }

    req.firebaseUser = {
      uid: decoded.uid,
      email: decoded.email || '',
    };
    next();
  } catch {
    res.status(401).json({
      error: 'Your session has expired or is invalid. Please sign in with Google again.',
    });
  }
}
