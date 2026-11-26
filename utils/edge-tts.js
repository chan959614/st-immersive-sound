// @ts-nocheck
// ═══════════════════════════════════════════════════════════
//  Edge TTS 引擎模块（OpenAI 兼容接口）
//  对接自建 edge-tts-worker 等 OpenAI /v1/audio/speech 兼容服务
//  对外接口：
//    - EDGE_VOICES / EDGE_STYLE_MAP / EDGE_DEFAULTS
//    - resolveEdgeSpeechUrl(baseUrl)
//    - rateToOpenAiSpeed(rate)
//    - testEdgeConnection(opts) / pingEdgeServers(force)
//    - getAvailableServers() / getLastPingResult()
//    - requestEdgeTTS(text, opts)  返回 { blobUrl, blob, server }
//    - findEdgeVoiceByName(name) / listEdgeSpeakers() / validateEdgeStyle()
//    - loadEdgePingFromSettings() / saveEdgePingToSettings() (兼容保留)
// ═══════════════════════════════════════════════════════════

import { extension_settings } from '../../../../extensions.js';
import { extensionName } from './config.js';

const TIMEOUT_MS = 30000;
const TIMEOUT_RETRY_COUNT = 1;
const PING_TIMEOUT_MS = 15000;

export const EDGE_DEFAULTS = {
    baseUrl: '',
    apiKey: '',
    model: 'tts-1',
    responseFormat: 'mp3',
    voice: 'zh-CN-XiaoxiaoNeural',
    narrationVoice: 'zh-CN-XiaoxiaoNeural',
    rate: 0,
    pitch: 0,
    volumeDelta: 0,
};

// ── 风格 ID → 中文名映射（兼容旧模块引用） ────────────────
export const EDGE_STYLE_MAP = {
    'general': '通用',
    'assistant': '助手',
    'chat': '闲聊',
    'customerservice': '客服',
    'newscast': '新闻播报',
    'affectionate': '亲切',
    'angry': '愤怒',
    'calm': '平静',
    'cheerful': '开朗',
    'disgruntled': '不满',
    'fearful': '恐惧',
    'gentle': '温柔',
    'lyrical': '抒情',
    'sad': '悲伤',
    'serious': '严肃',
    'poetry-reading': '诗歌朗诵',
    'livecommercial': '直播带货',
    'embarrassed': '尴尬',
    'depressed': '低落',
    'envious': '嫉妒',
    'narration-relaxed': '旁白-轻松',
    'sports-commentary': '体育解说',
    'sports-commentary-excited': '体育解说-激动',
    'narration-professional': '旁白-专业',
    'newscast-casual': '新闻-随意',
    'newscast-formal': '新闻-正式',
    'advertisement-upbeat': '广告-欢快',
    'documentary-narration': '纪录片旁白',
    'excited': '兴奋',
    'friendly': '友好',
    'terrified': '惊恐',
    'shouting': '喊叫',
    'unfriendly': '冷淡',
    'whispering': '耳语',
    'hopeful': '期待',
    'empathetic': '共情',
};

