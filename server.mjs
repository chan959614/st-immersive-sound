import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.ico': 'image/x-icon',
    '.md': 'text/markdown; charset=utf-8',
};

const EXTENSIONS_SHIM = `
const STORAGE_KEY = 'st_is_preview_settings';
let initial = {};
try {
    initial = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
} catch (_) {}
export const extension_settings = initial;
export const extensionTypes = {};
`;

const SCRIPT_SHIM = `
import { extension_settings } from '/extensions.js';
const STORAGE_KEY = 'st_is_preview_settings';
export function saveSettingsDebounced() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(extension_settings));
    } catch (_) {}
}
export const eventSource = { on() {}, emit() {} };
export const event_types = {};
export const chat = [];
export const settings = {};
`;

const PREVIEW_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>st-immersive-sound · Edge TTS (OpenAI 兼容接口) 预览</title>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" />
    <link rel="stylesheet" href="/style.css" />
    <style>
        :root {
            --st-is-bg-primary: #0f172a;
            --st-is-bg-secondary: #1e293b;
            --st-is-bg-tertiary: #334155;
            --st-is-text-primary: #f1f5f9;
            --st-is-text-secondary: #94a3b8;
            --st-is-accent-primary: #38bdf8;
            --st-is-accent-secondary: #0284c7;
            --st-is-danger-primary: #ef4444;
            --st-is-danger-secondary: #dc2626;
            --st-is-danger-text: #ffffff;
            --st-is-border-color: #334155;
            --st-is-dropdown-bg: #1e293b;
            --st-is-dropdown-text: #f1f5f9;
            --st-is-dropdown-list-bg: #0f172a;
            --st-is-text-highlight: #ffffff;
            --st-is-input-bg: #0f172a;
            --st-is-input-text: #f1f5f9;
            --st-is-input-border: #475569;
        }
        body {
            margin: 0;
            padding: 24px 16px;
            background: var(--st-is-bg-primary);
            color: var(--st-is-text-primary);
            font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        }
        .preview-shell {
            max-width: 780px;
            margin: 0 auto;
        }
        .preview-banner {
            margin-bottom: 16px;
            padding: 12px 16px;
            border-radius: 8px;
            background: var(--st-is-bg-secondary);
            border: 1px solid var(--st-is-border-color);
            font-size: 13px;
            color: var(--st-is-text-secondary);
        }
        .preview-banner strong {
            color: var(--st-is-text-primary);
        }
        #st-is-tab-edge-tts {
            display: block !important;
        }
        #preview-toast {
            position: fixed;
            right: 18px;
            bottom: 18px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            z-index: 9999;
        }
        .preview-toast-item {
            padding: 10px 14px;
            border-radius: 6px;
            font-size: 13px;
            color: #fff;
            background: #334155;
            box-shadow: 0 4px 14px rgba(0, 0, 0, .35);
            max-width: 340px;
        }
        .preview-toast-item.success { background: #15803d; }
        .preview-toast-item.warning { background: #b45309; }
        .preview-toast-item.error { background: #b91c1c; }
    </style>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js"></script>
</head>
<body>
    <div class="preview-shell">
        <div class="preview-banner">
            <strong>SillyTavern 扩展本地预览（st-immersive-sound）</strong>：
            下方直接加载真实的 <code>html/settings/edge-tts.html</code> 与 <code>utils/edge-tts.js</code> / <code>utils/ui-edge-tts.js</code>，可用于测试 OpenAI 兼容 Edge TTS 云服务。
        </div>
        <div id="preview-mount"></div>
    </div>
    <div id="preview-toast"></div>

    <script>
        function showToast(type, msg) {
            const host = document.getElementById('preview-toast');
            const el = document.createElement('div');
            el.className = 'preview-toast-item ' + type;
            el.textContent = String(msg || '');
            host.appendChild(el);
            setTimeout(() => el.remove(), 3500);
        }
        window.toastr = {
            success: (m) => showToast('success', m),
            warning: (m) => showToast('warning', m),
            error: (m) => showToast('error', m),
            info: (m) => showToast('info', m),
        };
    </script>
    <script type="module">
        import { extension_settings } from '/extensions.js';
        import { extensionName, defaultSettings } from '/utils/config.js';
        import { initEdgeTtsSettings } from '/utils/ui-edge-tts.js';

        if (!extension_settings[extensionName]) {
            extension_settings[extensionName] = structuredClone(defaultSettings);
        }

        const html = await (await fetch('/html/settings/edge-tts.html')).text();
        document.getElementById('preview-mount').innerHTML = html;
        initEdgeTtsSettings();
    </script>
</body>
</html>`;

const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/' || pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(PREVIEW_HTML);
        return;
    }

    if (pathname === '/extensions.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(EXTENSIONS_SHIM);
        return;
    }

    if (pathname === '/script.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(SCRIPT_SHIM);
        return;
    }

    const safePath = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = path.join(__dirname, safePath);

    if (!filePath.startsWith(__dirname)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
    }

    fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`[st-immersive-sound] Dev preview server running on http://0.0.0.0:${PORT}`);
});
