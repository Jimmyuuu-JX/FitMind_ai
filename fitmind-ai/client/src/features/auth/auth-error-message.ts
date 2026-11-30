import { HttpClientError } from "../../services/http-client";

/** A failure without its own branch: temporary, and never a credential error. */
const TEMPORARY_FAILURE_MESSAGE = "暂时没能完成，请稍后再试。";

/**
 * Map an auth request failure to user-facing Chinese copy.
 *
 * @param error - Unknown rejection value from an auth API call
 * @returns Message safe to render in the auth screen
 *
 * @remarks
 * Shown under both 登录失败 and 注册失败, so the copy names neither action.
 * Nothing here returns the server's or the HTTP client's own message: both are
 * English, so a failure without its own branch gets a generic temporary
 * message instead (docs/UI_SPEC.md 4.0, 5).
 */
export function getReadableAuthErrorMessage(error: unknown): string {
  if (!(error instanceof HttpClientError)) {
    return TEMPORARY_FAILURE_MESSAGE;
  }

  if (error.code === "NETWORK_ERROR") {
    return "连不上 FitMind，请检查网络后再试一次。";
  }

  // Invite-only deployments close registration server-side.
  if (error.code === "REGISTRATION_CLOSED") {
    return "当前为邀请制，暂不开放注册。请联系管理员开通账号后登录。";
  }

  if (
    error.status === 409 ||
    error.message === "An account with this email already exists."
  ) {
    return "这个邮箱已经注册过了，请直接登录或更换邮箱。";
  }

  if (error.message === "Invalid email or password.") {
    return "账号或密码错误，请重新输入。";
  }

  if (error.status === 429 || error.code === "RATE_LIMITED") {
    return "尝试次数太多了，请稍等一会儿再试。";
  }

  // Only registration sends a consent. The form keeps the policy it read when
  // the page loaded and never reads it again, so the way forward is a refresh.
  if (error.code === "CONSENT_REQUIRED") {
    return error.details?.["expected_policy_version"] !== undefined
      ? "隐私政策已经更新。请刷新页面，阅读新版本后再创建账号。"
      : "创建账号需要先同意跨境存储。请刷新页面，勾选同意项后再试。";
  }

  if (error.status === 400 || error.code === "VALIDATION_ERROR") {
    return "填写的内容格式不对，请检查后再试。";
  }

  if (error.status !== undefined && error.status >= 500) {
    return "FitMind 暂时出了点问题，请稍后再试。";
  }

  return TEMPORARY_FAILURE_MESSAGE;
}
