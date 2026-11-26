// @ts-nocheck
// ═══════════════════════════════════════════════════════════
//  Edge TTS 设置面板 UI 控制（OpenAI 兼容接口）
// ═══════════════════════════════════════════════════════════

import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { extensionName } from './config.js';
import {
    EDGE_VOICES,
    EDGE_DEFAULTS,
    resolveEdgeSpeechUrl,
    rateToOpenAiSpeed,
    testEdgeConnection,
    requestEdgeTTS,
} from './edge-tts.js';

const CHAR_MATCH_KEY = 'edge_character_matching_profiles';
const CURRENT_CHAR_MATCH_KEY = 'current_edge_character_matching_profile';
const DEFAULT_CHAR_MATCH_RULES = '在这里使用自然语言描述 Edge 音色名称（如 晓晓 / zh-CN-XiaoxiaoNeural）和角色的匹配关系';

function getSettings() {
    if (!extension_settings[extensionName].edge_tts) {
        extension_settings[extensionName].edge_tts = { ...EDGE_DEFAULTS };
    }
    const cfg = extension_settings[extensionName].edge_tts;
    // 清理旧版公开代理池残留字段
    if ('pingCache' in cfg) delete cfg.pingCache;
    return cfg;
}

// ── 填充 select ──────────────────────────────────────────

function populateVoiceSelect(selector = '#edge_tts_voice') {
    const $sel = $(selector);
    $sel.empty();

    const groups = {};
    for (const v of EDGE_VOICES) {
        if (!groups[v.lang]) groups[v.lang] = [];
        groups[v.lang].push(v);
    }
    for (const lang of Object.keys(groups)) {
        const $g = $(`<optgroup label="${lang}"></optgroup>`);
        for (const v of groups[lang]) {
            const genderTag = v.gender === 'Female' ? '♀' : '♂';
            $g.append(`<option value="${v.id}">${genderTag} ${v.name} (${v.id})</option>`);
        }
        $sel.append($g);
    }
}

function updateEndpointPreview() {
    const raw = String($('#edge_tts_base_url').val() || '').trim();
    const resolved = resolveEdgeSpeechUrl(raw);
    const $preview = $('#edge_tts_endpoint_preview');
    if (!$preview.length) return;
    if (resolved) {
        $preview.text(`实际请求接口：POST ${resolved}`);
    } else {
        $preview.text('填写服务根地址或 /v1 地址，会自动补全为 /v1/audio/speech');
    }
}

function updateSpeedHint(rate) {
    const $hint = $('#edge_tts_speed_hint');
    if ($hint.length) {
        $hint.text(`OpenAI speed: ${rateToOpenAiSpeed(rate).toFixed(2)}x`);
    }
}

// ── 控件 <-> settings 同步 ────────────────────────────────

function loadSettingsToUI() {
    const s = getSettings();
    $('#edge_tts_base_url').val(s.baseUrl ?? EDGE_DEFAULTS.baseUrl);
    $('#edge_tts_api_key').val(s.apiKey ?? EDGE_DEFAULTS.apiKey);
    $('#edge_tts_model').val(s.model ?? EDGE_DEFAULTS.model);
    $('#edge_tts_format').val(s.responseFormat ?? EDGE_DEFAULTS.responseFormat);
    $('#edge_tts_voice').val(s.voice ?? EDGE_DEFAULTS.voice);
    $('#edge_tts_narration_voice').val(s.narrationVoice ?? s.voice ?? EDGE_DEFAULTS.narrationVoice);

    const rate = Number.isFinite(s.rate) ? s.rate : 0;
    const pitch = Number.isFinite(s.pitch) ? s.pitch : 0;
    const volumeDelta = Number.isFinite(s.volumeDelta) ? s.volumeDelta : 0;

    $('#edge_tts_rate').val(rate);
    $('#edge_tts_rate_value').val(rate);
    $('#edge_tts_pitch').val(pitch);
    $('#edge_tts_pitch_value').val(pitch);
    $('#edge_tts_volume_delta').val(volumeDelta);
    $('#edge_tts_volume_delta_value').val(volumeDelta);

    updateEndpointPreview();
    updateSpeedHint(rate);
}

function bindRangePair(rangeId, inputId, settingKey, onAfterChange) {
    const $range = $(`#${rangeId}`);
    const $input = $(`#${inputId}`);
    const onChange = () => {
        const v = Number($range.val());
        $input.val(v);
        getSettings()[settingKey] = v;
        if (typeof onAfterChange === 'function') onAfterChange(v);
        saveSettingsDebounced();
    };
    $range.on('input', onChange);
    $input.on('input', () => {
        $range.val($input.val());
        onChange();
    });
}