// ── 可用音色列表 ──────────────────────────────────────────
export const EDGE_VOICES = [
    // 中文（普通话）- 女声
    { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaoyiNeural', name: '晓伊', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaochenNeural', name: '晓辰', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaohanNeural', name: '晓涵', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaomengNeural', name: '晓梦', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaomoNeural', name: '晓墨', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaoqiuNeural', name: '晓秋', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaoruiNeural', name: '晓睿', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaoshuangNeural', name: '晓双（儿童）', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaoxuanNeural', name: '晓萱', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaoyanNeural', name: '晓颜', lang: '中文', gender: 'Female', styles: ['general'] },
    { id: 'zh-CN-XiaozhenNeural', name: '晓甄', lang: '中文', gender: 'Female', styles: ['general'] },
    // 中文（普通话）- 男声
    { id: 'zh-CN-YunxiNeural', name: '云希', lang: '中文', gender: 'Male', styles: ['general'] },
    { id: 'zh-CN-YunjianNeural', name: '云健', lang: '中文', gender: 'Male', styles: ['general'] },
    { id: 'zh-CN-YunyangNeural', name: '云扬', lang: '中文', gender: 'Male', styles: ['general'] },
    { id: 'zh-CN-YunyeNeural', name: '云野', lang: '中文', gender: 'Male', styles: ['general'] },
    { id: 'zh-CN-YunzeNeural', name: '云泽', lang: '中文', gender: 'Male', styles: ['general'] },
    { id: 'zh-CN-YunhaoNeural', name: '云皓', lang: '中文', gender: 'Male', styles: ['general'] },
    { id: 'zh-CN-YunfengNeural', name: '云枫', lang: '中文', gender: 'Male', styles: ['general'] },
    { id: 'zh-CN-YunxiaNeural', name: '云夏（儿童）', lang: '中文', gender: 'Male', styles: ['general'] },
    // 中文（台湾）
    { id: 'zh-TW-HsiaoChenNeural', name: '曉臻', lang: '台湾', gender: 'Female', styles: ['general'] },
    { id: 'zh-TW-YunJheNeural', name: '雲哲', lang: '台湾', gender: 'Male', styles: ['general'] },
    { id: 'zh-TW-HsiaoYuNeural', name: '曉雨', lang: '台湾', gender: 'Female', styles: ['general'] },
    // 粤语
    { id: 'zh-HK-HiuGaaiNeural', name: '曉佳', lang: '粤语', gender: 'Female', styles: ['general'] },
    { id: 'zh-HK-WanLungNeural', name: '雲龍', lang: '粤语', gender: 'Male', styles: ['general'] },
    { id: 'zh-HK-HiuMaanNeural', name: '曉曼', lang: '粤语', gender: 'Female', styles: ['general'] },
    // 英语
    { id: 'en-US-JennyNeural', name: 'Jenny', lang: '英语', gender: 'Female', styles: ['general'] },
    { id: 'en-US-GuyNeural', name: 'Guy', lang: '英语', gender: 'Male', styles: ['general'] },
    { id: 'en-US-AriaNeural', name: 'Aria', lang: '英语', gender: 'Female', styles: ['general'] },
    // 日语
    { id: 'ja-JP-NanamiNeural', name: '七海', lang: '日语', gender: 'Female', styles: ['general'] },
    { id: 'ja-JP-KeitaNeural', name: '圭太', lang: '日语', gender: 'Male', styles: ['general'] },
    // 韩语
    { id: 'ko-KR-SunHiNeural', name: 'SunHi', lang: '韩语', gender: 'Female', styles: ['general'] },
    { id: 'ko-KR-InJoonNeural', name: 'InJoon', lang: '韩语', gender: 'Male', styles: ['general'] },
];

// ── 内部状态 ──────────────────────────────────────────────
let lastConnectionResult = null;

const log = (...args) => console.log('[ST-IS Edge TTS]', ...args);

function getEdgeConfig() {
    return extension_settings[extensionName]?.edge_tts || {};
}

// ── URL 与参数规范化 ──────────────────────────────────────

/**
 * 将用户填写的 Base URL 规范化为 OpenAI 兼容的 /v1/audio/speech 完整地址：
 *   - https://example.workers.dev              → https://example.workers.dev/v1/audio/speech
 *   - https://example.workers.dev/v1           → https://example.workers.dev/v1/audio/speech
 *   - https://example.workers.dev/v1/audio/speech → 保持不变
 * @param {string} rawUrl
 * @returns {string}
 */
export function resolveEdgeSpeechUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    if (/\/audio\/speech$/i.test(trimmed)) return trimmed;
    if (/\/v1$/i.test(trimmed)) return `${trimmed}/audio/speech`;
    return `${trimmed}/v1/audio/speech`;
}

/**
 * 将 Edge 语速滑块值 (-50 ~ 50) 映射为 OpenAI TTS speed (0.25 ~ 4.0)
 * 0 → 1.0，+50 → 1.5，-50 → 0.5
 * @param {number} rate
 * @returns {number}
 */
