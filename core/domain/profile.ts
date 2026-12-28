import type{Mode}from'./types';
export interface Profile{id:string;name:string;country:string;language:string;currency:string;timezone:string;mode:Mode;isActive:boolean;createdAt:string;updatedAt:string}
export interface CreateProfileInput{name:string;country:string;language:string;currency:string;timezone:string;mode:Mode}
export interface IntegrationState{id:string;profileId:string;integration:string;enabled:boolean;mode:Mode;status:'NOT_CONFIGURED'|'CONNECTING'|'CONNECTED'|'DISCONNECTED'|'EXPIRED'|'INSUFFICIENT_PERMISSION'|'LIMIT_REACHED'|'ATTENTION'|'UNAVAILABLE'|'ERROR';capabilities:string[];lastHealthAt:string|null;lastError:string|null;createdAt:string;updatedAt:string}
export interface CredentialReference{id:string;profileId:string;integration:string;keyName:string;storageRef:string;status:string;scopes:string[];expiresAt:string|null;lastValidatedAt:string|null;createdAt:string;updatedAt:string}
