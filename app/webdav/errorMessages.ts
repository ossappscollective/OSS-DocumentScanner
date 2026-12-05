import { lc } from '@nativescript-community/l';

export interface WebdavErrorResult {
    title: string;
    message: string;
    shouldIgnore?: boolean;
}

export interface WebdavErrorContext {
    url?: string;
    method?: string;
}

function extractPathHint(url?: string): string {
    if (!url || typeof url !== 'string') {
        return '';
    }
    try {
        const withoutProto = url.replace(/^https?:\/\//i, '');
        const slashIdx = withoutProto.indexOf('/');
        if (slashIdx === -1) {
            return '';
        }
        const rawPath = decodeURIComponent(withoutProto.slice(slashIdx));
        return rawPath.length <= 80 ? rawPath : rawPath.slice(0, 77) + '...';
    } catch {
        return '';
    }
}

/**
 * Strips raw HTML, XML, exception class prefixes, and stack traces
 * so users never see technical dumps in error popups or notifications.
 */
export function stripTechnicalNoise(raw: string): string {
    if (!raw || typeof raw !== 'string') {
        return '';
    }
    let text = raw.trim();

    if (/<\?xml|<!doctype|<html|<d:error|<s:exception/i.test(text)) {
        const msgMatch = /<(?:d:|s:)?message[^>]*>([\s\S]*?)<\/(?:d:|s:)?message>/i.exec(text);
        const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
        text = (msgMatch?.[1] || titleMatch?.[1] || '').trim();
    }

    text = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    text = text.replace(/^(?:[\w$]+\.)*[\w$]*(?:Exception|Error|Throwable):\s*/i, '');
    text = text.replace(/(?:\r?\n|\s+at\s+[\w$.<>]+\s*\()[\s\S]*$/, '').trim();

    return text;
}

/**
 * Converts HTTP/WebDAV errors into clear, non-technical user-facing messages.
 */
export function toWebdavError(error: any, statusCodeOverride?: number, context?: WebdavErrorContext): WebdavErrorResult {
    const statusCode: number | undefined = statusCodeOverride ?? error?.statusCode ?? error?.status;
    const rawMessage = typeof error === 'string' ? error : error?.message || error?.error || '';
    const lower = String(rawMessage).toLowerCase();
    const requestUrl: string = context?.url || error?.requestParams?.url || '';
    const pathHint = extractPathHint(requestUrl);

    if (statusCode === 401 || lower.includes('401 unauthorized') || lower.includes('authentication failed')) {
        return {
            title: lc('webdav_error_auth_title'),
            message: lc('webdav_error_401')
        };
    }

    if (statusCode === 403 || lower.includes('403 forbidden')) {
        return {
            title: lc('webdav_error_access_title'),
            message: pathHint ? `${lc('webdav_error_403')} (${pathHint})` : lc('webdav_error_403')
        };
    }

    if (statusCode === 404 || lower.includes('404 not found')) {
        return {
            title: lc('webdav_error_not_found_title'),
            message: pathHint ? `${lc('webdav_error_404')} (${pathHint})` : lc('webdav_error_404')
        };
    }

    if (statusCode === 405 || lower.includes('405 method not allowed')) {
        return {
            title: lc('webdav_error_config_title'),
            message: lc('webdav_error_405')
        };
    }

    if (statusCode === 409 || lower.includes('409 conflict')) {
        return {
            title: lc('webdav_error_not_found_title'),
            message: lc('webdav_error_409')
        };
    }

    if (statusCode === 408 || statusCode === 504 || lower.includes('timeout') || lower.includes('timed out')) {
        return {
            title: lc('webdav_error_network_title'),
            message: lc('webdav_error_timeout')
        };
    }

    if (statusCode === 413 || lower.includes('payload too large') || lower.includes('request entity too large')) {
        return {
            title: lc('webdav_error_storage_title'),
            message: lc('webdav_error_413')
        };
    }

    if (statusCode === 507 || lower.includes('insufficient storage') || lower.includes('no space left') || lower.includes('quota')) {
        return {
            title: lc('webdav_error_storage_title'),
            message: lc('webdav_error_storage_full')
        };
    }

    if (statusCode === 423 || statusCode === 429 || lower.includes('423 locked') || lower.includes('too many requests')) {
        return {
            title: lc('webdav_error_busy_title'),
            message: lc('webdav_error_locked')
        };
    }

    if (statusCode && statusCode >= 500) {
        return {
            title: lc('webdav_error_server_title'),
            message: `${lc('webdav_error_server')} (HTTP ${statusCode})`
        };
    }

    const cleaned = stripTechnicalNoise(rawMessage);
    if (!cleaned || cleaned.length > 180 || /^[\d\s]+$/.test(cleaned) || /undefined|null|\[object|unknownhost|unable to resolve|ssl|certpath|certificate|econnrefused|econnreset|connectexception|network is unreachable|no_network/i.test(cleaned)) {
        return {
            title: lc('webdav_error'),
            message: statusCode ? `${lc('webdav_error_general')} (HTTP ${statusCode})` : lc('webdav_error_general')
        };
    }

    return {
        title: lc('webdav_error'),
        message: statusCode ? `${cleaned} (HTTP ${statusCode})` : cleaned
    };
}
