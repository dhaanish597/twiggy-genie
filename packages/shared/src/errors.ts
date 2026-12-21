import type { ErrorCode } from "./constants.js";

export class TwiggyError extends Error {
  public readonly code: ErrorCode;
  public readonly httpStatus: number;
  public readonly userMessage: string;
  public readonly details?: Record<string, unknown>;
  public readonly retryable: boolean;

  constructor(params: {
    code: ErrorCode;
    message: string;
    userMessage?: string;
    httpStatus?: number;
    details?: Record<string, unknown>;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = "TwiggyError";
    this.code = params.code;
    this.httpStatus = params.httpStatus ?? 400;
    this.userMessage = params.userMessage ?? params.message;
    this.details = params.details;
    this.retryable = params.retryable ?? false;
  }

  toPublicJson(): {
    error: {
      code: ErrorCode;
      message: string;
      details?: Record<string, unknown>;
      retryable: boolean;
    };
  } {
    return {
      error: {
        code: this.code,
        message: this.userMessage,
        ...(this.details ? { details: this.details } : {}),
        retryable: this.retryable,
      },
    };
  }
}
