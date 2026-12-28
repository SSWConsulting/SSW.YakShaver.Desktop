import type { ErrorCodeFields } from "../../../shared/types/backend-message";

export interface TokenData {
  accessToken: string;
  refreshToken: string;
  idToken?: string;
  expiresAt: number;
  scope: string[];
}

export interface UserInfo {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  channelName?: string;
}

export interface AuthResult extends ErrorCodeFields {
  success: boolean;
  userInfo?: UserInfo;
  error?: string;
}

export enum AuthStatus {
  NOT_AUTHENTICATED = "not_authenticated",
  AUTHENTICATING = "authenticating",
  AUTHENTICATED = "authenticated",
  ERROR = "error",
}

export interface AuthState extends ErrorCodeFields {
  status: AuthStatus;
  userInfo?: UserInfo;
  error?: string;
}

export type VideoUploadOrigin = "upload" | "external";

export interface VideoUploadResult extends ErrorCodeFields {
  success: boolean;
  data?: {
    videoId: string;
    title: string;
    description: string;
    url: string;
    duration?: number;
  };
  origin?: VideoUploadOrigin;
  error?: string;
}

export interface YouTubeSnippetUpdate {
  title: string;
  description: string;
  tags?: string[];
  categoryId?: string;
  defaultLanguage?: string;
}

export interface YouTubeConfig {
  clientId: string;
  clientSecret: string;
}