function bindEvents() {
    $('#edge_tts_base_url').on('input change', function () {
        getSettings().baseUrl = String($(this).val() || '').trim();
        updateEndpointPreview();
        saveSettingsDebounced();
    });

    $('#edge_tts_api_key').on('input change', function () {
        getSettings().apiKey = String($(this).val() || '').trim();
        saveSettingsDebounced();
    });

    $('#edge_tts_api_key_toggle').on('click', function () {
        const $inp = $('#edge_tts_api_key');
        const isPassword = $inp.attr('type') === 'password';
        $inp.attr('type', isPassword ? 'text' : 'password');
        $(this).find('i').toggleClass('fa-eye fa-eye-slash');
    });

    $('#edge_tts_model').on('input change', function () {
        getSettings().model = String($(this).val() || '').trim() || EDGE_DEFAULTS.model;
        saveSettingsDebounced();
    });

    $('#edge_tts_format').on('change', function () {
        getSettings().responseFormat = $(this).val() || EDGE_DEFAULTS.responseFormat;
        saveSettingsDebounced();
    });

    $('#edge_tts_voice').on('change', function () {
        getSettings().voice = $(this).val();
        saveSettingsDebounced();
    });

    $('#edge_tts_narration_voice').on('change', function () {
        getSettings().narrationVoice = $(this).val();
        saveSettingsDebounced();
    });

    bindRangePair('edge_tts_rate', 'edge_tts_rate_value', 'rate', updateSpeedHint);
    bindRangePair('edge_tts_pitch', 'edge_tts_pitch_value', 'pitch');
    bindRangePair('edge_tts_volume_delta', 'edge_tts_volume_delta_value', 'volumeDelta');

    $('#edge_tts_ping_button').on('click', onTestConnectionClick);
    $('#edge_tts_test_button').on('click', onTestClick);
}

// ── 角色匹配设定（Edge 专用） ─────────────────────────────

function ensureCharMatchSettings() {
    const s = extension_settings[extensionName];
    if (!s[CHAR_MATCH_KEY] || typeof s[CHAR_MATCH_KEY] !== 'object') {
        s[CHAR_MATCH_KEY] = { '默认': DEFAULT_CHAR_MATCH_RULES };
    }
    if (!s[CURRENT_CHAR_MATCH_KEY] || !s[CHAR_MATCH_KEY][s[CURRENT_CHAR_MATCH_KEY]]) {
        s[CURRENT_CHAR_MATCH_KEY] = Object.keys(s[CHAR_MATCH_KEY])[0] || '默认';
        if (!s[CHAR_MATCH_KEY][s[CURRENT_CHAR_MATCH_KEY]]) {
            s[CHAR_MATCH_KEY][s[CURRENT_CHAR_MATCH_KEY]] = '';
        }
    }
}

function loadCharMatchProfiles() {
    ensureCharMatchSettings();
    const s = extension_settings[extensionName];
    const profiles = s[CHAR_MATCH_KEY];
    const current = s[CURRENT_CHAR_MATCH_KEY];
    const $sel = $('#edge_char_match_profile_select');
    $sel.empty();
    Object.keys(profiles).forEach(name => {
        $sel.append(new Option(name, name, name === current, name === current));
    });
    if ($sel.val()) $sel.trigger('change');
}

function sanitize(s) {
    return String(s || 'profile').replace(/[\\/:*?"<>|]/g, '_').slice(0, 64);
}

function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1000);
}

function bindCharMatchEvents() {
    $('#edge_char_match_profile_select').on('change', function () {
        const name = $(this).val();
        if (!name) return;
        const s = extension_settings[extensionName];
        const rules = s[CHAR_MATCH_KEY]?.[name];
        if (rules !== undefined) {
            $('#edge_char_match_rules_editor').val(rules);
            s[CURRENT_CHAR_MATCH_KEY] = name;
            saveSettingsDebounced();
        }
    });
    $('#edge_save_char_match_profile_button').on('click', function () {
        const name = $('#edge_char_match_profile_select').val();
        if (!name) { toastr?.warning?.('没有选中的匹配设定。'); return; }
        const rules = $('#edge_char_match_rules_editor').val();
        extension_settings[extensionName][CHAR_MATCH_KEY][name] = rules;
        saveSettingsDebounced();
        toastr?.success?.(`匹配设定 "${name}" 已保存。`);
    });
    $('#edge_save_as_char_match_profile_button').on('click', function () {
        const newName = (prompt('请输入新的匹配设定名称：') || '').trim();
        if (!newName) { toastr?.warning?.('名称不能为空。'); return; }
        const profiles = extension_settings[extensionName][CHAR_MATCH_KEY];
        if (profiles[newName]) { toastr?.error?.(`匹配设定 "${newName}" 已存在。`); return; }
        profiles[newName] = $('#edge_char_match_rules_editor').val();
        extension_settings[extensionName][CURRENT_CHAR_MATCH_KEY] = newName;
        saveSettingsDebounced();
        loadCharMatchProfiles();
        toastr?.success?.(`匹配设定 "${newName}" 已创建并选中。`);
    });
    $('#edge_delete_char_match_profile_button').on('click', function () {
        const name = $('#edge_char_match_profile_select').val();
        if (!name) { toastr?.warning?.('没有选中的匹配设定。'); return; }
        const profiles = extension_settings[extensionName][CHAR_MATCH_KEY];
        if (Object.keys(profiles).length <= 1) { toastr?.error?.('不能删除最后一个匹配设定。'); return; }
        if (!confirm(`确定删除匹配设定 "${name}" 吗？`)) return;
        delete profiles[name];
        extension_settings[extensionName][CURRENT_CHAR_MATCH_KEY] = Object.keys(profiles)[0];
        saveSettingsDebounced();
        loadCharMatchProfiles();
        toastr?.success?.(`匹配设定 "${name}" 已删除。`);
    });
    $('#edge_export_char_match_profile_button').on('click', function () {
        const name = $('#edge_char_match_profile_select').val();
        if (!name) { toastr?.warning?.('没有选中的匹配设定可导出。'); return; }
        const data = { [name]: extension_settings[extensionName][CHAR_MATCH_KEY][name] };
        downloadJson(data, `edge_char_match_${sanitize(name)}.json`);
    });
    $('#edge_export_all_char_match_profiles_button').on('click', function () {
        const all = extension_settings[extensionName][CHAR_MATCH_KEY];
        if (!all || Object.keys(all).length === 0) { toastr?.warning?.('没有匹配设定可导出。'); return; }
        downloadJson(all, `edge_char_match_all.json`);
    });
    $('#edge_import_char_match_profile_button').on('click', function () {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
                const text = await file.text();
                const data = JSON.parse(text);
                if (!data || typeof data !== 'object') throw new Error('文件格式无效');
                const profiles = extension_settings[extensionName][CHAR_MATCH_KEY];
                let count = 0;
                for (const k of Object.keys(data)) {
                    if (typeof data[k] === 'string') { profiles[k] = data[k]; count++; }
                }
                if (count === 0) throw new Error('文件中没有可导入的匹配设定');
                saveSettingsDebounced();
                loadCharMatchProfiles();
                toastr?.success?.(`已导入 ${count} 个匹配设定。`);
            } catch (err) {
                toastr?.error?.(`导入失败: ${err?.message || err}`);
            }
        };
        input.click();
    });
}

