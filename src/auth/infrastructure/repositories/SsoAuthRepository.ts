import type { IAuthRepository } from '../../domain/ports/IAuthRepository';
import type {
  LoginCredentials,
  SsoLoginResponse,
  SsoTokens,
  User,
} from '../../domain/entities/User';
import { validateJwt } from '../jwt/jwtValidator';

export class SsoAuthRepository implements IAuthRepository {
  private readonly baseUrl = import.meta.env.SSO_BASE_URL || process.env.SSO_BASE_URL;
  private readonly application = import.meta.env.SSO_APPLICATION || process.env.SSO_APPLICATION;
  private readonly timeout = Number(import.meta.env.SSO_TIMEOUT_MS || process.env.SSO_TIMEOUT_MS || 10_000);

  
  private async ssoFetch(path: string, options: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    try {
      return await fetch(`${this.baseUrl}${path}`, {
        ...options,
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
      });
    }finally {
      clearTimeout(timer);
    }
  }

  private async parseError(res: Response): Promise<Error> {
    try {
      const data = await res.json();
      return new Error(data.error?.code ?? `HTTP ${res.status}`);
    } catch {
      return new Error(`HTTP ${res.status}`);
    }
  }

  async login(credentials: LoginCredentials): Promise<SsoLoginResponse> {
    const res = await this.ssoFetch('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: credentials.username,
        password: credentials.password,
        application: this.application,
      }),
    });
    if (!res.ok) throw await this.parseError(res);
    const data = await res.json();
    return this.normalizeLogin(data);
  }

  async verifyMfa(challengeToken: string, code: string): Promise<SsoLoginResponse> {
    const res = await this.ssoFetch('/api/v1/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ challenge_token: challengeToken, code }),
    });
    if (!res.ok) throw await this.parseError(res);
    return this.normalizeLogin(await res.json());
  }

  async changeRequiredPassword(challengeToken: string, newPassword: string): Promise<void> {
    const res = await this.ssoFetch('/api/v1/auth/password/change-required', {
      method: 'POST',
      body: JSON.stringify({
        challenge_token: challengeToken,
        new_password: newPassword,
      }),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  async refresh(refreshToken: string): Promise<SsoTokens> {
    const res = await this.ssoFetch('/api/v1/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) throw await this.parseError(res);
    return this.normalizeTokens((await res.json()).tokens);
  }

  async getUserInfo(accessToken: string): Promise<User> {
    const res = await this.ssoFetch('/api/v1/auth/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) throw await this.parseError(res);
    const data = await res.json();
    return {
      id: data.id,
      username: data.username,
      email: data.email ?? '',
      fullName: data.full_name ?? '',
      roles: data.roles ?? [],
      permissions: data.permissions ?? [],
    };
  }

  async validateAccessToken(accessToken: string): Promise<User | null> {
    const payload = await validateJwt(accessToken);
    if (!payload) return null;
    return {
      id: String(payload.sub),
      username: String(payload.preferred_username),
      email: '',
      fullName: '',
      roles: Array.isArray(payload.roles) ? (payload.roles as string[]) : [],
      permissions: Array.isArray(payload.permissions) ? (payload.permissions as string[]) : [],
    };
  }

  async logout(accessToken: string): Promise<void> {
    await this.ssoFetch('/api/v1/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => {});
  }

  private normalizeLogin(data: any): SsoLoginResponse {
    return {
      status: data.status,
      tokens: data.tokens ? this.normalizeTokens(data.tokens) : undefined,
      challengeToken: data.challenge_token,
      message: data.message,
    };
  }

  private normalizeTokens(data: any): SsoTokens {
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in ?? 900,
      tokenType: data.token_type ?? 'Bearer',
    };
  }
}