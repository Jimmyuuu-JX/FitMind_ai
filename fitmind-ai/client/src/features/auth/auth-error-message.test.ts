import { describe, expect, it } from "vitest";

import {
  HttpClientError,
  type HttpClientErrorOptions,
} from "../../services/http-client";
import { getReadableAuthErrorMessage } from "./auth-error-message";

const INVALID_CREDENTIALS = "账号或密码错误，请重新输入。";

function readable(options: HttpClientErrorOptions): string {
  return getReadableAuthErrorMessage(new HttpClientError(options));
}

describe("getReadableAuthErrorMessage", () => {
  // Regression pin for the "English leaks into a Chinese screen" failure mode:
  // without a branch the fallback would render "Registration is invite-only."
  it("translates a closed-registration rejection", () => {
    expect(
      readable({
        status: 403,
        code: "REGISTRATION_CLOSED",
        message: "Registration is invite-only.",
      }),
    ).toBe("当前为邀请制，暂不开放注册。请联系管理员开通账号后登录。");
  });

  it("translates a duplicate email rejection", () => {
    expect(
      readable({
        status: 409,
        code: "VALIDATION_ERROR",
        message: "An account with this email already exists.",
      }),
    ).toBe("这个邮箱已经注册过了，请直接登录或更换邮箱。");
  });

  it("translates invalid credentials", () => {
    expect(
      readable({
        status: 401,
        code: "UNAUTHORIZED",
        message: "Invalid email or password.",
      }),
    ).toBe(INVALID_CREDENTIALS);
  });

  // The HTTP client's own wording for a fetch that never got an answer.
  it("says the server could not be reached when the network fails", () => {
    expect(
      readable({
        code: "NETWORK_ERROR",
        message:
          "Unable to reach the server. Check that the FitMind API is running.",
      }),
    ).toBe("连不上 FitMind，请检查网络后再试一次。");
  });

  it("asks the user to wait when rate limited", () => {
    expect(
      readable({
        status: 429,
        code: "RATE_LIMITED",
        message: "Rate limited.",
        details: { retry_after_seconds: 60 },
      }),
    ).toBe("尝试次数太多了，请稍等一会儿再试。");
  });

  it("asks for a refresh when the privacy policy changed under the form", () => {
    expect(
      readable({
        status: 422,
        code: "CONSENT_REQUIRED",
        message:
          "The privacy policy has changed since this page was loaded. Reload and read the current version before consenting.",
        details: {
          consent_type: "cross_border_transfer",
          expected_policy_version: "2026-09-01",
        },
      }),
    ).toBe("隐私政策已经更新。请刷新页面，阅读新版本后再创建账号。");
  });

  it("asks for a refresh when the server wants a consent the form did not show", () => {
    expect(
      readable({
        status: 422,
        code: "CONSENT_REQUIRED",
        message:
          "Creating an account on this instance requires consent to storing your data outside mainland China.",
        details: { consent_type: "cross_border_transfer" },
      }),
    ).toBe("创建账号需要先同意跨境存储。请刷新页面，勾选同意项后再试。");
  });

  it("translates a request the server could not validate", () => {
    expect(
      readable({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
      }),
    ).toBe("填写的内容格式不对，请检查后再试。");
  });

  it("uses product-safe copy for server failures", () => {
    expect(
      readable({
        status: 500,
        code: "INTERNAL_ERROR",
        message: "Internal server error.",
      }),
    ).toBe("FitMind 暂时出了点问题，请稍后再试。");
  });

  // A proxy's HTML error page is unreadable JSON, still a server fault.
  it("treats an unreadable gateway error as a server failure", () => {
    expect(
      readable({
        status: 502,
        code: "INVALID_RESPONSE",
        message: "The server returned an unreadable response.",
      }),
    ).toBe("FitMind 暂时出了点问题，请稍后再试。");
  });

  it("falls back to a generic temporary message for an unmapped failure", () => {
    expect(
      readable({
        status: 404,
        code: "NOT_FOUND",
        message: "The requested resource could not be found.",
      }),
    ).toBe("暂时没能完成，请稍后再试。");
  });

  it("falls back to a generic temporary message for non-HTTP rejections", () => {
    expect(getReadableAuthErrorMessage(new Error("boom"))).toBe(
      "暂时没能完成，请稍后再试。",
    );
  });

  // docs/UI_SPEC.md 4.0: server and network faults must not pose as a
  // credential error, and no branch may hand back the English source text.
  it("never shows English or a credential error for a server or network fault", () => {
    const faults: HttpClientErrorOptions[] = [
      { code: "NETWORK_ERROR", message: "Unable to reach the server." },
      {
        code: "NETWORK_ERROR",
        message: "The request was cancelled before it completed.",
      },
      { status: 429, code: "RATE_LIMITED", message: "Rate limited." },
      {
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
      },
      {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Missing authentication credentials.",
      },
      {
        status: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to access this resource.",
      },
      { status: 503, code: "INTERNAL_ERROR", message: "Service unavailable." },
      {
        status: 200,
        code: "INVALID_RESPONSE",
        message: "The server response is missing the expected data payload.",
      },
    ];

    for (const fault of faults) {
      const message = readable(fault);

      expect(message, fault.message).not.toBe(INVALID_CREDENTIALS);
      expect(message.replaceAll("FitMind", ""), fault.message).not.toMatch(
        /[A-Za-z]/,
      );
    }
  });
});
