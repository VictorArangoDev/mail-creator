import type {
  LoginCredentials,
  SsoLoginResponse,
  SsoTokens,
  User,
} from '../entities/User';

export interface IAuthRepository {
  /** Login contra el SSO (retorna tokens o challenge). */
  login(credentials: LoginCredentials): Promise<SsoLoginResponse>;

  /** Verifica el código MFA y completa el login. */
  verifyMfa(challengeToken: string, code: string): Promise<SsoLoginResponse>;

  /** Cambia la contraseña obligatoria y cierra sesiones. */
  changeRequiredPassword(challengeToken: string, newPassword: string): Promise<void>;

  /** Renueva el access token. */
  refresh(refreshToken: string): Promise<SsoTokens>;

  /** Obtiene info del usuario (fullName, email, roles, permisos). */
  getUserInfo(accessToken: string): Promise<User>;

  /** Valida un access token localmente (JWKS, sin red salvo cache). */
  validateAccessToken(accessToken: string): Promise<User | null>;

  /** Cierra sesión en el SSO. */
  logout(accessToken: string): Promise<void>;
}