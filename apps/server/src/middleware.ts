import type { Request, Response, NextFunction } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { ERROR_CODES, TwiggyError } from "@twiggy/shared";
import { resolveUserByBearerToken } from "@twiggy/commerce";
import type { Database } from "@twiggy/database";
import type { AuthInstance } from "./auth.js";

export interface AuthenticatedRequest extends Request {
  authUser?: {
    userId: string;
    email?: string;
    name?: string;
    isEvalUser?: boolean;
    authType: "bearer" | "session";
    rawBearerToken?: string;
  };
  requestId?: string;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export function createAuthMiddleware(db: Database, auth: AuthInstance) {
  return {
    /**
     * Requires authentication via EITHER our SHA-256 hashed Bearer token (`tg_...`)
     * OR a Better Auth session cookie / Better Auth bearer session.
     */
    requireAuth: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const bearer = extractBearerToken(req);
        if (bearer) {
          const tokenUser = await resolveUserByBearerToken(db, bearer);
          if (tokenUser) {
            req.authUser = {
              userId: tokenUser.userId,
              isEvalUser: tokenUser.isEvalUser,
              authType: "bearer",
              rawBearerToken: bearer,
            };
            return next();
          }
        }

        if (bearer?.startsWith("tg_")) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid or expired token." } });
        const sess = await auth.api.getSession({
          headers: fromNodeHeaders(req.headers),
        });
        if (sess?.user?.id) {
          req.authUser = {
            userId: sess.user.id,
            email: sess.user.email,
            name: sess.user.name,
            authType: "session",
          };
          return next();
        }

        return res.status(401).json(
          new TwiggyError({
            code: ERROR_CODES.UNAUTHORIZED,
            message: "Authentication required. Sign in or provide a valid Bearer token.",
            httpStatus: 401,
          }).toPublicJson(),
        );
      } catch (err) {
        return next(err);
      }
    },

    /**
     * Strict Bearer-only middleware for `/mcp` per the competition specification.
     */
    requireMcpBearer: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const bearer = extractBearerToken(req);
        if (!bearer) {
          return res.status(401).json({
            jsonrpc: "2.0",
            error: {
              code: -32001,
              message: "UNAUTHORIZED: Missing Authorization: Bearer <token> header.",
            },
            id: null,
          });
        }

        const tokenUser = await resolveUserByBearerToken(db, bearer);
        if (!tokenUser) {
          return res.status(401).json({
            jsonrpc: "2.0",
            error: {
              code: -32001,
              message: "UNAUTHORIZED: Invalid, revoked, or expired Bearer token.",
            },
            id: null,
          });
        }

        req.authUser = {
          userId: tokenUser.userId,
          isEvalUser: tokenUser.isEvalUser,
          authType: "bearer",
          rawBearerToken: bearer,
        };
        return next();
      } catch (err) {
        return next(err);
      }
    },
  };
}
