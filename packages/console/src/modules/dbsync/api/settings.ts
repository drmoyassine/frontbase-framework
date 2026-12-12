import axios from 'axios'
import { getApiBase } from '@/lib/edition'
import {
    RedisSettings,
    RedisTestResult,

    PrivacySettings,
    SecuritySettings,
    EmailProviderSettings,
    AdminInviteRequest,
    AdminInviteResponse
} from '../types'

// Settings routes are mounted directly under /api.
const mainApi = axios.create({
    baseURL: `${getApiBase()}/api`,
    headers: {
        'Content-Type': 'application/json',
    },
})

export const settingsApi = {
    getRedis: () => mainApi.get<RedisSettings>('/settings/redis/'),
    updateRedis: (data: Partial<RedisSettings>) => mainApi.put<RedisSettings>('/settings/redis/', data),
    testRedis: (data: Partial<RedisSettings>) => mainApi.post<RedisTestResult>('/settings/redis/test/', data),



    // Privacy & Tracking
    getPrivacy: () => mainApi.get<PrivacySettings>('/settings/privacy/'),
    updatePrivacy: (data: PrivacySettings) => mainApi.put<PrivacySettings>('/settings/privacy/', data),

    // Security — audit-log full-IP retention (Post-sprint 2.1)
    getSecurity: () => mainApi.get<SecuritySettings>('/settings/security/'),
    updateSecurity: (data: SecuritySettings) => mainApi.put<SecuritySettings>('/settings/security/', data),

    // Email Provider
    getEmail: () => mainApi.get<EmailProviderSettings>('/settings/email'),
    updateEmail: (data: Partial<EmailProviderSettings>) => mainApi.put<EmailProviderSettings>('/settings/email', data),

    // Admin Invites
    sendAdminInvite: (data: AdminInviteRequest) => mainApi.post<AdminInviteResponse>('/settings/invites', data),
}