export function rateToOpenAiSpeed(rate) {
    const n = Number(rate);
    if (!Number.isFinite(n)) return 1;
    const speed = 1 + n / 100;
    return Number(Math.max(0.25, Math.min(4.0, speed)).toFixed(2));
}

function getEndpointLabel(url) {
    try {
        return new URL(url).host;
    } catch (_) {
        return url || 'Edge TTS';
    }
}

function inferAudioMimeByFormat(format) {
    switch (String(format || 'mp3').toLowerCase()) {
        case 'wav': return 'audio/wav';
        case 'opus': return 'audio/opus';
        case 'aac': return 'audio/aac';
        case 'flac': return 'audio/flac';
        case 'pcm': return 'audio/pcm';
        case 'mp3':
        default:
            return 'audio/mpeg';
    }
}

async function extractErrorDetail(resp) {
    const raw = await resp.text().catch(() => '');
    const trimmed = raw.trim();
    if (!trimmed) return '';
    try {
        const parsed = JSON.parse(trimmed);
        const msg = parsed?.error?.message || parsed?.message || parsed?.detail || parsed?.error;
        if (typeof msg === 'string' && msg.trim()) return msg.trim().slice(0, 300);
    } catch (_) { /* not json */ }
    return trimmed.slice(0, 300);
}

// ── 兼容旧版导出（已移除旧作者公开代理池） ────────────────

export function saveEdgePingToSettings() {
    // OpenAI 兼容接口直连用户配置的服务端，不再缓存公开代理池
}

export function loadEdgePingFromSettings() {
    return false;
}

export function getAvailableServers() {
    const cfg = getEdgeConfig();
    const speechUrl = resolveEdgeSpeechUrl(cfg.baseUrl);
    if (!speechUrl) return [];
    return [{
        name: getEndpointLabel(speechUrl),
        url: speechUrl,
        latency: lastConnectionResult?.ok ? lastConnectionResult.latency : null,
    }];
}

export function getLastPingResult() {
    return lastConnectionResult;
}

/**
 * 检测当前配置的 OpenAI 兼容 Edge TTS 服务连通性
 * @param {object} [opts] { baseUrl, apiKey, model, voice, responseFormat, timeoutMs }
 * @returns {Promise<{ok: boolean, latency: number, bytes: number, url: string, name: string}>}
 */
export async function testEdgeConnection(opts = {}) {
    const cfg = getEdgeConfig();
    const speechUrl = resolveEdgeSpeechUrl(opts.baseUrl ?? cfg.baseUrl);
    if (!speechUrl) {
        throw new Error('请先填写 Edge TTS 服务地址（API Base URL）');
    }

    const start = Date.now();
    const { blobUrl, blob, server } = await requestEdgeTTS('你好', {
        baseUrl: opts.baseUrl ?? cfg.baseUrl,
        apiKey: opts.apiKey ?? cfg.apiKey,
        model: opts.model ?? cfg.model ?? EDGE_DEFAULTS.model,
        responseFormat: opts.responseFormat ?? cfg.responseFormat ?? EDGE_DEFAULTS.responseFormat,
        voice: opts.voice ?? cfg.voice ?? EDGE_DEFAULTS.voice,
        rate: 0,
        pitch: 0,
        volumeDelta: 0,
        timeoutMs: opts.timeoutMs ?? PING_TIMEOUT_MS,
        retryCount: 0,
    });
    try { URL.revokeObjectURL(blobUrl); } catch (_) { /* noop */ }

    const latency = Date.now() - start;
    lastConnectionResult = {
        ok: true,
        timestamp: Date.now(),
        latency,
        bytes: blob.size,
        url: speechUrl,
        name: server.name,
    };
    log(`✅ 连接正常: ${server.name} (${latency}ms, ${blob.size} bytes)`);
    return lastConnectionResult;
}

/**
 * 兼容旧版 pingEdgeServers 入口
 */
