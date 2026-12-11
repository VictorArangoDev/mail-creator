// Tipos
export type { User, LoginStatus, LoginCredentials, SsoTokens } from './domain/entities/User';

// Session helpers
export { getSessionCookie, setSessionCookie, clearSessionCookie, hasSessionCookie } from './infrastructure/session/sessionStore';
export type { SessionData } from './infrastructure/session/sessionStore';

// Permissions
export { hasPermission, hasRole, hasAnyPermission } from './domain/permissions';

// Componentes
export { LoginForm } from './presentation/components/LoginForm';
export { UserBadge } from './presentation/components/UserBadge';