// ── 检测连接 ──────────────────────────────────────────────

async function onTestConnectionClick() {
    const $btn = $('#edge_tts_ping_button');
    const $status = $('#edge_tts_ping_status');
    const original = $btn.html();
    $btn.prop('disabled', true).html('<i class="fa-solid fa-spinner fa-spin"></i> 检测中...');
    $status.text('检测中...');
    try {
        const s = getSettings();
        const res = await testEdgeConnection({
            baseUrl: s.baseUrl,
            apiKey: s.apiKey,
            model: s.model,
            responseFormat: s.responseFormat,
            voice: s.voice,
        });
        $status.text(`连接成功（${res.latency} ms，${res.bytes} bytes）`);
        toastr?.success?.(`Edge TTS 连接成功（${res.latency} ms）`);
    } catch (e) {
        console.error('[ST-IS Edge TTS] connection test failed:', e);
        $status.text(`连接失败：${e.message}`);
        toastr?.error?.(`检测失败：${e.message}`);
    } finally {
        $btn.prop('disabled', false).html(original);
    }
}

// ── 测试合成 ──────────────────────────────────────────────

let lastTestBlobUrl = null;

async function onTestClick() {
    const text = String($('#edge_tts_test_text').val() || '').trim();
    if (!text) {
        toastr?.warning?.('请输入测试文本');
        return;
    }
    const $btn = $('#edge_tts_test_button');
    const $audio = $('#edge_tts_test_audio');
    const original = $btn.html();
    $btn.prop('disabled', true).html('<i class="fa-solid fa-spinner fa-spin"></i> 合成中...');
    $audio.hide();

    try {
        if (lastTestBlobUrl) {
            try { URL.revokeObjectURL(lastTestBlobUrl); } catch (_) {}
            lastTestBlobUrl = null;
        }

        const s = getSettings();
        const { blobUrl, server } = await requestEdgeTTS(text, {
            baseUrl: s.baseUrl,
            apiKey: s.apiKey,
            model: s.model,
            responseFormat: s.responseFormat,
            voice: s.voice,
            rate: s.rate,
            pitch: s.pitch,
            volumeDelta: s.volumeDelta,
        });
        lastTestBlobUrl = blobUrl;
        $audio.attr('src', blobUrl).show();
        try { $audio[0].play(); } catch (_) {}
        toastr?.success?.(`合成成功（${server.name}）`);
    } catch (e) {
        console.error('[ST-IS Edge TTS] test failed:', e);
        toastr?.error?.(`合成失败：${e.message}`);
    } finally {
        $btn.prop('disabled', false).html(original);
    }
}

// ── 入口 ──────────────────────────────────────────────────

export function initEdgeTtsSettings() {
    if (!extension_settings[extensionName].edge_tts) {
        extension_settings[extensionName].edge_tts = { ...EDGE_DEFAULTS };
    }

    populateVoiceSelect('#edge_tts_voice');
    populateVoiceSelect('#edge_tts_narration_voice');
    loadSettingsToUI();
    bindEvents();
    bindCharMatchEvents();
    loadCharMatchProfiles();

    console.log('[ST-IS Edge TTS] settings panel initialized (OpenAI-compatible mode)');
}