export async function pingEdgeServers(_force = false) {
    await testEdgeConnection();
    return getAvailableServers();
}

// ── 音色查找 / 列表（供"人物 TTS"引擎使用） ───────────────

/**
 * 根据名字查找 Edge 音色，匹配优先级：
 *   1) 精确匹配 voice.id（不区分大小写）
 *   2) 精确匹配 voice.name（中文/英文显示名）
 *   3) 去除括号备注后匹配 voice.name（如 "晓双（儿童）" → "晓双"）
 * @param {string} name
 * @returns {{id:string,name:string,lang:string,gender:string,styles:string[]}|null}
 */
export function findEdgeVoiceByName(name) {
    if (!name) return null;
    const trimmed = String(name).trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    let v = EDGE_VOICES.find(x => x.id.toLowerCase() === lower);
    if (v) return v;
    v = EDGE_VOICES.find(x => x.name === trimmed);
    if (v) return v;
    v = EDGE_VOICES.find(x => x.name.replace(/[（(].*?[）)]/g, '').trim() === trimmed);
    return v || null;
}

/**
 * 返回供"人声列表"展示的扁平结构 [{name, description}]。
 */
export function listEdgeSpeakers() {
    return EDGE_VOICES.map(v => ({
        name: v.id,
        description: `${v.lang} · ${v.gender === 'Female' ? '女' : '男'} · ${v.name}`,
    }));
}

// ── 校验风格（兼容旧模块引用） ────────────────────────────

export function validateEdgeStyle(styleId, voiceId) {
    if (!styleId) return null;
    const voice = EDGE_VOICES.find(v => v.id === voiceId);
    if (!voice) return null;
    return voice.styles.includes(styleId) ? styleId : null;
}

// ── 核心请求（OpenAI /v1/audio/speech 兼容接口） ──────────

/**
 * 通过 OpenAI 兼容接口请求 Edge TTS 合成
 * @param {string} text
 * @param {object} opts {
 *   voice, rate, speed, pitch, volumeDelta,
 *   baseUrl, apiKey, model, responseFormat,
 *   timeoutMs, retryCount, signal, onServerSwitch
 * }
 * @returns {Promise<{blobUrl: string, blob: Blob, server: {name: string, url: string}}>}
 */
