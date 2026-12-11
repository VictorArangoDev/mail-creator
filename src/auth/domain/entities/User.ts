/**
 * Usuario autenticado en el SSO de Cadena.
 * Refleja el contrato de `/auth/userinfo`.
 */
export interface User {
  /** UUID del usuario (claim `sub` del JWT) */
  id: string;
  /** Nombre de usuario (claim `preferred_username`) */
  username: string;
  /** Email (solo desde `/auth/userinfo`) */
  email: string;
  /** Nombre completo (solo desde `/auth/userinfo`) */
  fullName: string;
  /** Roles en la aplicación (claim `roles` del JWT) */
  roles: string[];
  /** Permisos efectivos (claim `permissions` del JWT) */
  permissions: string[];
}

/**
 * Estados posibles del login (contrato SSO §3).
 */
export type LoginStatus =
  | 'authenticated'
  | 'mfa_required'
  | 'password_change_required'
  | 'mfa_enrollment_required';

/**
 * Tokens del SSO. NUNCA viajan al frontend.
 */
export interface SsoTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // 900 = 15 min
  tokenType: 'Bearer';
}

/**
 * Credenciales para login.
 */
export interface LoginCredentials {
  username: string;
  password: string;
}

/**
 * Respuesta normalizada del login (puede traer tokens o un challenge).
 */
export interface SsoLoginResponse {
  status: LoginStatus;
  tokens?: SsoTokens;
  challengeToken?: string;
  message?: string;
}