export async function requestEdgeTTS(text, opts = {}) {
    if (!text || !String(text).trim()) throw new Error('文本为空');
    if (!/[\p{L}\p{N}]/u.test(text)) {
        throw new Error(`Edge TTS: 跳过无可朗读字符的文本 "${String(text).slice(0, 20)}"`);
    }

    const cfg = getEdgeConfig();
    const rawBaseUrl = opts.baseUrl !== undefined ? opts.baseUrl : cfg.baseUrl;
    const speechUrl = resolveEdgeSpeechUrl(rawBaseUrl);
    if (!speechUrl) {
        throw new Error('Edge TTS: 未配置 API 地址，请到「Edge TTS」设置页填写 OpenAI 兼容接口地址');
    }

    const apiKey = String(opts.apiKey !== undefined ? opts.apiKey : (cfg.apiKey || '')).trim();
    const model = String(opts.model ?? cfg.model ?? EDGE_DEFAULTS.model).trim() || 'tts-1';
    const responseFormat = String(opts.responseFormat ?? cfg.responseFormat ?? EDGE_DEFAULTS.responseFormat).trim() || 'mp3';
    const voice = String(opts.voice || cfg.voice || EDGE_DEFAULTS.voice).trim();

    const rate = opts.rate !== undefined ? Number(opts.rate) : (Number.isFinite(cfg.rate) ? cfg.rate : 0);
    const speed = Number.isFinite(Number(opts.speed))
        ? Number(Math.max(0.25, Math.min(4.0, Number(opts.speed))).toFixed(2))
        : rateToOpenAiSpeed(rate);
    const pitch = opts.pitch !== undefined ? Number(opts.pitch) : (Number.isFinite(cfg.pitch) ? cfg.pitch : 0);
    const volumeDelta = opts.volumeDelta !== undefined
        ? Number(opts.volumeDelta)
        : (Number.isFinite(cfg.volumeDelta) ? cfg.volumeDelta : 0);

    const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
    const retryCount = opts.retryCount ?? TIMEOUT_RETRY_COUNT;
    const server = { name: getEndpointLabel(speechUrl), url: speechUrl };

    if (typeof opts.onServerSwitch === 'function') {
        try { opts.onServerSwitch(server); } catch (_) { /* noop */ }
    }

    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'audio/*, application/octet-stream',
    };
    if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const payload = {
        model,
        input: String(text),
        voice,
        response_format: responseFormat,
        speed,
    };
    if (Number.isFinite(pitch) && pitch !== 0) {
        payload.pitch = pitch;
    }
    if (Number.isFinite(volumeDelta) && volumeDelta !== 0) {
        payload.volume = volumeDelta;
    }

    log(`🔊 POST ${speechUrl} voice=${voice} speed=${speed} "${String(text).slice(0, 20)}${String(text).length > 20 ? '...' : ''}"`);

    let lastError = null;
    for (let attempt = 0; attempt <= retryCount; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const onExternalAbort = () => controller.abort();
        if (opts.signal) {
            if (opts.signal.aborted) {
                clearTimeout(timer);
                throw new Error('Edge TTS 请求已取消');
            }
            try { opts.signal.addEventListener('abort', onExternalAbort, { once: true }); } catch (_) {}
        }

        try {
            const resp = await fetch(speechUrl, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                signal: controller.signal,
            });
            clearTimeout(timer);

            if (!resp.ok) {
                const detail = await extractErrorDetail(resp);
                const errMsg = (resp.status === 401 || resp.status === 403)
                    ? `Edge TTS 鉴权失败 (HTTP ${resp.status})${detail ? `: ${detail}` : '，请检查 API Key'}`
                    : `Edge TTS 请求失败 (HTTP ${resp.status})${detail ? `: ${detail}` : ''}`;
                const err = new Error(errMsg);
                // 仅对 5xx 或 408/429 重试；4xx 客户端错误直接抛出
                if (resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429) {
                    throw err;
                }
                lastError = err;
                if (attempt < retryCount) {
                    log(`⚠️ ${errMsg}，重试 ${attempt + 1}/${retryCount}`);
                    continue;
                }
                throw err;
            }

            const ct = (resp.headers.get('Content-Type') || '').toLowerCase();
            if (ct.includes('application/json') || ct.startsWith('text/')) {
                const detail = await extractErrorDetail(resp);
                throw new Error(`Edge TTS 返回非音频响应 (${ct})${detail ? `: ${detail}` : ''}`);
            }

            let blob = await resp.blob();
            if (!blob || blob.size === 0) {
                throw new Error('Edge TTS 返回空音频');
            }
            if (!blob.type || blob.type === 'application/octet-stream') {
                blob = new Blob([blob], { type: inferAudioMimeByFormat(responseFormat) });
            }

            const blobUrl = URL.createObjectURL(blob);
            log(`✅ 成功 (${server.name}, ${blob.size} bytes)`);
            return { blobUrl, blob, server };
        } catch (e) {
            clearTimeout(timer);
            const isExternalAbort = !!opts.signal?.aborted;
            if (isExternalAbort) {
                throw new Error('Edge TTS 请求已取消');
            }
            const isTimeout = e?.name === 'AbortError';
            lastError = isTimeout
                ? new Error(`Edge TTS 请求超时 (${timeoutMs / 1000}s)`)
                : e;
            const isRetryable = isTimeout || e instanceof TypeError;
            if (!isRetryable || attempt >= retryCount) {
                throw lastError;
            }
            log(`⏱️ ${lastError.message}，重试 ${attempt + 1}/${retryCount}`);
        } finally {
            if (opts.signal) {
                try { opts.signal.removeEventListener('abort', onExternalAbort); } catch (_) {}
            }
        }
    }

    throw lastError || new Error('Edge TTS 请求失败');
}
